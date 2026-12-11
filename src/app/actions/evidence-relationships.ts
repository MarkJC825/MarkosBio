"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";

const entityTables = {
  programme: "programmes",
  target: "targets",
  compound: "compounds",
  evidence: "evidence_sources",
  experiment: "experiments",
  assay_observation: "assay_results",
  screen_job: "screening_jobs",
  candidate_assessment: "candidate_assessments",
  vaccine_candidate: "vaccine_research_records",
  immunoinformatics_analysis: "immunoinformatics_analyses",
  diagnostic_research: "diagnostic_research_records",
  disease_investigation: "disease_investigations",
  biological_record: "biological_records",
  dose_curve: "dose_response_curves",
  biological_target: "targets",
  screening_workflow: "screening_jobs",
  dose_response_curve: "dose_response_curves",
  literature_source: "literature_sources",
  scientific_candidate: "scientific_candidates",
} as const;

type EntityType = keyof typeof entityTables;
type RelationshipInput = {
  programmeId?: string;
  sourceType: EntityType;
  sourceId: string;
  sourceVersionId?: string;
  targetType: EntityType;
  targetId: string;
  targetVersionId?: string;
  relationship: "supports" | "contradicts" | "contextualizes" | "derived_from" | "validates";
  confidence: "unassessed" | "low" | "moderate" | "high";
  rationale?: string;
  sourceReference?: string;
};

async function getContext() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Authentication required." as const };
  const { data: membershipRows, error } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  const memberships = (membershipRows ?? []) as unknown as { organisation_id: string; role: string }[];
  if (error || !memberships?.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select one active research workspace before managing evidence relationships." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id, role: memberships[0].role };
}

async function verifyEntity(ctx: {supabase: Awaited<ReturnType<typeof createClient>>; organisationId: string}, type: EntityType, id: string, expectedProgrammeId?: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  const admin = createAdminClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const table = entityTables[type];
  const { data, error } = await admin.from(table).select("*")
    .eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (type === "literature_source" && !error && data) {
    const links = await admin.from("literature_source_links").select("entity_type,entity_id")
      .eq("organisation_id",ctx.organisationId).eq("literature_source_id",id);
    if (links.error) return null;
    for (const entityType of ["target","compound","experiment"]) {
      const ids = (links.data??[]).filter((link:Record<string,any>)=>link.entity_type===entityType).map((link:Record<string,any>)=>link.entity_id);
      if (!ids.length) continue;
      const entityTable = entityType==="target"?"targets":entityType==="compound"?"compounds":"experiments";
      const associated = await admin.from(entityTable).select("programme_id")
        .eq("organisation_id",ctx.organisationId).eq("programme_id",expectedProgrammeId ?? "").in("id",ids).limit(1);
      if (associated.data?.length) return {...data,programme_id:associated.data[0].programme_id};
    }
    return null;
  }
  if (error || !data) {
    // Historical literature entries may be stored in the evidence-source registry.
    if (type === "literature_source" && table !== "evidence_sources") {
      const fallback = await admin.from("evidence_sources").select("*")
        .eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
      if (fallback.error || !fallback.data) return null;
      const row = fallback.data as {id:string;organisation_id:string;programme_id?:string|null};
      return {id:row.id,organisation_id:row.organisation_id,programme_id:row.programme_id??null};
    }
    return null;
  }
  const row = data as {id:string;organisation_id:string;programme_id?:string|null};
  return {...row,programme_id:type==="programme"?row.id:row.programme_id??null};
}

export async function listEvidenceRelationships() {
  const ctx = await getContext();
  if ("error" in ctx) return {ok:false as const,message:ctx.error};
  const {data,error}=await ctx.supabase.from("evidence_relationships").select("*")
    .eq("organisation_id",ctx.organisationId).order("created_at",{ascending:false});
  if(error)return {ok:false as const,message:error.message || "Could not load evidence relationships."};
  return {ok:true as const,records:data??[]};
}

export async function createEvidenceRelationship(input: RelationshipInput) {
  const ctx = await getContext();
  if ("error" in ctx) return {ok:false as const,message:ctx.error};
  if(!input.sourceId||!input.targetId||!Object.prototype.hasOwnProperty.call(entityTables,input.sourceType)||!Object.prototype.hasOwnProperty.call(entityTables,input.targetType))
    return {ok:false as const,message:"Select both records and their valid types."};
  const [source,target]=await Promise.all([
    verifyEntity(ctx,input.sourceType,input.sourceId,input.programmeId),
    verifyEntity(ctx,input.targetType,input.targetId,input.programmeId)
  ]);
  if(!source||!target)return {ok:false as const,message:"Both linked records must exist in this research organisation."};
  if(input.sourceType===input.targetType&&input.sourceId===input.targetId)
    return {ok:false as const,message:"A record cannot be linked to itself."};
  const programmeId=input.programmeId||source.programme_id||target.programme_id||null;
  if(source.programme_id&&target.programme_id&&source.programme_id!==target.programme_id)
    return {ok:false as const,message:"Cross-programme links are not permitted. Link records within the same programme."};
  if(programmeId && source.programme_id && programmeId!==source.programme_id)
    return {ok:false as const,message:"The selected programme does not match the source record."};
  if(programmeId && target.programme_id && programmeId!==target.programme_id)
    return {ok:false as const,message:"The selected programme does not match the target record."};
  for(const versionId of [input.sourceVersionId,input.targetVersionId].filter(Boolean) as string[]) {
    const versionsTable = ctx.supabase.from("record_versions") as unknown as { select: (columns: string) => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } } } };
    const {data:versionData}=await versionsTable.select("id,organisation_id,entity_type,entity_id")
      .eq("id",versionId).eq("organisation_id",ctx.organisationId).maybeSingle();
    const version = versionData as {entity_type:string;entity_id:string} | null;
    const expected = versionId===input.sourceVersionId ? {type:entityTables[input.sourceType],id:input.sourceId} : {type:entityTables[input.targetType],id:input.targetId};
    if(!version || version.entity_type!==expected.type || version.entity_id!==expected.id)return {ok:false as const,message:"A selected version must belong to the exact record it is pinned to."};
  }
  const relationshipTable = ctx.supabase.from("evidence_relationships") as unknown as { insert: (values: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{data: unknown;error: unknown}> } } };
  const {data,error}=await relationshipTable.insert({
    organisation_id:ctx.organisationId,programme_id:programmeId,
    source_type:input.sourceType,source_id:input.sourceId,source_version_id:input.sourceVersionId||null,
    target_type:input.targetType,target_id:input.targetId,target_version_id:input.targetVersionId||null,
    relationship:input.relationship,confidence:input.confidence,rationale:input.rationale?.trim()||"",
    source_reference:input.sourceReference?.trim()||null,created_by:ctx.user.id
  }).select("*").single();
  if(error){const databaseError=error as {message?:string};return {ok:false as const,message:databaseError.message || "Could not save this relationship. It may already exist or your role may not permit changes."};}
  revalidatePath("/evidence-relationships");
  revalidatePath("/candidate-dossier");
  return {ok:true as const,record:data};
}

export async function deleteEvidenceRelationship(id:string) {
  const ctx=await getContext();
  if("error" in ctx)return {ok:false as const,message:ctx.error};
  const {data,error}=await ctx.supabase.from("evidence_relationships").delete()
    .eq("id",id).eq("organisation_id",ctx.organisationId).select("id").maybeSingle();
  if(error||!data)return {ok:false as const,message:"Relationship not found or deletion is not permitted."};
  revalidatePath("/evidence-relationships");
  return {ok:true as const};
}

export async function listRecordVersions(entityType:EntityType,entityId:string) {
  const ctx=await getContext();
  if("error" in ctx)return {ok:false as const,message:ctx.error};
  if(!Object.prototype.hasOwnProperty.call(entityTables,entityType)||!entityId)return {ok:false as const,message:"Choose a valid record."};
  const {data,error}=await ctx.supabase.from("record_versions").select("*")
    .eq("organisation_id",ctx.organisationId).eq("entity_type",entityTables[entityType])
    .eq("entity_id",entityId).order("version_number",{ascending:false});
  if(error)return {ok:false as const,message:"Could not load record history."};
  return {ok:true as const,records:data??[]};
}

export async function listRecentRecordVersions() {
  const ctx=await getContext();
  if("error" in ctx)return {ok:false as const,message:ctx.error};
  const {data,error}=await ctx.supabase.from("record_versions").select("*")
    .eq("organisation_id",ctx.organisationId).order("changed_at",{ascending:false}).limit(200);
  if(error)return {ok:false as const,message:"Could not load record version history."};
  return {ok:true as const,records:data??[]};
}


type CanonicalRelationship = "supports" | "contradicts" | "contextualizes" | "derived_from" | "validates";
type CanonicalEntity = "biological_target" | "compound" | "screening_workflow" | "experiment" | "dose_response_curve" | "literature_source" | "scientific_candidate";
export type BatchRelationshipInput = {programmeId:string;sourceType:CanonicalEntity;sourceId:string;targetType:CanonicalEntity;targetId:string;relationship:CanonicalRelationship;confidence:"low"|"moderate"|"high";rationale:string;sourceReference?:string};

export async function createEvidenceRelationshipsBatch(inputs: BatchRelationshipInput[]) {
  const ctx=await getContext();
  if("error" in ctx)return {ok:false as const,message:ctx.error};
  if(!Array.isArray(inputs)||inputs.length===0||inputs.length>200)return {ok:false as const,message:"Select between 1 and 200 evidence links."};
  if(!["owner","admin","principal_investigator","researcher"].includes(ctx.role))return {ok:false as const,message:"Your workspace role does not permit creating evidence relationships."};
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)return {ok:false as const,message:"Evidence service is not configured."};
  const admin=createAdminClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const values:Record<string,unknown>[]=[];
  for(const input of inputs){
    if(!input.sourceId||!input.targetId||!Object.prototype.hasOwnProperty.call(entityTables,input.sourceType)||!Object.prototype.hasOwnProperty.call(entityTables,input.targetType))
      return {ok:false as const,message:"A selected suggestion contains an invalid entity."};
    const [source,target]=await Promise.all([verifyEntity(ctx, input.sourceType, input.sourceId,input.programmeId),verifyEntity(ctx,input.targetType,input.targetId,input.programmeId)]);
    if(!source||!target)return {ok:false as const,message:"A selected evidence record is no longer available in this organisation."};
    if(source.programme_id!==input.programmeId||target.programme_id!==input.programmeId)
      return {ok:false as const,message:"Every auto-synthesised relationship must resolve to records in the same active programme."};
    if(input.sourceId===input.targetId&&input.sourceType===input.targetType)return {ok:false as const,message:"A record cannot be linked to itself."};
    values.push({organisation_id:ctx.organisationId,programme_id:input.programmeId,source_type:input.sourceType,source_id:input.sourceId,target_type:input.targetType,target_id:input.targetId,relationship:input.relationship,confidence:input.confidence,rationale:input.rationale,source_reference:input.sourceReference??null,created_by:ctx.user.id});
  }
  const {data,error}=await admin.from("evidence_relationships").upsert(values,{onConflict:"organisation_id,source_type,source_id,target_type,target_id,relationship",ignoreDuplicates:true}).select("*");
  if(error)return {ok:false as const,message:error.message||"Could not persist the selected evidence relationships."};
  revalidatePath("/evidence-relationships");revalidatePath("/candidate-dossier");
  return {ok:true as const,records:data??[],inserted:(data??[]).length,requested:values.length};
}

export async function getEvidenceSynthesis(programmeId:string) {
  const ctx=await getContext();
  if("error" in ctx)return {ok:false as const,message:ctx.error};
  if(!programmeId)return {ok:false as const,message:"Select an active programme first."};
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)return {ok:false as const,message:"Evidence service is not configured."};
  const admin=createAdminClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const scoped=(table:string)=>admin.from(table).select("*").eq("organisation_id",ctx.organisationId).eq("programme_id",programmeId);
  const [programme,targets,compounds,experiments,curves,docking,candidates,evidenceSources,tracks,observations,allLiteratureLinks]=await Promise.all([
    admin.from("programmes").select("*").eq("id",programmeId).eq("organisation_id",ctx.organisationId).maybeSingle(),
    scoped("targets"),scoped("compounds"),scoped("experiments"),scoped("dose_response_curves"),
    scoped("screening_jobs"),scoped("scientific_candidates"),scoped("evidence_sources"),
    scoped("programme_research_tracks"),scoped("assay_results"),
    admin.from("literature_source_links").select("*").eq("organisation_id",ctx.organisationId)
  ]);
  const errors=[programme,targets,compounds,experiments,curves,docking,candidates,evidenceSources,tracks,observations,allLiteratureLinks].filter(x=>x.error);
  if(errors.length)return {ok:false as const,message:(errors[0].error as {message?:string}).message??"Could not load programme evidence."};
  const targetRows=targets.data??[],compoundRows=compounds.data??[],experimentRows=experiments.data??[],curveRows=curves.data??[],dockingRows=docking.data??[],candidateRows=candidates.data??[];
  const targetIds=new Set(targetRows.map(x=>x.id)),compoundIds=new Set(compoundRows.map(x=>x.id)),experimentIds=new Set(experimentRows.map(x=>x.id));
  const scopedLinks=(allLiteratureLinks.data??[]).filter((link:Record<string,any>)=>
    (link.entity_type==="target"&&targetIds.has(link.entity_id))||
    (link.entity_type==="compound"&&compoundIds.has(link.entity_id))||
    (link.entity_type==="experiment"&&experimentIds.has(link.entity_id)));
  const literatureIds=[...new Set(scopedLinks.map((link:Record<string,any>)=>link.literature_source_id))];
  const literatureQuery=literatureIds.length?await admin.from("literature_sources").select("*").eq("organisation_id",ctx.organisationId).in("id",literatureIds):{data:[],error:null};
  if(literatureQuery.error)return {ok:false as const,message:literatureQuery.error.message};
  const literatureRows=[...(evidenceSources.data??[]),...(literatureQuery.data??[])];
  const existing=await admin.from("evidence_relationships").select("source_type,source_id,target_type,target_id,relationship")
    .eq("organisation_id",ctx.organisationId).eq("programme_id",programmeId);
  if(existing.error)return {ok:false as const,message:existing.error.message};
  return {ok:true as const,programme:programme.data,targets:targetRows,compounds:compoundRows,experiments:experimentRows,curves:curveRows,docking:dockingRows.filter((row:Record<string,any>)=>row.status==="completed"&&!row.archived_at),candidates:candidateRows,literature:literatureRows,literatureLinks:scopedLinks,tracks:tracks.data??[],observations:observations.data??[],relationships:existing.data??[]};
}
