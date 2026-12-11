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

type MsaState={jobId?:string;status:"queued"|"running"|"done"|"failed"|"insufficient_homologs";submittedAt?:string;sequenceCount?:number;accessions?:string[];alignmentText?:string;summary?:J;error?:string};
async function submitClustal(querySequence:string,topHits:J[]):Promise<MsaState>{
 const accessions=[...new Set(topHits.map(hit=>{const raw=String(hit.accession??"");const parts=raw.split("|");const accession=(parts.length>1?parts[1]:parts[0]).replace(/\.\d+$/,"");return accession;}).filter((id:string)=>/^[A-Za-z0-9_]+$/.test(id)))].slice(0,12);
 if(accessions.length<2)return {status:"insufficient_homologs",error:"Fewer than two distinct pathogen homolog accessions were returned; a defensible multiple-sequence alignment cannot be generated."};
 const fetchUrl=new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi");
 fetchUrl.searchParams.set("db","protein");fetchUrl.searchParams.set("id",accessions.join(","));fetchUrl.searchParams.set("rettype","fasta");fetchUrl.searchParams.set("retmode","text");fetchUrl.searchParams.set("tool","MARKOS_BIO");
 const response=await fetch(fetchUrl.toString(),{cache:"no-store",signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("NCBI protein sequence retrieval failed with HTTP "+response.status);
 const fasta=await response.text();
 const records=fasta.split(/(?=^>)/m).map((entry:string)=>entry.trim()).filter(Boolean).map((entry:string)=>({header:entry.split(/\r?\n/,1)[0].slice(1),sequence:entry.split(/\r?\n/).slice(1).join("").replace(/[^A-Za-z*]/g,"").toUpperCase().replace(/\*+$/,"")}));
 const valid=records.filter((entry:any)=>entry.sequence.length>=30);
 const unique=new Map<string,any>();
 for(const entry of valid){const id=entry.header.split(/\s+/)[0];if(!unique.has(id))unique.set(id,{...entry,id});}
 if(unique.size<2)return {status:"insufficient_homologs",sequenceCount:unique.size,error:"NCBI returned fewer than two usable distinct pathogen protein sequences for alignment."};
 const sequences=[{id:"MBQ000",accession:"query",sequence:querySequence.replace(/[^A-Z]/g,"")}];
 let index=1;
 for(const entry of unique.values()){sequences.push({id:"MBH"+String(index).padStart(3,"0"),accession:entry.id,sequence:entry.sequence});index++;}
 const input=sequences.map(s=>">"+s.id+"\n"+s.sequence.match(/.{1,70}/g)?.join("\n")).join("\n");
 const params=new URLSearchParams({stype:"protein",sequence:input,outfmt:"clustal_num"});
 const submitted=await fetch("https://www.ebi.ac.uk/Tools/services/rest/clustalo/run",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded","accept":"text/plain"},body:params.toString(),cache:"no-store",signal:AbortSignal.timeout(45000)});
 const jobId=(await submitted.text()).trim();
 if(!submitted.ok||!jobId||jobId.length>160||/\s/.test(jobId))throw new Error("EMBL-EBI Clustal Omega did not return a valid job identifier.");
 return {jobId,status:"queued",submittedAt:new Date().toISOString(),sequenceCount:sequences.length,accessions:sequences.map(s=>s.accession)};
}
function summariseClustal(alignmentText:string,accessions:string[]){
 const rows=new Map<string,string>();
 for(const line of alignmentText.split(/\r?\n/)){
  const match=line.match(/^\s*(MBQ\d{3}|MBH\d{3})\s+([A-Z*.-]+)\s+\d+\s*$/i);
  if(match)rows.set(match[1].toUpperCase(),(rows.get(match[1].toUpperCase())??"")+match[2].toUpperCase());
 }
 if(rows.size<3)throw new Error("Clustal Omega returned an alignment with fewer than three sequence rows.");
 const ids=[...rows.keys()],length=Math.max(...[...rows.values()].map(s=>s.length));
 const query=rows.get("MBQ000")??"";
 let queryPosition=0,queryAligned=0,conserved70=0,conserved90=0,conserved100=0,identitySum=0;
 const columns:any[]=[];
 for(let i=0;i<length;i++){
  const residues=ids.map(id=>(rows.get(id)??"")[i]??"-").filter(char=>char!=="-"&&char!==".");
  if(query[i]&&query[i]!=="-")queryPosition++;
  if(!residues.length)continue;
  const counts=new Map<string,number>();for(const residue of residues)counts.set(residue,(counts.get(residue)??0)+1);
  const maxCount=Math.max(...counts.values()),identity=100*maxCount/residues.length;
  if(query[i]&&query[i]!=="-")queryAligned++;
  if(identity>=70)conserved70++;if(identity>=90)conserved90++;if(identity===100)conserved100++;
  identitySum+=identity;
  columns.push({alignmentColumn:i+1,queryPosition:query[i]&&query[i]!=="-"?queryPosition:null,queryResidue:query[i]??"-",sequenceCoverage:residues.length,identityPercent:Number(identity.toFixed(1)),consensusResidue:[...counts.entries()].sort((a,b)=>b[1]-a[1])[0][0]});
 }
 const alignmentLength=columns.length;
 return {method:"EMBL-EBI Clustal Omega protein multiple-sequence alignment; exact residue identity across non-gap aligned residues.",sequenceCount:rows.size,alignedLength:length,assessedColumns:alignmentLength,queryCoveragePercent:query.length?Number((100*queryAligned/query.length).toFixed(1)):null,meanColumnIdentityPercent:alignmentLength?Number((identitySum/alignmentLength).toFixed(1)):null,columnsAtLeast70PercentIdentity:conserved70,columnsAtLeast90PercentIdentity:conserved90,fullyConservedColumns:conserved100,percentColumnsAtLeast70PercentIdentity:alignmentLength?Number((100*conserved70/alignmentLength).toFixed(1)):null,accessions,columns:columns.slice(0,5000)};
}
async function pollClustal(state:MsaState):Promise<MsaState>{
 if(!state.jobId||state.status==="done"||state.status==="failed"||state.status==="insufficient_homologs")return state;
 const statusResponse=await fetch("https://www.ebi.ac.uk/Tools/services/rest/clustalo/status/"+encodeURIComponent(state.jobId),{cache:"no-store",signal:AbortSignal.timeout(20000)});
 if(!statusResponse.ok)throw new Error("Clustal Omega status check failed with HTTP "+statusResponse.status);
 const status=(await statusResponse.text()).trim().toUpperCase();
 if(status==="RUNNING"||status==="PENDING"||status==="QUEUED")return {...state,status:"running"};
 if(status!=="FINISHED")return {...state,status:"failed",error:"Clustal Omega job ended with status "+status+"."};
 const resultResponse=await fetch("https://www.ebi.ac.uk/Tools/services/rest/clustalo/result/"+encodeURIComponent(state.jobId)+"/aln-clustal_num",{cache:"no-store",signal:AbortSignal.timeout(30000)});
 if(!resultResponse.ok)throw new Error("Clustal Omega alignment retrieval failed with HTTP "+resultResponse.status);
 const alignmentText=await resultResponse.text();
 const summary=summariseClustal(alignmentText,state.accessions??[]);
 return {...state,status:"done",alignmentText:alignmentText.slice(0,180000),summary};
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
 const previous=analysis.sequenceSimilarityAssessment as J|undefined;
 if(previous&&["queued","running"].includes(String(previous.human?.status))&&["queued","running"].includes(String(previous.conservation?.status))){return NextResponse.json({ok:true,assessment:previous,reused:true});}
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
  const [human,conservationBase]=await Promise.all([poll(assessment.human as BlastState,sequenceLength),poll(assessment.conservation as BlastState,sequenceLength)]);
  let conservation:any=conservationBase;
  if(conservation.status==="done"){
   if(!conservation.msa){
    try{conservation={...conservation,msa:await submitClustal(String(record.source_sequence??""),conservation.result?.topHits??[])};}
    catch(e){conservation={...conservation,msa:{status:"failed",error:e instanceof Error?e.message:"Could not submit pathogen multiple-sequence alignment."}};}
   }else if(["queued","running"].includes(String(conservation.msa.status))){
    try{conservation={...conservation,msa:await pollClustal(conservation.msa as MsaState)};}
    catch(e){conservation={...conservation,msa:{...conservation.msa,status:"failed",error:e instanceof Error?e.message:"Could not retrieve pathogen multiple-sequence alignment."}};}
   }
  }
  const updated={...assessment,human,conservation,lastPolledAt:new Date().toISOString()};
  const humanDone=human.status==="done",conservationDone=conservation.status==="done";
  const msaDone=conservation.msa?.status==="done",msaFailed=["failed","insufficient_homologs"].includes(String(conservation.msa?.status));
  const humanSafety={status:humanDone?"assessed":human.status==="failed"?"failed":"running",bestHit:human.result?.bestHit??null,hitCount:human.result?.hitCount??null,method:human.result?.method??"NCBI BLASTP taxonomy-filtered homology screen",interpretation:humanDone?(human.result?.bestHit?"Human protein similarity detected; review identity, coverage, domain context and biological plausibility.":"No qualifying human hit returned under this search configuration; this does not establish absence of homology."):"Human-proteome comparison pending.",sequenceSha256:record.source_sequence_sha256};
  const conservationAssessment={status:conservationDone?(msaDone?"assessed":msaFailed?"partial":"running"):conservation.status==="failed"?"failed":"running",bestHit:conservation.result?.bestHit??null,hitCount:conservation.result?.hitCount??null,topHits:conservation.result?.topHits??[],msa:conservation.msa??null,method:msaDone?"NCBI taxonomy-filtered BLASTP plus EMBL-EBI Clustal Omega MSA":conservation.result?.method??"NCBI BLASTP pathogen-taxonomy-filtered search",interpretation:conservationDone?(msaDone?"Multiple-sequence alignment completed; review aligned conservation profile and strain sampling before selecting conserved epitopes.":msaFailed?"BLAST homologs were found, but a complete MSA was unavailable; do not treat the BLAST-only summary as strain-conservation validation.":"Pathogen BLAST completed; multiple-sequence alignment is "+String(conservation.msa?.status??"queued")+"."):"Pathogen sequence comparison pending.",sequenceSha256:record.source_sequence_sha256};
  const {error:updateError}=await c.db.from("vaccine_research_records").update({host_safety_assessment:humanSafety,conservation_assessment:conservationAssessment,antigen_analysis:{...analysis,sequenceSimilarityAssessment:updated}}).eq("id",record.id).eq("organisation_id",c.org);
  if(updateError)return NextResponse.json({error:"Could not persist sequence-similarity results."},{status:500});
  return NextResponse.json({ok:true,assessment:updated,hostSafety:humanSafety,conservation:conservationAssessment});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Could not retrieve BLAST results."},{status:502});}
}
