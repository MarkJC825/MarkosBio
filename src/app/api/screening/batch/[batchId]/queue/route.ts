import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
import {getChemistryServiceConfig} from "@/lib/scientific-service-config";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(_request: Request, {params}: {params: Promise<{batchId: string}>}) {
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
  if (batch.status !== "review_required") return NextResponse.json({error: "Batch must be validated and reviewed before queueing."}, {status: 409});

  const {data: items, error: itemsError} = await db.from("screening_batch_items").select("*")
    .eq("batch_id", batchId).eq("organisation_id", organisationId)
    .eq("validation_status", "valid").eq("execution_status", "pending").order("ordinal");
  if (itemsError) return NextResponse.json({error: "Could not load validated ligands."}, {status: 500});
  if (!items?.length) return NextResponse.json({error: "No validated ligands remain."}, {status: 422});

  const chemistry = getChemistryServiceConfig(process.env);
  if (!chemistry) return NextResponse.json({error: "Cheminformatics service is not configured. Check CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN."}, {status: 503});
  const chemistryUrl = chemistry.url;
  const chemistryToken = chemistry.token;
  const receptor = batch.receptor_snapshot?.receptor_pdbqt;
  const parameters = batch.parameters || {};
  if (typeof receptor !== "string" || !receptor.trim()) return NextResponse.json({error: "Prepared receptor PDBQT is missing."}, {status: 422});

  let queued = 0;
  const failures: string[] = [];
  for (const item of items) {
    try {
      const prepResponse = await fetch(chemistryUrl + "/v1/ligands/analyse", {
        method: "POST",
        headers: {"Content-Type": "application/json", "Authorization": "Bearer " + chemistryToken},
        body: JSON.stringify({smiles: item.canonical_smiles, generate_3d: true, include_2d: false, random_seed: parameters.seed || 2026}),
        cache: "no-store",
        signal: AbortSignal.timeout(45000)
      });
      const prep = await prepResponse.json();
      const ligandPdbqt = prep?.docking_preparation?.pdbqt;
      if (!prepResponse.ok || typeof ligandPdbqt !== "string" || !ligandPdbqt.trim()) {
        throw new Error("Ligand preparation failed in RDKit/Meeko.");
      }

      const {data: job, error: jobError} = await db.from("scientific_engine_jobs").insert({
        organisation_id: organisationId,
        programme_id: batch.programme_id,
        engine_key: "autodock_vina",
        status: "queued",
        input_snapshot: {
          receptor_pdbqt: receptor,
          ligand_pdbqt: ligandPdbqt,
          center: parameters.center,
          size: parameters.size,
          screening_batch_id: batchId,
          screening_batch_item_id: item.id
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
        submitted_at: new Date().toISOString()
      }).select("id").single();
      if (jobError || !job) throw new Error("Could not create the durable Vina job.");

      const {error: linkError} = await db.from("screening_batch_items")
        .update({scientific_engine_job_id: job.id, execution_status: "queued"})
        .eq("id", item.id).eq("organisation_id", organisationId);
      if (linkError) {
        await db.from("scientific_engine_jobs").update({status: "cancelled"}).eq("id", job.id).eq("organisation_id", organisationId);
        throw new Error("Could not link the Vina job to its batch item.");
      }
      queued++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ligand preparation failed.";
      failures.push(item.ligand_label + ": " + message);
      await db.from("screening_batch_items").update({
        execution_status: "failed", worker_error: message, completed_at: new Date().toISOString()
      }).eq("id", item.id).eq("organisation_id", organisationId);
    }
  }

  const failed = items.length - queued;
  await db.from("screening_batches").update({
    status: queued ? "running" : "failed",
    started_at: new Date().toISOString(),
    validated_ligands: items.length,
    failed_ligands: failed
  }).eq("id", batchId).eq("organisation_id", organisationId);

  return NextResponse.json({
    ok: queued > 0, queued_count: queued, failed_count: failed, eligible_count: items.length,
    failures: failures.slice(0, 20),
    message: queued + " ligand(s) submitted to the sequential AutoDock Vina worker queue."
  }, {status: queued ? 202 : 422});
}
