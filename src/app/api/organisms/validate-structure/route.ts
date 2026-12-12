import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { alignLocalProtein } from "@/lib/biology/sequence-intelligence";
export const runtime="nodejs";export const maxDuration=30;
type J=Record<string,any>;
async function get(url:string){const r=await fetch(url,{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error("RCSB HTTP "+r.status);return r.json() as Promise<J>}
export async function POST(req:Request){
 const db=await createClient();const {data:{user},error:ae}=await db.auth.getUser();if(ae||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:me}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(me||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const m=members[0] as {organisation_id:string;role:string};if(!["owner","admin","principal_investigator","researcher"].includes(m.role))return NextResponse.json({error:"Insufficient role."},{status:403});
 let b:J;try{b=await req.json()}catch{return NextResponse.json({error:"Valid JSON required."},{status:400})}
 const pdb=String(b.pdbId??"").toUpperCase(),recordId=String(b.recordId??""),sequence=String(b.sequence??"").replace(/\s/g,"").toUpperCase();
 if(!/^[0-9][A-Z0-9]{3}$/.test(pdb)||!sequence)return NextResponse.json({error:"Provide a valid four-character PDB ID and target sequence."},{status:400});
 if(sequence.length>5000)return NextResponse.json({error:"Target sequence exceeds 5,000 residues."},{status:413});
 try{
  const entry=await get("https://data.rcsb.org/rest/v1/core/entry/"+pdb);
  const ids=(entry.rcsb_entry_container_identifiers?.polymer_entity_ids??[]).map(String);
  const chains=[];
  for(const entityId of ids.slice(0,100)){
   const entity=await get("https://data.rcsb.org/rest/v1/core/polymer_entity/"+pdb+"/"+entityId);
   const entitySequence=String(entity.entity_poly?.pdbx_seq_one_letter_code_can??entity.entity_poly?.pdbx_seq_one_letter_code??"").replace(/[\s;]/g,"").toUpperCase();
   if(!entitySequence)continue;
   let metrics:J;try{metrics=alignLocalProtein(sequence,entitySequence) as unknown as J}catch{continue}
   chains.push({entityId,entityDescription:entity.rcsb_polymer_entity?.pdbx_description??null,sourceOrganisms:(entity.rcsb_entity_source_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null,sourceType:x.rcsb_gene_name?.value??null})),hostOrganisms:(entity.rcsb_entity_host_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null})),metrics,entitySequenceLength:entitySequence.length,chainIds:entity.rcsb_polymer_entity_container_identifiers?.asym_ids??[]});
  }
  chains.sort((a:J,b:J)=>Number(b.metrics.queryCoverage)-Number(a.metrics.queryCoverage)||Number(b.metrics.identity)-Number(a.metrics.identity));
  let expectedTaxonomyId:number|null=null;if(recordId){const {data:source}=await (db as any).from("external_source_records").select("organism_context_id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(source?.organism_context_id){const {data:context}=await (db as any).from("organism_contexts").select("organism_taxa(ncbi_taxonomy_id)").eq("id",source.organism_context_id).eq("organisation_id",m.organisation_id).maybeSingle();const tax=Array.isArray(context?.organism_taxa)?context.organism_taxa[0]:context?.organism_taxa;expectedTaxonomyId=Number.isFinite(Number(tax?.ncbi_taxonomy_id))?Number(tax.ncbi_taxonomy_id):null;}}\n  const response={pdbId:pdb,entryTitle:entry.struct?.title??null,experimentalMethods:entry.rcsb_entry_info?.experimental_method??null,resolutionAngstrom:entry.rcsb_entry_info?.resolution_combined??null,expectedTaxonomyId,method:"RCSB polymer-entity sequence retrieval plus bounded Smith-Waterman local protein alignment",chains:chains.map((c:J)=>({...c,sourceTaxonomyMatch:expectedTaxonomyId===null?null:c.sourceOrganisms.some((o:J)=>Number(o.taxonomyId)===expectedTaxonomyId)})),limitations:["Polymer entities may contain engineered constructs, tags, mutations, unresolved regions or chimeric sequence.","Entity source-organism metadata is not proof that the observed chain is the exact isolate/strain entered by the user.","Resolution and experimental method are reported when supplied by RCSB, but coordinate-level validation, occupancy, missing atoms, biological assembly, ligand state and docking suitability are not assessed.","No chain-level result is returned when RCSB provides no polymer sequence."]};
  if(recordId){const {data:source,error:sourceError}=await (db as any).from("external_source_records").select("id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(sourceError||!source)return NextResponse.json({error:"Structure source record not found in this workspace."},{status:404});const {error:reportError}=await (db as any).from("biological_validation_reports").insert({organisation_id:m.organisation_id,external_source_record_id:recordId,validator_id:"markos-structure-chain-validator",validator_version:"1.0.0",check_id:"pdb_polymer_entity_sequence_alignment",status:chains.length?"warning":"not_assessed",method:response.method,inputs:{pdbId:pdb,targetSequenceLength:sequence.length},result:response,limitations:response.limitations,source_references:[{name:"RCSB PDB",url:"https://www.rcsb.org/structure/"+pdb}],created_by:user.id});if(reportError)return NextResponse.json({error:"Structure validation completed but report persistence failed.",detail:reportError.message,response},{status:500});}
  return NextResponse.json(response);
 }catch(e){return NextResponse.json({error:"Structure chain validation failed.",detail:e instanceof Error?e.message:"Unknown RCSB error"},{status:502})}
}
