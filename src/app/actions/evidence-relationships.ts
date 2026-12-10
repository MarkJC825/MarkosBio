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
  relationship: "supports" | "contradicts" | "derived_from" | "measured_in" | "tests_target" | "screens_against" | "identified_in" | "same_as" | "supersedes" | "context_for" | "associated_with";
  confidence: "unassessed" | "low" | "moderate" | "high";
  rationale?: string;
  sourceReference?: string;
};

async function getContext() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Authentication required." as const };
  const { data: membershipRows, error } = await supabase.from("organisation_memberships")
    .select("organisation_id").eq("user_id", user.id);
  const memberships = (membershipRows ?? []) as unknown as { organisation_id: string }[];
  if (error || !memberships?.length) return { error: "No accessible research workspace." as const };
  if (memberships.length !== 1) return { error: "Select one active research workspace before managing evidence relationships." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

async function verifyEntity(ctx: {supabase: Awaited<ReturnType<typeof createClient>>; organisationId: string}, type: EntityType, id: string) {
  const table = entityTables[type];
  // Curves and in-silico twin experiments can be hidden by workspace-mode RLS.
  // Membership is authenticated in getContext first; privileged lookup remains
  // strictly scoped to the same organisation and verifies the parent experiment.
  if (type === "dose_curve" || type === "experiment") {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceRoleKey) return null;
    const admin = createAdminClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (type === "dose_curve") {
      const { data: curve, error } = await admin.from("dose_response_curves")
        .select("id,organisation_id,programme_id,experiment_id")
        .eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
      if (error || !curve) return null;
      if (curve.experiment_id) {
        const { data: experiment, error: experimentError } = await admin.from("experiments")
          .select("id,organisation_id,programme_id")
          .eq("id", curve.experiment_id).eq("organisation_id", ctx.organisationId).maybeSingle();
        if (experimentError || !experiment) return null;
        if (curve.programme_id && experiment.programme_id && curve.programme_id !== experiment.programme_id) return null;
      }
      return { id: curve.id, organisation_id: curve.organisation_id, programme_id: curve.programme_id ?? null };
    }
    const { data, error } = await admin.from("experiments")
      .select("id,organisation_id,programme_id")
      .eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
    if (error || !data) return null;
    return { ...data, programme_id: data.programme_id ?? null };
  }
  const selection = type === "programme" ? "id,organisation_id" : "id,organisation_id,programme_id";
  const query = ctx.supabase.from(table as never) as unknown as { select: (columns: string) => { eq: (column: string, value: string) => { eq: (column: string, value: string) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } } } };
  const { data, error } = await query.select(selection).eq("id", id).eq("organisation_id", ctx.organisationId).maybeSingle();
  if (error || !data) return null;
  const row = data as {id:string;organisation_id:string;programme_id?:string|null};
  return { ...row, programme_id: type === "programme" ? row.id : row.programme_id ?? null };
}

export async function listEvidenceRelationships() {
  const ctx = await getContext();
  if ("error" in ctx) return {ok:false as const,message:ctx.error};
  const {data,error}=await ctx.supabase.from("evidence_relationships").select("*")
    .eq("organisation_id",ctx.organisationId).order("created_at",{ascending:false});
  if(error)return {ok:false as const,message:"Could not load evidence relationships."};
  return {ok:true as const,records:data??[]};
}

export async function createEvidenceRelationship(input: RelationshipInput) {
  const ctx = await getContext();
  if ("error" in ctx) return {ok:false as const,message:ctx.error};
  if(!input.sourceId||!input.targetId||!Object.prototype.hasOwnProperty.call(entityTables,input.sourceType)||!Object.prototype.hasOwnProperty.call(entityTables,input.targetType))
    return {ok:false as const,message:"Select both records and their valid types."};
  const [source,target]=await Promise.all([
    verifyEntity(ctx,input.sourceType,input.sourceId),
    verifyEntity(ctx,input.targetType,input.targetId)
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
  if(error)return {ok:false as const,message:"Could not save this relationship. It may already exist or your role may not permit changes."};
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
