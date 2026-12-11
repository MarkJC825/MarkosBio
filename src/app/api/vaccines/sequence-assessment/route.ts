import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";

export const runtime="nodejs";
export const maxDuration=60;
type J=Record<string,any>;
type BlastState={rid:string;submittedAt:string;database:string;taxid:number;status:"queued"|"running"|"done"|"failed";result?:J;error?:string};
async function workspace(){
 const db=(await createClient()) as any;
 const {data:{user},error}=await db.auth.getUser();
 if(error||!user)return {error:"Authentication required.",status:401 as const};
 const {data:members,error:membershipError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(membershipError||!members?.length)return {error:"Research workspace membership required.",status:403 as const};
 if(members.length!==1)return {error:"Select one active workspace.",status:409 as const};
 if(!["owner","admin","principal_investigator","researcher"].includes(members[0].role))return {error:"Insufficient workspace role.",status:403 as const};
 return {db,user,org:String(members[0].organisation_id)};
}
async function blastRequest(params:URLSearchParams){
 const response=await fetch("https://blast.ncbi.nlm.nih.gov/Blast.cgi",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded","accept":"text/plain"},body:params.toString(),cache:"no-store",signal:AbortSignal.timeout(45000)});
 const body=await response.text();
 if(!response.ok)throw new Error("NCBI BLAST submission failed with HTTP "+response.status);
 const rid=body.match(/RID\s*=\s*([A-Z0-9-]+)/i)?.[1];
 if(!rid)throw new Error("NCBI BLAST did not return a request identifier: "+body.slice(0,300));
 return rid;
}
async function submit(sequence:string,taxid:number,database:string):Promise<BlastState>{
 const params=new URLSearchParams({CMD:"Put",PROGRAM:"blastp",DATABASE:database,QUERY:sequence,ENTREZ_QUERY:"txid"+taxid+"[ORGN]",FORMAT_TYPE:"JSON2",HITLIST_SIZE:"100",EXPECT:"1e-5",FILTER:"F",TOOL:"MARKOS_BIO",SERVICE:"plain"});
 const rid=await blastRequest(params);
 return {rid,submittedAt:new Date().toISOString(),database,taxid,status:"queued"};
}
function summarize(payload:J,sequenceLength:number){
 const output=Array.isArray(payload?.BlastOutput2)?payload.BlastOutput2:[];
 const search=output[0]?.report?.results?.search;
 const hits=Array.isArray(search?.hits)?search.hits:[];
 const residueCounts=Array.from({length:sequenceLength},()=>({covered:0,identical:0}));
 const parsed=hits.map((hit:J)=>{
  const hsps=Array.isArray(hit.hsps)?hit.hsps:[];
  const hsp=hsps.sort((a:J,b:J)=>Number(a.evalue)-Number(b.evalue))[0];
  if(!hsp)return null;
  const alignLength=Number(hsp.align_len)||0,identity=Number(hsp.identity)||0;
  const qFrom=Number(hsp.query_from)||1,qseq=String(hsp.qseq??""),hseq=String(hsp.hseq??"");
  let queryPosition=qFrom-1;
  for(let i=0;i<Math.min(qseq.length,hseq.length);i++){
   const q=qseq[i],subject=hseq[i];
   if(q!=="-"){
    if(queryPosition>=0&&queryPosition<sequenceLength){
     residueCounts[queryPosition].covered++;
     if(q===subject&&q!=="X")residueCounts[queryPosition].identical++;
    }
    queryPosition++;
   }
  }
  const qTo=Number(hsp.query_to)||qFrom;
  const queryCoverage=sequenceLength?Math.min(100,100*(Math.abs(qTo-qFrom)+1)/sequenceLength):0;
  return {accession:String(hit.description?.[0]?.accession??hit.num??""),title:String(hit.description?.[0]?.title??"Unannotated protein"),identityPercent:alignLength?Number((100*identity/alignLength).toFixed(2)):null,queryCoveragePercent:Number(queryCoverage.toFixed(2)),alignmentLength:alignLength,evalue:Number(hsp.evalue),bitScore:Number(hsp.bit_score)};
 }).filter(Boolean) as J[];
 parsed.sort((a,b)=>a.evalue-b.evalue||b.identityPercent-a.identityPercent);
 const profile=residueCounts.map((v,i)=>({position:i+1,coverage:v.covered,conservationPercent:v.covered?Number((100*v.identical/v.covered).toFixed(1)):null}));
 const assessed=profile.filter(x=>x.coverage>0);
 const conserved70=assessed.filter(x=>Number(x.conservationPercent)>=70).length;
 return {status:"done",hitCount:parsed.length,bestHit:parsed[0]??null,topHits:parsed.slice(0,20),
  alignmentConservation:{method:"Per-query-residue identity aggregated across returned BLASTP HSP alignments; not a de novo multiple-sequence alignment.",sequenceLength,positionsCovered:assessed.length,positionsAtLeast70PercentIdentical:conserved70,percentCoveredPositionsAtLeast70Identity:assessed.length?Number((100*conserved70/assessed.length).toFixed(1)):null,profile},
  method:"NCBI BLASTP taxonomy-filtered homolog search with HSP identity, query coverage and aligned per-residue conservation summary. Similarity is not an immunological safety verdict."};
}
async function poll(state:BlastState,sequenceLength:number):Promise<BlastState>{
 if(state.status==="done"||state.status==="failed")return state;
 const params=new URLSearchParams({CMD:"Get",RID:state.rid,FORMAT_TYPE:"JSON2"});
 const response=await fetch("https://blast.ncbi.nlm.nih.gov/Blast.cgi?"+params.toString(),{cache:"no-store",signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("NCBI BLAST polling failed with HTTP "+response.status);
 const text=await response.text();
 if(/Status=WAITING/i.test(text))return {...state,status:"running"};
 if(/Status=FAILED|Status=UNKNOWN/i.test(text))return {...state,status:"failed",error:"NCBI BLAST job failed or expired."};
 try{return {...state,status:"done",result:summarize(JSON.parse(text),sequenceLength)};}
 catch{return {...state,status:"running"};}
}
export async function POST(req:Request){
 const c=await workspace();if("error"in c)return NextResponse.json({error:c.error},{status:c.status});
 let body:J;try{body=await req.json();}catch{return NextResponse.json({error:"Valid JSON required."},{status:400});}
 const {data:record,error}=await c.db.from("vaccine_research_records").select("id,organisation_id,source_sequence,source_sequence_sha256,antigen_analysis,host_safety_assessment,conservation_assessment").eq("id",String(body.recordId??"")).eq("organisation_id",c.org).maybeSingle();
 if(error||!record)return NextResponse.json({error:"Vaccine antigen record not found in this workspace."},{status:404});
 const sequence=String(record.source_sequence??"").toUpperCase();
 if(sequence.length<30)return NextResponse.json({error:"A persisted source protein sequence is required."},{status:422});
 const analysis=(record.antigen_analysis??{}) as J;
 const taxid=Number(analysis.taxonId??analysis.taxon_id);
 if(!Number.isInteger(taxid)||taxid<=0)return NextResponse.json({error:"A valid UniProt organism taxonomy ID is required for pathogen strain conservation."},{status:422});
 try{
  const [human,pathogen]=await Promise.all([
   submit(sequence,9606,"refseq_protein"),
   submit(sequence,taxid,"nr")
  ]);
  const assessment={method:"NCBI BLASTP nr taxonomy-filtered search",sequenceLength:sequence.length,sequenceSha256:String(record.source_sequence_sha256??""),submittedAt:new Date().toISOString(),human:{...human,scope:"Homo sapiens taxonomy 9606"},conservation:{...pathogen,scope:"pathogen taxonomy "+taxid},limitations:["A BLAST hit is sequence similarity evidence, not proof of cross-reactivity or autoimmunity.","No significant hit is not proof of zero homology; database coverage, thresholds and isoforms affect sensitivity.","Conservation is estimated from returned nr hits for the submitted taxonomy ID; strain sampling may be uneven."]};
  const {error:updateError}=await c.db.from("vaccine_research_records").update({host_safety_assessment:{...assessment.human,status:"running"},conservation_assessment:{...assessment.conservation,status:"running"},antigen_analysis:{...analysis,sequenceSimilarityAssessment:assessment}}).eq("id",record.id).eq("organisation_id",c.org);
  if(updateError)return NextResponse.json({error:"BLAST jobs submitted, but assessment state could not be saved."},{status:500});
  return NextResponse.json({ok:true,assessment});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Could not submit sequence similarity jobs."},{status:502});}
}
export async function GET(req:Request){
 const c=await workspace();if("error"in c)return NextResponse.json({error:c.error},{status:c.status});
 const url=new URL(req.url),recordId=url.searchParams.get("recordId")||"";
 if(!recordId){const {data:records,error:listError}=await c.db.from("vaccine_research_records").select("id,antigen_name,sequence_accession,organism,source_sequence_sha256,antigen_analysis,host_safety_assessment,conservation_assessment,programme_id,created_at").eq("organisation_id",c.org).order("created_at",{ascending:false}).limit(100);if(listError)return NextResponse.json({error:"Could not load saved vaccine antigen records."},{status:500});return NextResponse.json({ok:true,records:records??[]});}
 const {data:record,error}=await c.db.from("vaccine_research_records").select("id,source_sequence,source_sequence_sha256,antigen_analysis").eq("id",recordId).eq("organisation_id",c.org).maybeSingle();
 if(error||!record)return NextResponse.json({error:"Vaccine antigen record not found."},{status:404});
 const analysis=(record.antigen_analysis??{}) as J,assessment=(analysis.sequenceSimilarityAssessment??{}) as J;
 if(!assessment.human?.rid||!assessment.conservation?.rid)return NextResponse.json({error:"No sequence-similarity jobs have been submitted for this record."},{status:404});
 try{
  const sequenceLength=String(record.source_sequence??"").length;
  const [human,conservation]=await Promise.all([poll(assessment.human as BlastState,sequenceLength),poll(assessment.conservation as BlastState,sequenceLength)]);
  const updated={...assessment,human,conservation,lastPolledAt:new Date().toISOString()};
  const humanDone=human.status==="done",conservationDone=conservation.status==="done";
  const humanSafety={status:humanDone?"assessed":human.status==="failed"?"failed":"running",bestHit:human.result?.bestHit??null,hitCount:human.result?.hitCount??null,method:human.result?.method??"NCBI BLASTP taxonomy-filtered homology screen",interpretation:humanDone?(human.result?.bestHit?"Human protein similarity detected; review identity, coverage, domain context and biological plausibility.":"No qualifying human hit returned under this search configuration; this does not establish absence of homology."):"Human-proteome comparison pending.",sequenceSha256:record.source_sequence_sha256};
  const conservationAssessment={status:conservationDone?"assessed":conservation.status==="failed"?"failed":"running",bestHit:conservation.result?.bestHit??null,hitCount:conservation.result?.hitCount??null,topHits:conservation.result?.topHits??[],method:conservation.result?.method??"NCBI BLASTP pathogen-taxonomy-filtered search",interpretation:conservationDone?(conservation.result?.topHits?.length?"Related pathogen proteins retrieved; inspect sequence identity and coverage before claiming conserved epitopes.":"No qualifying pathogen hits returned; conservation remains insufficiently supported."):"Pathogen sequence comparison pending.",sequenceSha256:record.source_sequence_sha256};
  const {error:updateError}=await c.db.from("vaccine_research_records").update({host_safety_assessment:humanSafety,conservation_assessment:conservationAssessment,antigen_analysis:{...analysis,sequenceSimilarityAssessment:updated}}).eq("id",record.id).eq("organisation_id",c.org);
  if(updateError)return NextResponse.json({error:"Could not persist sequence-similarity results."},{status:500});
  return NextResponse.json({ok:true,assessment:updated,hostSafety:humanSafety,conservation:conservationAssessment});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Could not retrieve BLAST results."},{status:502});}
}
