"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { generateComputationalAssayObservations } from "@/app/actions/assay-results";
import { fitFourPL } from "@/lib/dose-response";

async function context() {
  const supabase = (await createClient()) as any;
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
  const enrichedCompounds: Array<Record<string,unknown>>=compounds.map((x:Record<string,unknown>)=>{
    const desc=latest.get(String(x.id))||{};
    const lipinski=(desc.lipinski_rule_of_five||{}) as Record<string,unknown>;
    return {...x,clogp:desc.logp_wildman_crippen??null,tpsa:desc.tpsa_angstrom2??null,
      lipinski_status:lipinski.status??x.lipinski_rule_of_five??"not_assessed"};
  });
  const compoundById=new Map(enrichedCompounds.map(x=>[String(x.id),x]));
  // Docking runs are independent scientific records. Link them to candidates by the
  // exact organisation + compound + target tuple; never infer a match by name alone.
  const candidateRows=(a.data??[]) as Array<Record<string,unknown>>;
  const compoundIds=[...new Set(candidateRows.map(x=>String(x.source_compound_id||"")).filter(Boolean))];
  const targetIds=[...new Set(candidateRows.map(x=>String(x.target_id||"")).filter(Boolean))];
  const {data:dockingRuns,error:dockingError}=compoundIds.length&&targetIds.length
    ? await db.from("screening_jobs")
        .select("id,organisation_id,programme_id,target_id,compound_id,name,status,method,engine_name,engine_version,top_affinity_kcal,ranked_modes,parameters,docking_configuration,structure_accession,receptor_chain,runtime_seconds,created_at,completed_at,archived_at")
        .eq("organisation_id",c.organisationId)
        .eq("method","molecular_docking")
        .eq("status","completed")
        .is("archived_at",null)
        .in("compound_id",compoundIds)
        .in("target_id",targetIds)
        .order("completed_at",{ascending:false,nullsFirst:false})
        .order("created_at",{ascending:false})
    : {data:[],error:null};
  if(dockingError)return {ok:false as const,message:"Could not load linked docking evidence for candidates.",candidates:[],targets:[],compounds:[]};
  const latestDockingByPair=new Map<string,Record<string,unknown>>();
  for(const run of dockingRuns??[]){
    const key=String(run.compound_id)+":"+String(run.target_id);
    if(!latestDockingByPair.has(key))latestDockingByPair.set(key,run as Record<string,unknown>);
  }
  const candidates=candidateRows.map((candidate:Record<string,unknown>)=>{
    const compound=compoundById.get(String(candidate.source_compound_id));
    const pairKey=String(candidate.source_compound_id||"")+":"+String(candidate.target_id||"");
    const latestDocking= candidate.source_compound_id&&candidate.target_id ? latestDockingByPair.get(pairKey)??null : null;
    return {...candidate,
      docking_affinity_kcal:candidate.docking_affinity_kcal??latestDocking?.top_affinity_kcal??null,
      docking_evidence_source:candidate.docking_affinity_kcal!=null?"candidate_record":latestDocking?"linked_screening_job":null,
      latest_docking_run:latestDocking,
      molecular_weight:candidate.molecular_weight??compound?.molecular_weight??null,
      clogp:candidate.clogp??compound?.clogp??null,
      tpsa:candidate.tpsa??compound?.tpsa??null,
      lipinski_status:candidate.lipinski_status??compound?.lipinski_status??"not_assessed"};
  });
  return {ok:true as const,candidates,targets:b.data??[],compounds:enrichedCompounds};
}

export async function createScientificCandidate(input:{compoundId?:string;targetId?:string;programmeId?:string;candidateType:"small_molecule"|"natural_product"|"peptide"|"vaccine"|"biologic";label?:string;status?:"identified"|"preliminary_hit"|"confirmed_hit"|"lead_candidate"|"under_optimisation"|"on_hold"|"rejected"|"advanced"}) {
 const c=await context(); if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot create candidates."};
 const label=input.label?.trim()||"";
 if(!input.compoundId&&!label)return {ok:false as const,message:"Provide a candidate name or select a registered compound. A biological target is optional."};
 const [compound,target]=await Promise.all([
  input.compoundId?c.supabase.from("compounds").select("*").eq("id",input.compoundId).eq("organisation_id",c.organisationId).maybeSingle():Promise.resolve({data:null,error:null}),
  input.targetId?c.supabase.from("targets").select("id,programme_id,preferred_name").eq("id",input.targetId).eq("organisation_id",c.organisationId).maybeSingle():Promise.resolve({data:null,error:null})
 ]);
 if(input.compoundId&&(!compound.data||compound.error))return {ok:false as const,message:"The selected compound is unavailable in this workspace."};
 if(input.targetId&&(!target.data||target.error))return {ok:false as const,message:"The selected target is unavailable in this workspace."};
 const compoundProgramme=compound.data?.programme_id??null;
 const targetProgramme=target.data?.programme_id??null;
 if(compoundProgramme&&targetProgramme&&compoundProgramme!==targetProgramme)return {ok:false as const,message:"The selected compound and target belong to different programmes."};
 const programmeId=input.programmeId||compoundProgramme||targetProgramme||null;
 const candidateLabel=label||compound.data?.preferred_name||"Uncharacterised candidate";
 const candidateKey=compound.data?.inchikey||compound.data?.id||("unresolved:"+globalThis.crypto.randomUUID());
 const snapshot=compound.data?{compound_id:compound.data.id,preferred_name:compound.data.preferred_name,smiles:compound.data.canonical_smiles||compound.data.submitted_smiles,inchikey:compound.data.inchikey}:{compound_id:null,identity_status:"not_yet_assigned",researcher_supplied_label:candidateLabel};
 const {data,error}=await c.supabase.from("scientific_candidates").insert({
  organisation_id:c.organisationId,created_by:c.user.id,programme_id:programmeId,target_id:input.targetId||null,source_compound_id:input.compoundId||null,
  candidate_type:input.candidateType,candidate_key:candidateKey,label:candidateLabel,
  prioritisation_method:"researcher_curated",
  prioritisation_explanation:compound.data?"Promoted from the compound registry; biological target association may be assigned later. Evidence remains unassessed until supported by linked records.":"Registered as an unresolved candidate hypothesis. Compound identity and/or target association remain to be established; no identity or mechanism has been inferred.",
  evidence_class:"unassessed",review_status:"pending",status:input.status||"identified",source_snapshot:snapshot
 }).select("*").single();
 if(error||!data)return {ok:false as const,message:"Candidate could not be created. Check for a duplicate or conflicting candidate record."};
 revalidatePath("/scientific-candidates");return {ok:true as const,candidate:data};
}

export async function updateScientificCandidate(input:{id:string;status:"identified"|"preliminary_hit"|"confirmed_hit"|"lead_candidate"|"under_optimisation"|"on_hold"|"rejected"|"advanced";dockingAffinity?:number|null;potencyValue?:number|null;potencyEndpoint?:"IC50"|"EC50"|null;potencyUnit?:string|null;cytotoxicityValue?:number|null;cytotoxicityUnit?:string|null;knownLiabilities?:string[]}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot update candidates."};
 if(input.dockingAffinity!=null&&!Number.isFinite(input.dockingAffinity))return {ok:false as const,message:"Docking affinity must be numeric."};
 if(input.potencyValue!=null&&input.potencyValue<=0)return {ok:false as const,message:"Potency must be greater than zero."};
 if(input.cytotoxicityValue!=null&&input.cytotoxicityValue<=0)return {ok:false as const,message:"Cytotoxicity must be greater than zero."};
 const patch:Record<string,unknown>={status:input.status};
 if(input.dockingAffinity!==undefined)patch.docking_affinity_kcal=input.dockingAffinity;
 if(input.potencyValue!==undefined)patch.experimental_potency_value=input.potencyValue;
 if(input.potencyEndpoint!==undefined)patch.experimental_potency_endpoint=input.potencyEndpoint;
 if(input.potencyUnit!==undefined)patch.experimental_potency_unit=input.potencyUnit;
 if(input.cytotoxicityValue!==undefined)patch.mammalian_cytotoxicity_value=input.cytotoxicityValue;
 if(input.cytotoxicityUnit!==undefined)patch.mammalian_cytotoxicity_unit=input.cytotoxicityUnit;
 if(input.knownLiabilities!==undefined)patch.known_liabilities=input.knownLiabilities;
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


export async function promoteScreeningHit(input:{batchId:string;itemId:string;targetId:string}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot promote screening hits."};
 const {data:item,error:itemError}=await c.supabase.from("screening_batch_items").select("*,screening_batches!inner(id,organisation_id,programme_id,target_id,status)")
  .eq("id",input.itemId).eq("batch_id",input.batchId).eq("organisation_id",c.organisationId).maybeSingle();
 if(itemError||!item)return {ok:false as const,message:"Screening hit not found in this workspace."};
 const batch=(item as any).screening_batches;
 if(!batch||batch.organisation_id!==c.organisationId||batch.target_id!==input.targetId)return {ok:false as const,message:"Target does not match the screening batch."};
 if(item.execution_status!=="completed"||typeof item.affinity_kcal!=="number")return {ok:false as const,message:"Only completed docking hits with a recorded affinity can be promoted."};
 const smiles=item.canonical_smiles;
 if(!smiles)return {ok:false as const,message:"The hit has no validated canonical SMILES."};
 let compoundId=item.compound_id as string|null;
 if(!compoundId){
  const {data:compound,error:compoundError}=await c.supabase.from("compounds").insert({
   organisation_id:c.organisationId,programme_id:batch.programme_id||null,preferred_name:item.ligand_label,
   submitted_smiles:item.submitted_smiles,canonical_smiles:smiles,inchikey:item.inchikey||null,
   molecular_formula:item.molecular_formula||null,molecular_weight:item.molecular_weight||null,
   source_type:"manual",evidence_class:"computational_hypothesis",notes:"Promoted from batch virtual screening "+input.batchId
  }).select("id").single();
  if(compoundError||!compound)return {ok:false as const,message:"Could not create a compound record for this hit. It may already exist by InChIKey."};
  compoundId=compound.id;
 }
 const {data:existing,error:existingError}=await c.supabase.from("scientific_candidates").select("id").eq("organisation_id",c.organisationId).eq("target_id",input.targetId).eq("source_compound_id",compoundId).maybeSingle();
 if(existingError)return {ok:false as const,message:"Could not check for an existing candidate."};
 let candidateId=existing?.id as string|undefined;
 if(!candidateId){
  const {data:candidate,error:candidateError}=await c.supabase.from("scientific_candidates").insert({
   organisation_id:c.organisationId,created_by:c.user.id,programme_id:batch.programme_id||null,target_id:input.targetId,
   source_compound_id:compoundId,candidate_type:"small_molecule",candidate_key:item.inchikey||compoundId,
   label:item.ligand_label,prioritisation_method:"batch_virtual_screening",
   prioritisation_explanation:"Promoted from validated batch screening. Docking affinity is a computational prioritisation metric, not experimental potency.",
   evidence_class:"unassessed",review_status:"pending",status:"preliminary_hit",docking_affinity_kcal:item.affinity_kcal,
   molecular_weight:item.molecular_weight||null,clogp:item.clogp||null,tpsa:item.tpsa||null,
   source_snapshot:{batch_id:input.batchId,batch_item_id:item.id,compound_id:compoundId,canonical_smiles:smiles,inchikey:item.inchikey,affinity_kcal:item.affinity_kcal}
  }).select("id").single();
  if(candidateError||!candidate)return {ok:false as const,message:"Candidate registration failed. Check for a duplicate candidate key."};
  candidateId=candidate.id;
 }
 const {error:updateError}=await c.supabase.from("screening_batch_items").update({compound_id:compoundId,promoted_candidate_id:candidateId}).eq("id",item.id).eq("organisation_id",c.organisationId);
 if(updateError)return {ok:false as const,message:"Candidate created, but the screening hit link could not be updated."};
 revalidatePath("/scientific-candidates");return {ok:true as const,candidateId};
}


export async function updateScientificCandidateDetails(input:{id:string;label:string;candidateType:"small_molecule"|"natural_product"|"peptide"|"vaccine"|"biologic";targetId:string|null}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot edit candidates."};
 if(!/^[0-9a-f-]{36}$/i.test(input.id))return {ok:false as const,message:"Invalid candidate ID."};
 const label=input.label.trim();if(!label||label.length>240)return {ok:false as const,message:"Candidate name must contain 1–240 characters."};
 if(!["small_molecule","natural_product","peptide","vaccine","biologic"].includes(input.candidateType))return {ok:false as const,message:"Select a valid candidate type."};
 let targetProgramme:string|null=null;
 if(input.targetId){
  if(!/^[0-9a-f-]{36}$/i.test(input.targetId))return {ok:false as const,message:"Invalid biological target."};
  const {data:target,error}=await c.supabase.from("targets").select("id,programme_id").eq("id",input.targetId).eq("organisation_id",c.organisationId).maybeSingle();
  if(error||!target)return {ok:false as const,message:"The selected biological target is not available in this workspace."};
  targetProgramme=target.programme_id??null;
 }
 const {data:existing,error:readError}=await c.supabase.from("scientific_candidates").select("id,programme_id").eq("id",input.id).eq("organisation_id",c.organisationId).maybeSingle();
 if(readError||!existing)return {ok:false as const,message:"Candidate not found in this workspace."};
 if(existing.programme_id&&targetProgramme&&existing.programme_id!==targetProgramme)return {ok:false as const,message:"The selected target belongs to a different programme."};
 const {data,error}=await c.supabase.from("scientific_candidates").update({label,candidate_type:input.candidateType,target_id:input.targetId}).eq("id",input.id).eq("organisation_id",c.organisationId).select("id").maybeSingle();
 if(error||!data)return {ok:false as const,message:"Candidate details could not be saved."};
 revalidatePath("/scientific-candidates");return {ok:true as const};
}
export async function deleteScientificCandidateRecord(id:string) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!["owner","admin","principal_investigator"].includes(c.role))return {ok:false as const,message:"Only workspace owners, administrators or principal investigators can delete candidates."};
 if(!/^[0-9a-f-]{36}$/i.test(id))return {ok:false as const,message:"Invalid candidate ID."};
 const {data:candidate,error:readError}=await c.supabase.from("scientific_candidates").select("id").eq("id",id).eq("organisation_id",c.organisationId).maybeSingle();
 if(readError||!candidate)return {ok:false as const,message:"Candidate not found in this workspace."};
 const dependencies=[["research_project_record_links","scientific_candidate_id","project records"],["vaccine_candidate_epitopes","scientific_candidate_id","vaccine epitope records"],["research_artifacts","source_candidate_id","research artefacts"]] as const;
 for(const [table,column,label] of dependencies){
  const {count,error}=await c.supabase.from(table).select("id",{count:"exact",head:true}).eq(column,id).eq("organisation_id",c.organisationId);
  if(error)return {ok:false as const,message:"Could not verify linked "+label+". Nothing was deleted."};
  if((count??0)>0)return {ok:false as const,message:"This candidate is linked to "+label+". Remove or reassign those links before deleting it. No research evidence was deleted."};
 }
 const {data,error}=await c.supabase.from("scientific_candidates").delete().eq("id",id).eq("organisation_id",c.organisationId).select("id").maybeSingle();
 if(error||!data)return {ok:false as const,message:"Candidate could not be deleted. A protected research record may still reference it."};
 revalidatePath("/scientific-candidates");revalidatePath("/candidate-dossier");revalidatePath("/immunoinformatics");revalidatePath("/vaccine-research");revalidatePath("/research-reporting");return {ok:true as const};
}


/**
 * Promote the three highest-ranked completed Outbreak Co-Pilot hits into
 * candidate assessments and a 96-well sandbox assay design. This creates a
 * proposed plate map only; it never creates experimental observations.
 */
export async function promoteOutbreakTopHits(input:{runId:string;resultIds?:string[]}) {
 const c=await context();if("error"in c)return {ok:false as const,message:c.error};
 if(!writable.includes(c.role))return {ok:false as const,message:"Your workspace role cannot promote screening hits."};
 const {data:run,error:runError}=await c.supabase.from("batch_screening_runs").select("*").eq("id",input.runId).eq("organisation_id",c.organisationId).maybeSingle();
 if(runError||!run)return {ok:false as const,message:"Outbreak screening run not found in this workspace."};
 if(!run.programme_id)return {ok:false as const,message:"Assign this screening run to a research programme before creating candidate assessments."};
 const selectedIds=[...new Set((input.resultIds??[]).filter((id):id is string=>typeof id==="string"&&id.length>0))];
 if(selectedIds.length>3)return {ok:false as const,message:"Promote no more than three selected hits at once."};
 const baseQuery=c.supabase.from("batch_screening_results")
  .select("id,compound_id,ordinal,vina_affinity_kcal,evidence_rank,evidence_snapshot,execution_status,promoted_experiment_id,promoted_candidate_assessment_id,qsar_prediction_pic50,qsar_prediction_nm,qsar_uncertainty_sd")
  .eq("batch_run_id",input.runId).eq("organisation_id",c.organisationId)
  .eq("execution_status","completed").not("vina_affinity_kcal","is",null).order("vina_affinity_kcal",{ascending:true});
 const {data:results,error:resultsError}=await (selectedIds.length?baseQuery.in("id",selectedIds):baseQuery.limit(3));
 if(resultsError)return {ok:false as const,message:"Could not retrieve completed Outbreak screening results."};
 if(!results?.length)return {ok:false as const,message:"No completed docking hits with recorded affinity are available yet."};
 if(selectedIds.length&&results.length!==selectedIds.length)return {ok:false as const,message:"One or more selected hits are not completed results in this screening run."};
 // Promotion is resumable: existing source assays, simulation twins, observations,
 // curves, candidates and assessments are reloaded idempotently below.
 const compoundIds=results.map((r:any)=>r.compound_id);
 const {data:compounds,error:compoundError}=await c.supabase.from("compounds").select("id,preferred_name,canonical_smiles,inchikey,molecular_formula,molecular_weight").eq("organisation_id",c.organisationId).in("id",compoundIds);
 if(compoundError||!compounds||compounds.length!==results.length)return {ok:false as const,message:"One or more screened compounds are no longer available in this workspace."};
 const byId=new Map<string,any>(compounds.map((x:any)=>[String(x.id),x]));
 const adminUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!adminUrl||!serviceKey)return {ok:false as const,message:"Secure simulation and dose-response persistence are not configured."};
 const adminDb=createSupabaseClient(adminUrl,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
 const concentrations=[0.001,0.003,0.01,0.03,0.1,0.3,1,3,10],plateRows="ABCDEFGH";
 const promoted:string[]=[],sourceExperimentIds:string[]=[],twinExperimentIds:string[]=[],curveIds:string[]=[];
 for(const result of results){
  const compound=byId.get(String(result.compound_id));
  if(!compound)return {ok:false as const,message:"A screened compound could not be resolved."};
  const manifestWells:any[]=[];
  for(let ci=0;ci<concentrations.length;ci++)for(let replicate=1;replicate<=3;replicate++){
   const index=ci*3+replicate-1,coordinate=plateRows[Math.floor(index/12)]+String(index%12+1);
   manifestWells.push({well:coordinate,wellCoordinate:coordinate,sampleId:compound.id,compoundId:compound.id,targetId:run.target_id,concentration:concentrations[ci],unit:"µM",replicate,role:"test_sample"});
  }
  const {data:existingSource,error:existingSourceError}=await c.supabase.from("experiments").select("id")
   .eq("organisation_id",c.organisationId).eq("programme_id",run.programme_id)
   .contains("sample_manifest",{sourceBatchResultId:result.id}).maybeSingle();
  if(existingSourceError)return {ok:false as const,message:"Could not check for a previous assay design for "+compound.preferred_name+"."};
  let sourceExperiment=existingSource;
  if(!sourceExperiment){
   const inserted=await c.supabase.from("experiments").insert({
    organisation_id:c.organisationId,programme_id:run.programme_id,target_id:run.target_id,compound_id:compound.id,
    name:"Batch virtual assay design · "+compound.preferred_name+" · "+new Date().toISOString().slice(0,10),
    experiment_type:"virtual_assay_design",status:"planned",workspace_mode:"live",biological_system:run.pathogen_name,
    protocol_name:"Nine-point 4PL computational follow-up design",protocol_version:"1.0",
    protocol_reference:"Generated from Outbreak Co-Pilot screening run "+run.id,
    controls:{negative_control:"Not modelled; assay lead must define controls before wet-lab work."},
    conditions:{design_only:true,concentration_unit:"µM",concentrations_uM:concentrations,assumption:"Simulated scenario, not an experimental protocol."},
    replicate_design:{format:96,concentrations_uM:concentrations,hit_replicates_per_concentration:3,design_only:true},
    sample_manifest:{wells:manifestWells,sourceBatchResultId:result.id,sourceBatchRunId:run.id,compoundId:compound.id},
    quality_control:{status:"not_assessed",note:"Computational scenario only; no wet-lab QC."},
    instrument_metadata:{simulation:true,source:"Outbreak Co-Pilot",batch_run_id:run.id},
    limitations:"QSAR-informed or parametric simulated curve only; not experimental potency."
   }).select("id").single();
   if(inserted.error||!inserted.data)return {ok:false as const,message:"Could not create the source assay design for "+compound.preferred_name+": "+String(inserted.error?.message??"")};
   sourceExperiment=inserted.data;
  }
  sourceExperimentIds.push(String(sourceExperiment.id));
  const {data:existingLayout,error:existingLayoutError}=await c.supabase.from("plate_layouts").select("id")
   .eq("organisation_id",c.organisationId).eq("experiment_id",sourceExperiment.id).eq("workspace_mode","live")
   .order("layout_version",{ascending:false}).limit(1).maybeSingle();
  if(existingLayoutError)return {ok:false as const,message:"Could not reload the plate layout for "+compound.preferred_name+"."};
  let layout=existingLayout;
  if(!layout){
   const insertedLayout=await c.supabase.from("plate_layouts").insert({
    organisation_id:c.organisationId,experiment_id:sourceExperiment.id,programme_id:run.programme_id,
    plate_format:96,layout_version:1,workspace_mode:"live",created_by:c.user.id,
    defaults:{design_only:true,source_run_id:run.id,concentration_unit:"µM"},range_rows:[]
   }).select("id").single();
   if(insertedLayout.error||!insertedLayout.data)return {ok:false as const,message:"The assay design exists, but its 96-well layout failed for "+compound.preferred_name+": "+String(insertedLayout.error?.message??"")};
   layout=insertedLayout.data;
  }
  const {data:existingWells,error:existingWellsError}=await c.supabase.from("plate_wells").select("well_coordinate")
   .eq("organisation_id",c.organisationId).eq("plate_layout_id",layout.id);
  if(existingWellsError)return {ok:false as const,message:"Could not inspect saved well assignments for "+compound.preferred_name+"."};
  if((existingWells??[]).length===0){
   const wells:any[]=[];
   for(let i=0;i<96;i++){
    const coordinate=plateRows[Math.floor(i/12)]+String(i%12+1),assigned=manifestWells.find(w=>w.wellCoordinate===coordinate);
    wells.push({organisation_id:c.organisationId,plate_layout_id:layout.id,well_coordinate:coordinate,
     sample_id:assigned?.sampleId??null,label:assigned?compound.preferred_name:"Unassigned",role:assigned?"test_sample":"blank",
     replicate_number:assigned?.replicate??1,concentration_numeric:assigned?.concentration??null,
     concentration_unit:assigned?"µM":null,compound_id:assigned?compound.id:null,target_id:assigned?run.target_id:null,
     workspace_mode:"live",metadata:{design_only:true,source_batch_result_id:result.id}});
   }
   const {error:wellsError}=await c.supabase.from("plate_wells").insert(wells);
   if(wellsError)return {ok:false as const,message:"The 96-well layout could not be saved for "+compound.preferred_name+": "+String(wellsError.message??"")};
  }else if(existingWells.length!==96){
   return {ok:false as const,message:"The existing 96-well design is incomplete ("+existingWells.length+"/96 wells). It was not overwritten; review the plate layout before retrying."};
  }
  const qsarNm=Number(result.qsar_prediction_nm),hasQsar=Number.isFinite(qsarNm)&&qsarNm>0;
  const scenarioPotency=hasQsar?qsarNm/1000:0.1;
  const provenanceType=hasQsar?"simulated_tier2_qsar" as const:"simulated_tier4_parametric" as const;
  const simulation=await generateComputationalAssayObservations({
   experimentId:String(sourceExperiment.id),provenanceType,
   evidence:hasQsar?[{source:"Outbreak batch QSAR estimate",sourceId:String(result.id),sourceUrl:"",endpoint:"pIC50",value:Number(result.qsar_prediction_pic50),unit:"pIC50",relation:"predicted"}]:[],
   config:{model:"4pl_hill",direction:"inhibitory",scale:"normalized_0_100",potency:scenarioPotency,potencyKind:"IC50",concentrationUnit:"µM",hillSlope:1,top:100,bottom:0,cvPercent:3,seed:1,endpoint:"% Inhibition",responseUnit:"%"}
  });
  if(!simulation.ok)return {ok:false as const,message:"Simulation failed for "+compound.preferred_name+": "+simulation.message};
  const simulatedRows=simulation.records as Array<Record<string,any>>;
  if(simulatedRows.length!==27)return {ok:false as const,message:"Expected 27 simulated test observations for "+compound.preferred_name+"; received "+simulatedRows.length+"."};
  const points=simulatedRows.map(row=>({concentration:Number(row.concentration_numeric),response:Number(row.value_numeric)}));
  let fit;
  try{fit=fitFourPL(points);}catch(error){return {ok:false as const,message:"4PL fit failed for "+compound.preferred_name+": "+(error instanceof Error?error.message:"Numerical fitting error")};}
  const twinId=String(simulation.experimentId);
  const fitParameters={bottom:fit.bottom,top:fit.top,log10EC50:fit.log10EC50,EC50:fit.ec50,hillSlope:fit.hillSlope,R2:fit.r2,RMSE:fit.rmse,iterations:fit.iterations,converged:fit.converged,log10EC50CiLow:fit.log10EC50CiLow,log10EC50CiHigh:fit.log10EC50CiHigh,EC50CiLow:fit.ec50CiLow,EC50CiHigh:fit.ec50CiHigh,standardErrors:fit.standardErrors,predicted:fit.predicted,residuals:fit.residuals};
  const {data:existingCurve,error:existingCurveError}=await adminDb.from("dose_response_curves").select("id")
   .eq("organisation_id",c.organisationId).eq("experiment_id",twinId).eq("provenance_type",provenanceType).maybeSingle();
  if(existingCurveError)return {ok:false as const,message:"Could not check for an existing 4PL curve for "+compound.preferred_name+"."};
  let curve=existingCurve;
  if(!curve){
   const insertedCurve=await adminDb.from("dose_response_curves").insert({
    organisation_id:c.organisationId,programme_id:run.programme_id,experiment_id:twinId,compound_id:compound.id,target_id:run.target_id,
    concentration_unit:"µM",response_definition:"% Inhibition (%) · "+(hasQsar?"QSAR-informed simulation":"Tier 4 parametric scenario"),
    observations:points,fit_parameters:fitParameters,diagnostics:{r2:fit.r2,rmse:fit.rmse,iterations:fit.iterations,converged:fit.converged,
     confidence_interval_method:"local Jacobian covariance approximation; unavailable if singular",scenario_potency_uM:scenarioPotency,
     scenario_source:hasQsar?"batch QSAR prediction":"explicit default parametric assumption",simulated_observation_count:27,
     simulation_seed:simulatedRows[0]?.simulation_manifest?.seed,simulation_provenance:provenanceType},
    is_provisional:!fit.converged||fit.ec50<Math.min(...concentrations)||fit.ec50>Math.max(...concentrations),
    workspace_mode:"sandbox",source_observation_ids:simulatedRows.map(row=>String(row.id)),
    provenance_type:provenanceType,created_by:c.user.id
   }).select("id").single();
   if(insertedCurve.error||!insertedCurve.data)return {ok:false as const,message:"4PL fitting completed, but the curve could not be persisted for "+compound.preferred_name+": "+String(insertedCurve.error?.message??"unknown error")};
   curve=insertedCurve.data;
  }
  curveIds.push(String(curve.id));
  const {data:existing,error:existingError}=await c.supabase.from("scientific_candidates").select("id").eq("organisation_id",c.organisationId).eq("target_id",run.target_id).eq("source_compound_id",compound.id).maybeSingle();
  if(existingError)return {ok:false as const,message:"Simulation saved, but candidate lookup failed for "+compound.preferred_name+"."};
  let candidateId=existing?.id as string|undefined;
  if(!candidateId){
   const {data:candidate,error:candidateError}=await c.supabase.from("scientific_candidates").insert({
    organisation_id:c.organisationId,created_by:c.user.id,programme_id:run.programme_id,target_id:run.target_id,
    source_compound_id:compound.id,candidate_type:"small_molecule",candidate_key:compound.inchikey||compound.id,
    label:compound.preferred_name,prioritisation_method:"outbreak_batch_virtual_screening",
    prioritisation_explanation:"Prioritised by completed AutoDock Vina screening. Docking is computational evidence only and does not establish experimental potency.",
    evidence_class:"computational_hypothesis",review_status:"pending",status:"preliminary_hit",docking_affinity_kcal:result.vina_affinity_kcal,
    source_snapshot:{outbreak_run_id:run.id,batch_screening_result_id:result.id,compound_id:compound.id,inchikey:compound.inchikey,canonical_smiles:compound.canonical_smiles}
   }).select("id").single();
   if(candidateError||!candidate)return {ok:false as const,message:"Simulation saved, but candidate registration failed for "+compound.preferred_name+"."};
   candidateId=candidate.id;
  }
  const {data:existingAssessment,error:existingAssessmentError}=await c.supabase.from("candidate_assessments").select("id")
   .eq("organisation_id",c.organisationId).eq("programme_id",run.programme_id).eq("compound_id",compound.id)
   .contains("evidence_summary",{result_id:result.id}).maybeSingle();
  if(existingAssessmentError)return {ok:false as const,message:"Could not check the existing candidate assessment for "+compound.preferred_name+"."};
  let assessment=existingAssessment;
  if(!assessment){
   const insertedAssessment=await c.supabase.from("candidate_assessments").insert({
    organisation_id:c.organisationId,programme_id:run.programme_id,compound_id:compound.id,assessment_stage:"computational_triage",decision:"more_data_required",
    rationale:"Virtual-screen docking and a simulated follow-up curve are computational hypotheses only. No experimental binding, potency, selectivity or cytotoxicity has been measured.",
    evidence_summary:{source:"Outbreak Co-Pilot",run_id:run.id,result_id:result.id,candidate_id:candidateId,vina_affinity_kcal:result.vina_affinity_kcal,
     qsar_prediction_pic50:result.qsar_prediction_pic50,simulation_provenance:provenanceType,simulation_seed:simulatedRows[0]?.simulation_manifest?.seed,
     simulation_experiment_id:twinId,dose_response_curve_id:curve.id,fit_parameters:fitParameters},
    known_liabilities:[],unresolved_questions:["Does the compound bind the target experimentally?","Is activity selective and reproducible?","What are the cytotoxicity and assay-interference profiles?"]
   }).select("id").single();
   if(insertedAssessment.error||!insertedAssessment.data)return {ok:false as const,message:"Candidate and curve saved, but evidence assessment failed for "+compound.preferred_name+": "+String(insertedAssessment.error?.message??"")};
   assessment=insertedAssessment.data;
  }
  const {error:linkError}=await c.supabase.from("batch_screening_results").update({promoted_experiment_id:twinId,promoted_candidate_assessment_id:assessment.id}).eq("id",result.id).eq("organisation_id",c.organisationId);
  if(linkError)return {ok:false as const,message:"Candidate created, but screening-result provenance could not be linked for "+compound.preferred_name+"."};
  if(!candidateId)return {ok:false as const,message:"Candidate registration did not return an identifier for "+compound.preferred_name+"."};
  const resolvedCandidateId:string=candidateId;
  const sourceRef=JSON.stringify({batch_run_id:run.id,batch_result_id:result.id,candidate_id:resolvedCandidateId,source_experiment_id:sourceExperiment.id,experiment_id:twinId,curve_id:curve.id,assessment_id:assessment.id,simulation_provenance:provenanceType,simulation_seed:simulatedRows[0]?.simulation_manifest?.seed});
  const edges=[
   {organisation_id:c.organisationId,programme_id:run.programme_id,source_type:"scientific_candidate",source_id:resolvedCandidateId,target_type:"compound",target_id:compound.id,relationship:"derived_from",confidence:"low",rationale:"Candidate promoted from a completed virtual-screen result.",source_reference:sourceRef,created_by:c.user.id},
   {organisation_id:c.organisationId,programme_id:run.programme_id,source_type:"scientific_candidate",source_id:resolvedCandidateId,target_type:"target",target_id:run.target_id,relationship:"supports",confidence:"low",rationale:"Virtual screening was performed against this biological target.",source_reference:sourceRef,created_by:c.user.id},
   {organisation_id:c.organisationId,programme_id:run.programme_id,source_type:"scientific_candidate",source_id:resolvedCandidateId,target_type:"experiment",target_id:twinId,relationship:"derived_from",confidence:"low",rationale:"Candidate linked to its sandbox simulation twin and simulated observations.",source_reference:sourceRef,created_by:c.user.id},
   {organisation_id:c.organisationId,programme_id:run.programme_id,source_type:"scientific_candidate",source_id:resolvedCandidateId,target_type:"dose_response_curve",target_id:curve.id,relationship:"derived_from",confidence:"low",rationale:"Candidate linked to a 4PL curve fitted from simulated observations, not experimental potency.",source_reference:sourceRef,created_by:c.user.id},
   {organisation_id:c.organisationId,programme_id:run.programme_id,source_type:"screening_workflow",source_id:run.id,target_type:"scientific_candidate",target_id:resolvedCandidateId,relationship:"supports",confidence:"low",rationale:"Completed virtual-screen workflow promoted this scientific candidate.",source_reference:sourceRef,created_by:c.user.id}
  ];
  const {error:edgeError}=await c.supabase.from("evidence_relationships").upsert(edges,{onConflict:"organisation_id,source_type,source_id,target_type,target_id,relationship"});
  if(edgeError)return {ok:false as const,message:"Evidence relationship linking failed for "+compound.preferred_name+": "+String(edgeError.message??"")};
  promoted.push(resolvedCandidateId);twinExperimentIds.push(twinId);
 }
 revalidatePath("/experiments");revalidatePath("/assay-results");revalidatePath("/assay-analysis");revalidatePath("/dose-response");revalidatePath("/scientific-candidates");revalidatePath("/candidate-dossier");revalidatePath("/research-reporting");revalidatePath("/evidence-relationships");
 return {ok:true as const,sourceExperimentIds,twinExperimentIds,curveIds,candidateIds:promoted,hitCount:results.length,wellCount:96,simulatedObservationCount:results.length*27};
}
