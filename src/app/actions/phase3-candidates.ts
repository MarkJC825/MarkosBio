"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { generateGeneralizedObservations } from "@/lib/simulation-engine";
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
 if(!run.programme_id)return {ok:false as const,message:"Assign this screening run to a research programme before promotion."};
 const selected=[...new Set((input.resultIds??[]).filter((x):x is string=>typeof x==="string"&&/^[0-9a-f-]{36}$/i.test(x)))];
 if(selected.length>3||(input.resultIds??[]).length!==selected.length)return {ok:false as const,message:"Select no more than three valid screening results."};
 const q=c.supabase.from("batch_screening_results").select("id,compound_id,vina_affinity_kcal,execution_status,qsar_prediction_pic50,qsar_prediction_nm,evidence_snapshot")
  .eq("batch_run_id",input.runId).eq("organisation_id",c.organisationId).eq("execution_status","completed")
  .not("vina_affinity_kcal","is",null)
  .order("qsar_prediction_pic50",{ascending:false,nullsFirst:false})
  .order("vina_affinity_kcal",{ascending:true});
 const {data:results,error:resultsError}=await (selected.length?q.in("id",selected):q.limit(3));
 if(resultsError||!results?.length)return {ok:false as const,message:"No completed screening hits with recorded docking affinity were found."};
 if(selected.length&&results.length!==selected.length)return {ok:false as const,message:"One or more selected hits are not completed results in this run."};
 const {data:compounds,error:compoundError}=await c.supabase.from("compounds")
  .select("id,preferred_name,canonical_smiles,inchikey,molecular_weight").eq("organisation_id",c.organisationId)
  .in("id",results.map((r:any)=>r.compound_id));
 if(compoundError||!compounds||compounds.length!==results.length)return {ok:false as const,message:"One or more screened compounds are unavailable in this workspace."};
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return {ok:false as const,message:"Secure transactional promotion is not configured."};
 const db=createSupabaseClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const concentrations=[0.001,0.003,0.01,0.03,0.1,0.3,1,3,10],rows="ABCDEFGH";
 const ids:string[]=[],sources:string[]=[],twins:string[]=[],curves:string[]=[];
 for(const result of results as any[]){
  const compound=(compounds as any[]).find(x=>x.id===result.compound_id);
  if(!compound)return {ok:false as const,message:"A screened compound could not be resolved."};
  const seed=Number.parseInt(String(result.id).replace(/-/g,"").slice(0,6),16);
  const potency=Number(result.qsar_prediction_nm)>0?Number(result.qsar_prediction_nm)/1000:0.1;
  const provenance=Number(result.qsar_prediction_nm)>0?"simulated_tier2_qsar" as const:"simulated_tier4_parametric" as const;
  const wells=Array.from({length:96},(_,i)=>{
   const assigned=i<27,concentration=concentrations[Math.floor(i/3)],replicate=i%3+1;
   return {well_coordinate:rows[Math.floor(i/12)]+String(i%12+1),sample_id:assigned?compound.id:null,
    label:assigned?compound.preferred_name:"Unassigned",role:assigned?"test_sample":"blank",
    concentration_numeric:assigned?concentration:null,concentration_unit:assigned?"µM":null,
    replicate_number:assigned?replicate:1,metadata:{source_batch_result_id:result.id,design_only:true}};
  });
  const config={model:"4pl_hill" as const,direction:"inhibitory" as const,scale:"normalized_0_100" as const,
   potency,potencyKind:"IC50" as const,concentrationUnit:"µM",hillSlope:1,top:100,bottom:0,
   cvPercent:3,seed,endpoint:"% Inhibition",responseUnit:"%"};
  let simulated;
  try {
   simulated=generateGeneralizedObservations(wells.slice(0,27).map(w=>({
    wellCoordinate:w.well_coordinate,sampleId:String(compound.id),concentration:Number(w.concentration_numeric),
    concentrationUnit:"µM",replicate:w.replicate_number,compoundId:String(compound.id),targetId:String(run.target_id)
   })),config,provenance);
  } catch(e) {return {ok:false as const,message:"Simulation failed for "+compound.preferred_name+": "+(e instanceof Error?e.message:"Invalid inputs")};}
  const observations=simulated.map(o=>({endpoint:"% Inhibition",endpoint_key:"% Inhibition",
   value_numeric:o.value,unit:"%",concentration_numeric:o.concentration,concentration_unit:o.concentrationUnit,
   sample_id:o.sampleId,replicate_number:o.replicate,well_coordinate:o.wellCoordinate,
   provenance_type:provenance,assay_conditions:{computational:true,simulation_twin:true},
   provenance_metadata:{source:"MARKOS BIO generalized assay simulation engine"},
   simulation_manifest:o.simulationManifest}));
  const points=observations.map(o=>({concentration:Number(o.concentration_numeric),response:Number(o.value_numeric)}));
  let fit:any;try{fit=fitFourPL(points);}catch(e){return {ok:false as const,message:"4PL fitting failed for "+compound.preferred_name+": "+(e instanceof Error?e.message:"Numerical error")};}
  const fitParameters={bottom:fit.bottom,top:fit.top,log10EC50:fit.log10EC50,EC50:fit.ec50,hillSlope:fit.hillSlope,
   R2:fit.r2,RMSE:fit.rmse,iterations:fit.iterations,converged:fit.converged,
   log10EC50CiLow:fit.log10EC50CiLow,log10EC50CiHigh:fit.log10EC50CiHigh,
   EC50CiLow:fit.ec50CiLow,EC50CiHigh:fit.ec50CiHigh,standardErrors:fit.standardErrors,
   predicted:fit.predicted,residuals:fit.residuals};
  const manifest={wells:wells.map(w=>({well:w.well_coordinate,wellCoordinate:w.well_coordinate,
   sampleId:w.sample_id,compoundId:compound.id,targetId:run.target_id,concentration:w.concentration_numeric,
   unit:w.concentration_unit,replicate:w.replicate_number,role:w.role})),
   sourceBatchResultId:result.id,sourceBatchRunId:run.id,compoundId:compound.id};
  const sourceRef=JSON.stringify({batch_run_id:run.id,batch_result_id:result.id,simulation_seed:seed,provenance});
  const payload={
   created_by:c.user.id,wells,observations,provenance_type:provenance,
   candidate:{organisation_id:c.organisationId,target_id:run.target_id,source_compound_id:compound.id,
    candidate_type:"small_molecule",candidate_key:compound.inchikey||compound.id,label:compound.preferred_name,
    prioritisation_method:"outbreak_batch_virtual_screening",
    prioritisation_explanation:"Docking is computational prioritisation only and does not establish experimental potency.",
    evidence_class:"computational_hypothesis",review_status:"pending",status:"preliminary_hit",
    source_snapshot:{batch_run_id:run.id,batch_result_id:result.id,compound_id:compound.id,
     canonical_smiles:compound.canonical_smiles,inchikey:compound.inchikey,simulation_seed:seed}},
   assessment:{assessment_stage:"computational_triage",decision:"more_data_required",
    rationale:"Virtual-screen docking and simulated follow-up curves are computational hypotheses only. No experimental potency or selectivity has been measured.",
    evidence_summary:{source:"Outbreak Co-Pilot",run_id:run.id,result_id:result.id,
     vina_affinity_kcal:result.vina_affinity_kcal,qsar_prediction_pic50:result.qsar_prediction_pic50,
     simulation_provenance:provenance,simulation_seed:seed,fit_parameters:fitParameters},
    known_liabilities:[],unresolved_questions:["Experimental target binding is unverified.","Selectivity and reproducibility are unverified.","Cytotoxicity and assay interference are unmeasured."]},
   edges:[
    {target_type:"compound",target_id:compound.id,relationship:"derived_from",confidence:"low",rationale:"Promoted from completed virtual screening.",source_reference:sourceRef},
    {target_type:"target",target_id:run.target_id,relationship:"supports",confidence:"low",rationale:"Virtual screen used this target.",source_reference:sourceRef},
    {target_type:"screening_workflow",target_id:run.id,relationship:"derived_from",confidence:"low",rationale:"Completed screening run provenance.",source_reference:sourceRef}],
   source_experiment:{name:"Batch virtual assay design · "+compound.preferred_name+" · "+String(result.id).slice(0,8),
    biological_system:run.pathogen_name,controls:{negative_control:"Not modelled; define before wet-lab work."},
    conditions:{design_only:true,concentration_unit:"µM",concentrations_uM:concentrations},
    replicate_design:{format:96,concentrations_uM:concentrations,hit_replicates_per_concentration:3},
    sample_manifest:manifest},
   simulation_experiment:{name:"Batch virtual assay design · "+compound.preferred_name+" [In Silico Simulation]",
    sample_manifest:{...manifest,simulationTwin:true}},
   curve:{response_definition:"% Inhibition (%) · "+(provenance==="simulated_tier2_qsar"?"QSAR-informed simulation":"Tier 4 parametric scenario"),
    observations:points,fit_parameters:fitParameters,diagnostics:{r2:fit.r2,rmse:fit.rmse,iterations:fit.iterations,
     converged:fit.converged,scenario_potency_uM:potency,simulation_seed:seed,simulation_provenance:provenance,
     simulated_observation_count:27,confidence_interval_method:"local Jacobian covariance approximation"},
    is_provisional:!fit.converged||fit.ec50<Math.min(...concentrations)||fit.ec50>Math.max(...concentrations)}
  };
  const {data:promoted,error}=await db.rpc("commit_screening_candidate_promotion_v2",{
   p_organisation_id:c.organisationId,p_run_id:run.id,p_result_id:result.id,p_payload:payload});
  if(error||!promoted?.candidate_id||!promoted?.assessment_id||!promoted?.source_experiment_id||
    !promoted?.simulation_experiment_id||!promoted?.curve_id)
   return {ok:false as const,message:"Atomic promotion failed for "+compound.preferred_name+": "+String(error?.message??"Incomplete promotion response.")};
  ids.push(String(promoted.candidate_id));sources.push(String(promoted.source_experiment_id));
  twins.push(String(promoted.simulation_experiment_id));curves.push(String(promoted.curve_id));
 }
 revalidatePath("/experiments");revalidatePath("/assay-results");revalidatePath("/assay-analysis");
 revalidatePath("/dose-response");revalidatePath("/scientific-candidates");revalidatePath("/candidate-dossier");
 revalidatePath("/research-reporting");revalidatePath("/evidence-relationships");
 return {ok:true as const,candidateIds:ids,sourceExperimentIds:sources,twinExperimentIds:twins,curveIds:curves,
  hitCount:results.length,wellCount:96,simulatedObservationCount:results.length*27};
}
