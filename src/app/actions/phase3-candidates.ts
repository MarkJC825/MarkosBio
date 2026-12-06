"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function context() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { error: "Authentication required." as const };
  const { data: memberships, error: membershipError } = await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select one active workspace before continuing." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id as string, role: memberships[0].role as string };
}
const writable = ["owner","admin","principal_investigator","researcher"];
const reviewable = ["owner","admin","principal_investigator","reviewer"];

export async function listScientificCandidates() {
  const c = await context(); if ("error" in c) return { ok:false as const,message:c.error,candidates:[],targets:[],compounds:[] };
  const [a,b,d] = await Promise.all([
    c.supabase.from("scientific_candidates").select("*").eq("organisation_id",c.organisationId).order("created_at",{ascending:false}).limit(500),
    c.supabase.from("targets").select("id,preferred_name,organism,programme_id").eq("organisation_id",c.organisationId).order("preferred_name"),
    c.supabase.from("compounds").select("id,preferred_name,submitted_smiles,canonical_smiles,molecular_formula,molecular_weight,programme_id").eq("organisation_id",c.organisationId).order("preferred_name")
  ]);
  if(a.error||b.error||d.error) return {ok:false as const,message:"Candidate registry unavailable. Apply migration 0056.",candidates:[],targets:[],compounds:[]};
  const compounds=(d.data??[]) as Array<Record<string,unknown>>;
  const ids=compounds.map(x=>String(x.id));
  const db=c.supabase as any;
  const {data:analyses,error:analysisError}=ids.length
    ? await db.from("molecular_analyses").select("compound_id,descriptors,created_at").eq("organisation_id",c.organisationId).in("compound_id",ids).order("created_at",{ascending:false})
    : {data:[],error:null};
  if(analysisError)return {ok:false as const,message:"Could not load molecular descriptor provenance.",candidates:[],targets:[],compounds:[]};
  const latest=new Map<string,Record<string,unknown>>();
  for(const row of analyses??[])if(!latest.has(String(row.compound_id)))latest.set(String(row.compound_id),(row.descriptors||{}) as Record<string,unknown>);
  const enrichedCompounds=compounds.map(x=>{
    const desc=latest.get(String(x.id))||{};
    const lipinski=(desc.lipinski_rule_of_five||{}) as Record<string,unknown>;
    return {...x,clogp:desc.logp_wildman_crippen??null,tpsa:desc.tpsa_angstrom2??null,
      lipinski_status:lipinski.status??x.lipinski_rule_of_five??"not_assessed"};
  });
  const compoundById=new Map(enrichedCompounds.map(x=>[String(x.id),x]));
  const candidates=(a.data??[]).map((candidate:Record<string,unknown>)=>{
    const compound=compoundById.get(String(candidate.source_compound_id));
    return {...candidate,
      molecular_weight:candidate.molecular_weight??compound?.molecular_weight??null,
      clogp:candidate.clogp??compound?.clogp??null,
      tpsa:candidate.tpsa??compound?.tpsa??null,
      lipinski_status:candidate.lipinski_status??compound?.lipinski_status??"not_assessed"};
  });
  return {ok:true as const,candidates,targets:b.data??[],compounds:enrichedCompounds};
}

export async function createScientificCandidate(input:{compoundId:string;targetId:string;programmeId?:string;candidateType:"small_molecule"|"natural_product"|"peptide"|"vaccine"|"biologic";label?:string;status?:"identified"|"preliminary_hit"|"confirmed_hit"|"lead_candidate"|"under_optimisation"|"on_hold"|"rejected"|"advanced"}) {
 const c=await context(); if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot create candidates."};
 if(!input.compoundId||!input.targetId)return {ok:false as const,message:"Select both a registered compound and target."};
 const [compound,target]=await Promise.all([
 c.supabase.from("compounds").select("*").eq("id",input.compoundId).eq("organisation_id",c.organisationId).maybeSingle(),
 c.supabase.from("targets").select("id,programme_id,preferred_name").eq("id",input.targetId).eq("organisation_id",c.organisationId).maybeSingle()]);
 if(!compound.data||!target.data)return {ok:false as const,message:"Compound and target must belong to this workspace."};
 const programmeId=input.programmeId||compound.data.programme_id||target.data.programme_id||null;
 if(compound.data.programme_id&&target.data.programme_id&&compound.data.programme_id!==target.data.programme_id)return {ok:false as const,message:"Compound and target belong to different programmes."};
 const {data,error}=await c.supabase.from("scientific_candidates").insert({
 organisation_id:c.organisationId,created_by:c.user.id,programme_id:programmeId,target_id:input.targetId,source_compound_id:input.compoundId,
 candidate_type:input.candidateType,candidate_key:compound.data.inchikey||compound.data.id,label:input.label||compound.data.preferred_name,
 prioritisation_method:"researcher_curated",prioritisation_explanation:"Promoted from the compound registry; evidence fields remain unassessed until supported by linked records.",
 evidence_class:"unassessed",review_status:"pending",status:input.status||"identified",
 source_snapshot:{compound_id:compound.data.id,preferred_name:compound.data.preferred_name,smiles:compound.data.canonical_smiles||compound.data.submitted_smiles,inchikey:compound.data.inchikey}
 }).select("*").single();
 if(error||!data)return {ok:false as const,message:"Candidate could not be created. Check that it has not already been registered."};
 revalidatePath("/scientific-candidates");return {ok:true as const,candidate:data};
}

export async function updateScientificCandidate(input:{id:string;status:"identified"|"preliminary_hit"|"confirmed_hit"|"lead_candidate"|"under_optimisation"|"on_hold"|"rejected"|"advanced";dockingAffinity?:number|null;potencyValue?:number|null;potencyEndpoint?:"IC50"|"EC50"|null;potencyUnit?:string|null;cytotoxicityValue?:number|null;cytotoxicityUnit?:string|null;knownLiabilities?:string[]}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot update candidates."};
 if(input.dockingAffinity!=null&&!Number.isFinite(input.dockingAffinity))return {ok:false as const,message:"Docking affinity must be numeric."};
 if(input.potencyValue!=null&&input.potencyValue<=0)return {ok:false as const,message:"Potency must be greater than zero."};
 if(input.cytotoxicityValue!=null&&input.cytotoxicityValue<=0)return {ok:false as const,message:"Cytotoxicity must be greater than zero."};
 const patch={status:input.status,docking_affinity_kcal:input.dockingAffinity??null,experimental_potency_value:input.potencyValue??null,experimental_potency_endpoint:input.potencyEndpoint??null,experimental_potency_unit:input.potencyUnit??null,mammalian_cytotoxicity_value:input.cytotoxicityValue??null,mammalian_cytotoxicity_unit:input.cytotoxicityUnit??null,known_liabilities:input.knownLiabilities??[]};
 const {data,error}=await c.supabase.from("scientific_candidates").update(patch).eq("id",input.id).eq("organisation_id",c.organisationId).select("*").maybeSingle();
 if(error||!data)return {ok:false as const,message:"Candidate update failed or record not found."};
 revalidatePath("/scientific-candidates");return {ok:true as const,candidate:data};
}

export async function reviewResearchArtifact(input:{id:string;decision:"approved"|"rejected";notes?:string}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!reviewable.includes(c.role))return {ok:false as const,message:"Only a Data Steward (reviewer), Principal Investigator or workspace administrator can review artefacts."};
 const {data:artifact,error:readError}=await c.supabase.from("research_artifacts").select("id,checksum_sha256,verification_status").eq("id",input.id).eq("organisation_id",c.organisationId).maybeSingle();
 if(readError||!artifact)return {ok:false as const,message:"Artefact not found."};
 if(!artifact.checksum_sha256)return {ok:false as const,message:"Cannot approve an artefact without a verified SHA-256 checksum."};
 const {data,error}=await c.supabase.from("research_artifacts").update({verification_status:input.decision,reviewed_by:c.user.id,reviewed_at:new Date().toISOString(),review_notes:input.notes||null}).eq("id",input.id).eq("organisation_id",c.organisationId).select("id").maybeSingle();
 if(error||!data)return {ok:false as const,message:"Artefact review could not be saved."};
 revalidatePath("/research-artefacts");return {ok:true as const};
}
