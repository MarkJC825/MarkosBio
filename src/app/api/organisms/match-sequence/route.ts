import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { alignSequences } from "@/lib/biology/sequence-intelligence";
export const runtime="nodejs";export const maxDuration=30;
type J=Record<string,any>;
async function getText(url:string){const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("Reference retrieval HTTP "+r.status);return r.text()}
export async function POST(req:Request){
 const db=await createClient();const {data:{user},error:ae}=await db.auth.getUser();if(ae||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:me}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(me||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const m=members[0] as {organisation_id:string;role:string};if(!["owner","admin","principal_investigator","researcher"].includes(m.role))return NextResponse.json({error:"Insufficient role."},{status:403});
 let b:J;try{b=await req.json()}catch{return NextResponse.json({error:"Valid JSON required."},{status:400})}
 const recordId=String(b.recordId??""),accession=String(b.referenceAccession??"").trim(),molecule=b.molecule==="protein"?"protein":"nucleotide";
 if(!recordId||!accession)return NextResponse.json({error:"Observed source record and exact reference accession are required."},{status:400});
 const {data:record,error}=await (db as any).from("external_source_records").select("id,record_type,normalized_record,organism_context_id,organisation_id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();
 if(error||!record)return NextResponse.json({error:"Observed record not found."},{status:404});
 if(!["nucleotide","protein"].includes(record.record_type))return NextResponse.json({error:"Only sequence records can be matched."},{status:422});
 const observed=String(record.normalized_record?.sequence??"").replace(/\s/g,"").toUpperCase();if(!observed)return NextResponse.json({error:"Observed record has no retained sequence. Re-retrieve the source record with sequence payload enabled."},{status:422});
 const safeAccession=/^[A-Z0-9_.-]{3,32}$/i.test(accession);if(!safeAccession)return NextResponse.json({error:"Reference accession format is invalid."},{status:400});
 try{
  const dbName=molecule==="protein"?"protein":"nuccore";
  const fasta=await getText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db="+dbName+"&id="+encodeURIComponent(accession)+"&rettype=fasta&retmode=text");
  const lines=fasta.trim().split(/\r?\n/);if(lines.length<2||!lines[0].startsWith(">"))return NextResponse.json({error:"Reference accession did not return a FASTA sequence."},{status:404});
  const reference=lines.slice(1).join("").replace(/[^A-Za-z*]/g,"").toUpperCase();
  const contextId=record.organism_context_id;
  let ctx:J|null=null;if(contextId){const {data}=await (db as any).from("organism_contexts").select("strain,isolate,organism_taxa(ncbi_taxonomy_id,scientific_name)").eq("id",contextId).eq("organisation_id",m.organisation_id).maybeSingle();ctx=data}
  const organismTax=Array.isArray(ctx?.organism_taxa)?ctx.organism_taxa[0]:ctx?.organism_taxa;
  const registeredTaxonomyId=Number(organismTax?.ncbi_taxonomy_id);
  const metadataText=await getText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db="+(molecule==="protein"?"protein":"nuccore")+"&retmode=json&id="+encodeURIComponent(accession));
  const metadata=JSON.parse(metadataText) as J;const uid=metadata.result?.uids?.[0];const referenceMetadata=uid?metadata.result?.[uid]:null;
  const referenceTaxonomyId=Number(referenceMetadata?.taxid??referenceMetadata?.taxidlist?.[0]);
  if(Number.isFinite(registeredTaxonomyId)&&Number.isFinite(referenceTaxonomyId)&&registeredTaxonomyId!==referenceTaxonomyId)return NextResponse.json({error:"Reference accession taxonomy does not match the registered organism.",registeredTaxonomyId,referenceTaxonomyId,referenceAccession:accession},{status:409});
  const metrics=alignSequences(observed,reference,molecule==="protein"?"protein":"dna");
  const result={observedRecordId:recordId,referenceAccession:accession,molecule,referenceHeader:lines[0].slice(1),registeredTaxonomyId:Number.isFinite(registeredTaxonomyId)?registeredTaxonomyId:null,referenceTaxonomyId:Number.isFinite(referenceTaxonomyId)?referenceTaxonomyId:null,taxonomyMatch:Number.isFinite(registeredTaxonomyId)&&Number.isFinite(referenceTaxonomyId)?registeredTaxonomyId===referenceTaxonomyId:null,metrics,strainContext:ctx?{strain:ctx.strain??null,isolate:ctx.isolate??null}:null,identityInterpretation:"Sequence similarity to the explicitly supplied reference only. This result does not independently establish strain or isolate identity.",limitations:["Reference accession must be independently curated as the intended strain/isolate reference.","Global pairwise alignment is not phylogenetic placement or a validated strain classifier.","A high identity score can be non-discriminatory for conserved loci; use strain-informative loci or whole-genome methods for attribution.","No species/strain conclusion is generated from percent identity alone."]};
  const {error:saveError}=await (db as any).from("biological_validation_reports").insert({organisation_id:m.organisation_id,external_source_record_id:recordId,validator_id:"markos-sequence-reference-matcher",validator_version:"1.0.0",check_id:"explicit_reference_sequence_alignment",status:"passed",method:"NCBI E-utilities FASTA retrieval and bounded Needleman-Wunsch alignment",inputs:{referenceAccession:accession,molecule},result,limitations:result.limitations,source_references:[{name:"NCBI Nucleotide/Protein",url:"https://www.ncbi.nlm.nih.gov/"}],created_by:user.id});
  if(saveError)return NextResponse.json({error:"Alignment completed but report persistence failed.",detail:saveError.message,result},{status:500});
  return NextResponse.json(result);
 }catch(e){return NextResponse.json({error:"Sequence reference matching failed.",detail:e instanceof Error?e.message:"Unknown error"},{status:502})}
}
