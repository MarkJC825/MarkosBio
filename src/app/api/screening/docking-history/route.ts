import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Membership = { organisation_id: string; role: string };
type Job = {
  id: string;
  organisation_id: string;
  archived_at: string | null;
  artifact_manifest: { artifacts?: Record<string, { saved?: boolean; path?: string }> } | null;
};

const jsonError = (error: string, status: number, detail?: string) =>
  NextResponse.json({ error, ...(detail ? { detail } : {}) }, { status });

async function getUserAndMemberships() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { supabase, user: null, memberships: [] as Membership[] };
  const { data, error } = await supabase
    .from("organisation_memberships")
    .select("organisation_id,role")
    .eq("user_id", user.id);
  if (error) return { supabase, user, memberships: [] as Membership[], membershipError: error.message };
  return { supabase, user, memberships: (data ?? []) as Membership[] };
}

export async function GET(request: Request) {
  try {
    const { supabase, user, memberships, membershipError } = await getUserAndMemberships();
    if (!user) return jsonError("Sign in to view saved docking runs.", 401);
    if (membershipError) return jsonError("Could not verify research workspace membership.", 500, membershipError);
    if (!memberships.length) return jsonError("No authorised research workspace was found.", 403);

    const organisationIds = memberships.map(row => row.organisation_id);
    const archived = new URL(request.url).searchParams.get("archived") === "true";
    let query = (supabase as any)
      .from("screening_jobs")
      .select("id,organisation_id,programme_id,target_id,compound_id,name,status,method,engine_name,engine_version,top_affinity_kcal,ranked_modes,parameters,docking_configuration,ligand_selection_snapshot,structure_accession,receptor_chain,structure_suitability,runtime_seconds,created_at,completed_at,artifact_manifest,archived_at")
      .in("organisation_id", organisationIds)
      .eq("method", "molecular_docking")
      .order("created_at", { ascending: false })
      .limit(100);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    const { data, error } = await query;
    if (error) return jsonError("Could not load saved docking history.", 500, error.message);

    const records = await Promise.all((data ?? []).map(async (job: Record<string, any>) => {
      const artifacts = job.artifact_manifest?.artifacts ?? {};
      const signed: Record<string, string> = {};
      for (const [key, artifact] of Object.entries(artifacts) as Array<[string, any]>) {
        if (!artifact?.saved || !artifact.path) continue;
        const { data: link } = await supabase.storage.from("scientific-artifacts").createSignedUrl(artifact.path, 300);
        if (link?.signedUrl) signed[key] = link.signedUrl;
      }
      return { ...job, signed_artifacts: signed };
    }));
    return NextResponse.json({ records });
  } catch (error) {
    return jsonError("Unexpected error while loading docking history.", 500, error instanceof Error ? error.message : String(error));
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, user, memberships, membershipError } = await getUserAndMemberships();
    if (!user) return jsonError("Sign in to manage docking history.", 401);
    if (membershipError) return jsonError("Could not verify research workspace membership.", 500, membershipError);

    let body: { job_id?: string; organisation_id?: string; action?: string };
    try {
      body = await request.json();
    } catch {
      return jsonError("Request body must be valid JSON.", 400);
    }
    const jobId = typeof body.job_id === "string" ? body.job_id : "";
    const organisationId = typeof body.organisation_id === "string" ? body.organisation_id : "";
    const action = body.action;
    if (!jobId || !organisationId || !["archive", "restore", "delete"].includes(String(action))) {
      return jsonError("Provide a docking run, workspace and valid action.", 400);
    }

    const membership = memberships.find(row => row.organisation_id === organisationId);
    if (!membership) return jsonError("You are not a member of this research workspace.", 403);
    if (!["owner", "admin", "principal_investigator"].includes(String(membership.role).toLowerCase())) {
      return jsonError("Only workspace owners, admins or principal investigators can manage docking history.", 403);
    }

    const { data: job, error: jobError } = await (supabase as any)
      .from("screening_jobs")
      .select("id,organisation_id,archived_at,artifact_manifest,method")
      .eq("id", jobId)
      .eq("organisation_id", organisationId)
      .eq("method", "molecular_docking")
      .maybeSingle();
    if (jobError) return jsonError("Could not retrieve the docking run.", 500, jobError.message);
    if (!job) return jsonError("The docking run was not found in this workspace.", 404);

    if (action === "archive" || action === "restore") {
      const archivedAt = action === "archive" ? new Date().toISOString() : null;
      const { data: updated, error: updateError } = await (supabase as any)
        .from("screening_jobs")
        .update({ archived_at: archivedAt, archived_by: archivedAt ? user.id : null })
        .eq("id", jobId)
        .eq("organisation_id", organisationId)
        .select("id")
        .maybeSingle();
      if (updateError) return jsonError("Could not update the docking run.", 500, updateError.message);
      if (!updated) return jsonError("The docking run was not updated. Check workspace permissions.", 403);
      const { error: auditError } = await (supabase as any).from("docking_history_audit").insert({
        organisation_id: organisationId,
        screening_job_id: jobId,
        action: action === "archive" ? "archived" : "restored",
        actor_id: user.id,
        metadata: {}
      });
      if (auditError) return jsonError("The docking run was updated, but its audit entry could not be recorded.", 500, auditError.message);
      return NextResponse.json({ success: true, action, job_id: jobId });
    }

    // Do not delete evidence that is still referenced by a research record or batch.
    const [recordLinks, batchLinks] = await Promise.all([
      (supabase as any).from("research_project_record_links").select("id").eq("screening_job_id", jobId).limit(1),
      (supabase as any).from("screening_batch_items").select("id").eq("screening_job_id", jobId).limit(1)
    ]);
    if (recordLinks.error) return jsonError("Could not verify research-record dependencies.", 500, recordLinks.error.message);
    if (batchLinks.error) return jsonError("Could not verify batch dependencies.", 500, batchLinks.error.message);
    if ((recordLinks.data?.length ?? 0) || (batchLinks.data?.length ?? 0)) {
      return jsonError("This docking run is linked to research records or a screening batch. Remove those links first, or archive the run instead.", 409);
    }

    const artifacts = (job as Job).artifact_manifest?.artifacts ?? {};
    const paths = Object.values(artifacts)
      .filter(artifact => artifact?.saved && artifact.path)
      .map(artifact => artifact.path as string);

    const { error: resultsError } = await (supabase as any)
      .from("screening_results").delete().eq("screening_job_id", jobId);
    if (resultsError) return jsonError("Could not delete ranked docking results; the run and its files were retained.", 500, resultsError.message);

    const { data: deleted, error: deleteError } = await (supabase as any)
      .from("screening_jobs").delete().eq("id", jobId).eq("organisation_id", organisationId).select("id");
    if (deleteError || !deleted?.length) {
      return jsonError("Could not delete the docking run. Its result rows may need recovery; archived files were retained.", 500, deleteError?.message);
    }

    // Database records are removed first. If object cleanup fails, retain paths in the audit
    // metadata so an administrator can identify and clean up the remaining private objects.
    let cleanupError: string | null = null;
    if (paths.length) {
      const { error } = await supabase.storage.from("scientific-artifacts").remove(paths);
      cleanupError = error?.message ?? null;
    }
    const { error: auditError } = await (supabase as any).from("docking_history_audit").insert({
      organisation_id: organisationId,
      screening_job_id: jobId,
      action: "deleted",
      actor_id: user.id,
      metadata: { artifact_paths: paths, storage_cleanup_error: cleanupError }
    });
    if (auditError) {
      return NextResponse.json({
        success: true,
        action: "delete",
        job_id: jobId,
        warning: "The run was deleted, but the audit entry could not be recorded.",
        audit_error: auditError.message,
        storage_cleanup_error: cleanupError
      }, { status: 200 });
    }
    return NextResponse.json({
      success: true,
      action: "delete",
      job_id: jobId,
      storage_cleanup_error: cleanupError
    });
  } catch (error) {
    return jsonError("Unexpected error while managing docking history.", 500, error instanceof Error ? error.message : String(error));
  }
}
