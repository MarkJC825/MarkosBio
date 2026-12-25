import {NextResponse} from "next/server";
import {createHash} from "node:crypto";
import {createClient} from "@/lib/supabase/server";
import {getChemistryServiceConfig} from "@/lib/scientific-service-config";

export const runtime = "nodejs";
export const maxDuration = 60;
const PREPARATION_CONCURRENCY = 4;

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
  if (batch.status !== "review_required") return NextResponse.json({error: "Batch must be validated and reviewed before queueing."}, {status: 409});
  let approval: { approve_execution?: unknown };
  try { approval = await request.json(); }
  catch { return NextResponse.json({error: "Explicit researcher approval is required before ligand preparation and Vina queue submission."}, {status: 400}); }
  if (approval?.approve_execution !== true) {
    return NextResponse.json({error: "Explicit researcher approval is required before ligand preparation and Vina queue submission."}, {status: 400});
  }

  const {data: items, error: itemsError} = await db.from("screening_batch_items").select("*")
    .eq("batch_id", batchId).eq("organisation_id", organisationId)
    .eq("validation_status", "valid").eq("execution_status", "pending").order("ordinal");
  if (itemsError) return NextResponse.json({error: "Could not load validated ligands."}, {status: 500});
  if (!items?.length) return NextResponse.json({error: "No validated ligands remain."}, {status: 422});

  const chemistry = getChemistryServiceConfig(process.env);
  if (!chemistry) return NextResponse.json({error: "Cheminformatics service is not configured. Check CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN."}, {status: 503});
  const chemistryUrl = chemistry.url;
  const chemistryToken = chemistry.token;
  const approvedAt = new Date().toISOString();
  const approvedParameters = {
    ...parameters,
    researcher_approval: {
      approved_by: user.id,
      approved_at: approvedAt,
      action: "prepare_ligands_and_queue_vina"
    }
  };
  const {error: approvalError} = await db.from("screening_batches")
    .update({parameters: approvedParameters})
    .eq("id", batchId).eq("organisation_id", organisationId);
  if (approvalError) return NextResponse.json({error: "Could not persist researcher approval before queueing. No jobs were submitted."}, {status: 500});

  const receptor = batch.receptor_snapshot?.receptor_pdbqt;
  const parameters = batch.parameters || {};
  if (typeof receptor !== "string" || !receptor.trim()) return NextResponse.json({error: "Prepared receptor PDBQT is missing."}, {status: 422});

  let queued = 0;
  const failures: string[] = [];
  const processItem = async (item: any) => {
    try {
      const smiles = String(item.canonical_smiles || "");
      if (!smiles) throw new Error("Validated compound has no canonical isomeric SMILES.");
      const prepResponse = await fetch(chemistryUrl + "/v1/ligands/analyse", {
        method: "POST",
        headers: {"Content-Type": "application/json", "Authorization": "Bearer " + chemistryToken},
        body: JSON.stringify({smiles, generate_3d: true, include_2d: false, random_seed: parameters.seed || 2026}),
        cache: "no-store",
        signal: AbortSignal.timeout(45000)
      });
      const prep = await prepResponse.json();
      const ligandPdbqt = prep?.docking_preparation?.pdbqt;
      const atomLines = typeof ligandPdbqt === "string"
        ? ligandPdbqt.split(/\\r?\\n/).filter((line: string) => line.startsWith("ATOM  ") || line.startsWith("HETATM"))
        : [];
      if (!prepResponse.ok || typeof ligandPdbqt !== "string" || !ligandPdbqt.trim() || atomLines.length < 3 || !ligandPdbqt.includes("ROOT") || !ligandPdbqt.includes("TORSDOF")) {
        const detail = prep?.docking_preparation?.preparation_warning || prep?.three_dimensional_conformer?.warning || prep?.detail;
        throw new Error(String(detail || "RDKit/Meeko did not return a complete 3D ligand PDBQT."));
      }
      const ligandHash = createHash("sha256").update(ligandPdbqt, "utf8").digest("hex");
      const smilesHash = createHash("sha256").update(smiles, "utf8").digest("hex");
      const ligandPreparation = {
        engine: prep?.docking_preparation?.preparation_engine || "Meeko",
        rdkit_version: prep?.software?.version || null,
        force_field: prep?.three_dimensional_conformer?.force_field || null,
        random_seed: parameters.seed || 2026,
        conformer_generated: Boolean(prep?.three_dimensional_conformer?.generated),
        atom_count: atomLines.length,
        submitted_canonical_smiles: smiles,
        submitted_smiles_sha256: smilesHash,
        ligand_pdbqt_sha256: ligandHash,
        preparation_warning: prep?.docking_preparation?.preparation_warning || prep?.three_dimensional_conformer?.warning || null,
        prepared_at: new Date().toISOString()
      };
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
          screening_batch_item_id: item.id,
          compound_id: item.compound_id || item.raw_record?.source_compound_id || item.raw_record?.compound_library?.compound_id || item.raw_record?.compound_id || null,
          ligand_preparation: ligandPreparation
        },
        parameters: {
          center: parameters.center,
          size: parameters.size,
          exhaustiveness: parameters.exhaustiveness || 8,
          num_modes: parameters.num_modes || 9,
          energy_range: parameters.energy_range || 3,
          seed: parameters.seed || 2026,
          ligand_preparation: {
            engine: ligandPreparation.engine,
            rdkit_version: ligandPreparation.rdkit_version,
            force_field: ligandPreparation.force_field,
            random_seed: ligandPreparation.random_seed,
            ligand_pdbqt_sha256: ligandHash
          }
        },
        created_by: user.id,
        submitted_at: new Date().toISOString()
      }).select("id").single();
      if (jobError || !job) throw new Error("Could not create the durable Vina job.");
      const {error: linkError} = await db.from("screening_batch_items")
        .update({
          scientific_engine_job_id: job.id,
          execution_status: "queued",
          raw_record: {...(item.raw_record || {}), docking_preparation: ligandPreparation}
        })
        .eq("id", item.id).eq("organisation_id", organisationId);
      if (linkError) {
        await db.from("scientific_engine_jobs").update({status: "cancelled"}).eq("id", job.id).eq("organisation_id", organisationId);
        throw new Error("Could not link the Vina job to its batch item.");
      }
      return {queued: true, failure: null as string | null};
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ligand preparation failed.";
      await db.from("screening_batch_items").update({
        execution_status: "failed", worker_error: message, completed_at: new Date().toISOString()
      }).eq("id", item.id).eq("organisation_id", organisationId);
      return {queued: false, failure: item.ligand_label + ": " + message};
    }
  };
  // Prepare ligands concurrently in a small bounded pool. Vina jobs remain
  // durable and are executed by the worker queue; no docking is launched here.
  for (let offset = 0; offset < items.length; offset += PREPARATION_CONCURRENCY) {
    const group = items.slice(offset, offset + PREPARATION_CONCURRENCY);
    const outcomes = await Promise.all(group.map(processItem));
    queued += outcomes.filter(outcome => outcome.queued).length;
    failures.push(...outcomes.flatMap(outcome => outcome.failure ? [outcome.failure] : []));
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
