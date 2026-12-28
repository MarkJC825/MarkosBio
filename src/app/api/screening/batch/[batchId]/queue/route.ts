import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {createClient} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Approval is deliberately a short, durable enqueue operation. The worker
 * performs RDKit/Meeko preparation and creates the Vina job only after a
 * valid ligand PDBQT has been produced. A browser request never waits for
 * dozens of conformer calculations.
 */
export async function POST(request: Request, {params}: {params: Promise<{batchId: string}>}) {
  const {batchId} = await params;
  const db = (await createClient()) as any;
  const {data: {user}, error: authError} = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({error: "Authentication required."}, {status: 401});

  const {data: memberships, error: membershipError} = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({error: "Workspace membership required."}, {status: 403});
  if (memberships.length !== 1) return NextResponse.json({error: "Select one active workspace."}, {status: 409});
  const organisationId = memberships[0].organisation_id;
  if (!["owner","admin","principal_investigator","researcher"].includes(memberships[0].role)) {
    return NextResponse.json({error: "Your role cannot queue screening jobs."}, {status: 403});
  }

  const {data: batch, error: batchError} = await db.from("screening_batches").select("*")
    .eq("id", batchId).eq("organisation_id", organisationId).maybeSingle();
  if (batchError || !batch) return NextResponse.json({error: "Batch not found."}, {status: 404});
  if (!["review_required","failed"].includes(batch.status)) return NextResponse.json({error: "Batch must be validated and reviewed before queueing or retrying failed ligand preparation."}, {status: 409});

  let approval: { approve_execution?: unknown };
  try { approval = await request.json(); }
  catch { return NextResponse.json({error: "Explicit researcher approval is required before ligand preparation and Vina queue submission."}, {status: 400}); }
  if (approval?.approve_execution !== true) {
    return NextResponse.json({error: "Explicit researcher approval is required before ligand preparation and Vina queue submission."}, {status: 400});
  }

  let itemQuery = db.from("screening_batch_items").select("*")
    .eq("batch_id", batchId).eq("organisation_id", organisationId)
    .eq("validation_status", "valid");
  // Recovery is limited to failed/pending records that have no linked Vina
  // job. Completed or already-submitted compounds are never duplicated.
  if (batch.status === "failed") {
    itemQuery = itemQuery.in("execution_status", ["pending","failed"]).is("scientific_engine_job_id", null);
  } else {
    itemQuery = itemQuery.eq("execution_status", "pending");
  }
  const {data: items, error: itemsError} = await itemQuery.order("ordinal");
  if (itemsError) return NextResponse.json({error: "Could not load validated ligands."}, {status: 500});
  if (!items?.length) return NextResponse.json({error: "No validated ligands remain."}, {status: 422});

  const receptor = batch.receptor_snapshot?.receptor_pdbqt;
  const parameters = batch.parameters || {};
  if (typeof receptor !== "string" || !receptor.trim()) {
    return NextResponse.json({error: "Prepared receptor PDBQT is missing from this saved batch. Re-run target preparation and create a new review batch."}, {status: 422});
  }
  const receptorHash = batch.receptor_snapshot?.receptor_sha256;
  if (typeof receptorHash !== "string" || !/^[a-f0-9]{64}$/i.test(receptorHash)) {
    return NextResponse.json({error: "The saved receptor checksum is missing or invalid. Re-run target preparation and create a new review batch."}, {status: 422});
  }
  if (!Array.isArray(parameters.center) || parameters.center.length !== 3 ||
      !parameters.center.every(Number.isFinite) || !Array.isArray(parameters.size) ||
      parameters.size.length !== 3 || !parameters.size.every((n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 40)) {
    return NextResponse.json({error: "The saved binding-site centre or search-box dimensions are invalid. Re-run target preparation and review the pocket."}, {status: 422});
  }

  // Keep receptor coordinates in private object storage. Do not duplicate a
  // 100–300 KB PDBQT payload into every ligand job in a 62+ compound batch.
  const {data: targetArtifact, error: targetArtifactError} = await db.from("targets")
    .select("prepared_receptor_storage_path,prepared_receptor_sha256")
    .eq("id", batch.target_id).eq("organisation_id", organisationId).maybeSingle();
  const receptorStoragePath = String(targetArtifact?.prepared_receptor_storage_path || "");
  if (targetArtifactError || !targetArtifact || !receptorStoragePath ||
      !receptorStoragePath.startsWith(organisationId + "/") ||
      String(targetArtifact.prepared_receptor_sha256 || "") !== receptorHash) {
    return NextResponse.json({
      error: "The target's private receptor artifact is missing or no longer matches the reviewed batch. Re-run target preparation before queueing.",
      detail: targetArtifactError?.message || "Target receptor storage path/checksum does not match the batch snapshot."
    }, {status: 409});
  }

  const approvedAt = new Date().toISOString();
  const approvedParameters = {
    ...parameters,
    researcher_approval: {
      approved_by: user.id,
      approved_at: approvedAt,
      action: "prepare_ligands_and_queue_vina"
    }
  };
  // Claim the batch with a compare-and-set transition so two browser tabs
  // cannot enqueue duplicate preparation jobs for the same approval.
  const {data: claimedBatch, error: approvalError} = await db.from("screening_batches")
    .update({parameters: approvedParameters, status: "running", started_at: approvedAt})
    .eq("id", batchId).eq("organisation_id", organisationId).eq("status", batch.status)
    .select("id").maybeSingle();
  if (approvalError || !claimedBatch) {
    return NextResponse.json({error: "This batch was already approved or changed by another request. Refresh the page before retrying."}, {status: 409});
  }

  const submittedAt = new Date().toISOString();
  const retryAttempt = randomUUID();
  const jobs = items.map((item: any) => ({
    organisation_id: organisationId,
    programme_id: batch.programme_id,
    engine_key: "ligand_preparation",
    status: "queued",
    priority: 100,
    idempotency_key: "screening-batch:" + batchId + ":item:" + item.id + ":ligand-preparation:" + retryAttempt,
    input_snapshot: {
      smiles: item.canonical_smiles,
      generate_3d: true,
      include_2d: false,
      random_seed: parameters.seed || 2026,
      receptor_storage_path: receptorStoragePath,
      receptor_sha256: receptorHash,
      center: parameters.center,
      size: parameters.size,
      screening_batch_id: batchId,
      screening_batch_item_id: item.id,
      compound_id: item.compound_id || item.raw_record?.source_compound_id || item.raw_record?.compound_library?.compound_id || item.raw_record?.compound_id || null
    },
    parameters: {
      center: parameters.center,
      size: parameters.size,
      exhaustiveness: parameters.exhaustiveness || 8,
      num_modes: parameters.num_modes || 9,
      energy_range: parameters.energy_range || 3,
      seed: parameters.seed || 2026
    },
    created_by: user.id,
    submitted_at: submittedAt
  }));
  const {data: createdJobs, error: jobsError} = await db.from("scientific_engine_jobs").insert(jobs).select("id");
  if (jobsError || !createdJobs || createdJobs.length !== items.length) {
    await db.from("screening_batches").update({status: batch.status, started_at: null})
      .eq("id", batchId).eq("organisation_id", organisationId).eq("status", "running");
    return NextResponse.json({
      error: "Could not create the durable ligand-preparation jobs. No docking was started.",
      detail: jobsError?.message || "The database did not confirm every preparation job.",
      submitted_job_count: createdJobs?.length || 0,
      expected_job_count: items.length
    }, {status: 500});
  }

  const itemIds = items.map((item: any) => item.id);
  const {error: linkError} = await db.from("screening_batch_items")
    .update({execution_status: "queued", worker_error: null, completed_at: null})
    .eq("batch_id", batchId).eq("organisation_id", organisationId).in("id", itemIds);
  if (linkError) {
    await db.from("scientific_engine_jobs").update({status: "cancelled"})
      .eq("organisation_id", organisationId).in("id", createdJobs.map((job: any) => job.id));
    await db.from("screening_batches").update({status: batch.status, started_at: null})
      .eq("id", batchId).eq("organisation_id", organisationId).eq("status", "running");
    return NextResponse.json({error: "Preparation jobs were created but could not be linked to the batch items. They were cancelled; no Vina jobs were submitted."}, {status: 500});
  }

  return NextResponse.json({
    ok: true,
    preparation_jobs_queued: createdJobs.length,
    vina_jobs_queued: 0,
    eligible_count: items.length,
    message: createdJobs.length + " durable ligand-preparation job(s) queued. AutoDock Vina jobs will be created by the worker only after each ligand passes RDKit/Meeko preparation."
  }, {status: 202});
}
