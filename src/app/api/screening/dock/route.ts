import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 30;
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const EXECUTION_ROLES = ["owner", "admin", "principal_investigator", "researcher"];

// The deployed schema is ahead of the generated Supabase TypeScript snapshot.
// Keep the runtime Supabase client, but explicitly type the two insert contracts
// introduced by the scientific-integrity migration until database types regenerate.
type PersistedScreeningJob = { id: string };
type ScreeningJobInsert = Record<string, unknown>;
type ScreeningResultInsert = Record<string, unknown>;
const screeningJobTable = (client: Awaited<ReturnType<typeof createClient>>) =>
  client.from("screening_jobs") as unknown as {
    insert(values: ScreeningJobInsert): {
      select(columns: string): {
        single(): Promise<{ data: PersistedScreeningJob | null; error: { message: string } | null }>;
      };
    };
  };
const screeningResultTable = (client: Awaited<ReturnType<typeof createClient>>) =>
  client.from("screening_results") as unknown as {
    insert(values: ScreeningResultInsert[]): Promise<{ error: { message: string } | null }>;
  };

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sign in before submitting a docking job." }, { status: 401 });
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("organisation_id,role")
    .eq("user_id", user.id);
  if (membershipError || !memberships?.length) {
    return NextResponse.json({ error: "An authorised research workspace is required." }, { status: 403 });
  }
  const membershipRows = memberships as unknown as Array<{ organisation_id: string; role: string }>;
  if (membershipRows.length !== 1) {
    return NextResponse.json({ error: "Select one active research workspace before docking." }, { status: 409 });
  }
  if (!EXECUTION_ROLES.includes(String(membershipRows[0].role))) {
    return NextResponse.json({ error: "Your workspace role cannot submit docking jobs." }, { status: 403 });
  }

  const upstream = process.env.DOCKING_SERVICE_URL;
  const token = process.env.DOCKING_SERVICE_TOKEN;
  if (!upstream || !token) {
    return NextResponse.json({ error: "Docking engine is not connected. Configure DOCKING_SERVICE_URL and DOCKING_SERVICE_TOKEN in the server environment." }, { status: 503 });
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "Request exceeds the 4 MB web-proxy limit. Use the durable worker for larger prepared structures." }, { status: 413 });
  }

  let body: unknown;
  try { body = JSON.parse(raw); }
  catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }

  let bodyRecord: Record<string, unknown>;
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Docking request must be an object." }, { status: 400 });
  bodyRecord = body as Record<string, unknown>;
  const programmeId = typeof bodyRecord.programme_id === "string" && bodyRecord.programme_id ? bodyRecord.programme_id : null;
  if (!programmeId) return NextResponse.json({ error: "Select an active research programme before executing a docking run so the result can be attributed to a scientific investigation." }, { status: 400 });
  const targetId = typeof bodyRecord.target_id === "string" ? bodyRecord.target_id : "";
  const compoundId = typeof bodyRecord.compound_id === "string" ? bodyRecord.compound_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(targetId) || !/^[0-9a-f-]{36}$/i.test(compoundId) || !/^[0-9a-f-]{36}$/i.test(programmeId)) {
    return NextResponse.json({ error: "A valid target, compound and programme record are required for an attributable docking run." }, { status: 400 });
  }
  const organisationId = membershipRows[0].organisation_id;
  const [programmeRecord, targetRecord, compoundRecord] = await Promise.all([
    supabase.from("programmes").select("id").eq("id", programmeId).eq("organisation_id", organisationId).maybeSingle(),
    supabase.from("targets").select("id").eq("id", targetId).eq("organisation_id", organisationId).maybeSingle(),
    supabase.from("compounds").select("id,preferred_name,inchikey,canonical_smiles").eq("id", compoundId).eq("organisation_id", organisationId).maybeSingle()
  ]);
  if (programmeRecord.error || targetRecord.error || compoundRecord.error) {
    return NextResponse.json({ error: "Could not verify programme, target and compound workspace ownership. No docking run was submitted." }, { status: 500 });
  }
  if (!programmeRecord.data || !targetRecord.data || !compoundRecord.data) {
    return NextResponse.json({ error: "The selected programme, target and compound must all belong to your active research workspace." }, { status: 403 });
  }
  // The generated Supabase Database type currently omits the compounds table,
  // so narrow its runtime row explicitly after the ownership check above.
  const compoundSnapshot = compoundRecord.data as unknown as {
    preferred_name: string;
    inchikey: string | null;
    canonical_smiles: string | null;
  };

  try {
    const response = await fetch(new URL("/v1/dock", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(25000)
    });
    const payload = await response.json();
    if (!response.ok) return NextResponse.json(payload, { status: response.status });
    const energies = Array.isArray(payload.energies) ? payload.energies : [];
    const firstEnergy = Array.isArray(energies[0]) ? Number(energies[0][0]) : Number((energies[0] as Record<string, unknown> | undefined)?.affinity ?? (energies[0] as Record<string, unknown> | undefined)?.binding_energy);
    const parameters = (payload.parameters && typeof payload.parameters === "object" ? payload.parameters : {}) as Record<string, unknown>;
    const input = (payload.inputs && typeof payload.inputs === "object" ? payload.inputs : {}) as Record<string, unknown>;
    const poses = typeof payload.poses_pdbqt === "string" ? payload.poses_pdbqt : "";
    const { data: job, error: persistError } = await screeningJobTable(supabase).insert({
      organisation_id: organisationId,
      programme_id: programmeId,
      target_id: targetId,
      compound_id: compoundId,
      name: "AutoDock Vina docking · " + new Date().toISOString(),
      method: "molecular_docking",
      software_name: "AutoDock Vina",
      software_version: String(payload.engine_version || "version-not-reported"),
      engine_name: String(payload.engine || "AutoDock Vina"),
      engine_version: String(payload.engine_version || "version-not-reported"),
      parameters: { ...parameters, scoring_function: payload.scoring_function || "vina" },
      docking_configuration: { structure_accession: bodyRecord.structure_accession ?? null, receptor_chain: bodyRecord.receptor_chain ?? null },
      ligand_selection_snapshot: { compound_id: compoundId, preferred_name: compoundSnapshot.preferred_name, inchikey: compoundSnapshot.inchikey, canonical_smiles: compoundSnapshot.canonical_smiles, ligand_sha256: String(input.ligand_sha256 || "") },
      status: "completed",
      started_at: new Date(Date.now() - Math.max(0, Number(payload.runtime_seconds) || 0) * 1000).toISOString(),
      completed_at: new Date().toISOString(),
      receptor_sha256: String(input.receptor_sha256 || ""),
      ligand_sha256: String(input.ligand_sha256 || ""),
      grid_center: parameters.center_angstrom ?? null,
      grid_size: parameters.box_size_angstrom ?? null,
      exhaustiveness: parameters.exhaustiveness ?? null,
      random_seed: parameters.seed ?? null,
      top_affinity_kcal: Number.isFinite(firstEnergy) ? firstEnergy : null,
      ranked_modes: energies,
      docked_poses_pdbqt: poses,
      execution_source: "executed_in_markos_bio",
      runtime_seconds: Number(payload.runtime_seconds) || null,
      structure_accession: typeof bodyRecord.structure_accession === "string" ? bodyRecord.structure_accession : null,
      receptor_chain: typeof bodyRecord.receptor_chain === "string" ? bodyRecord.receptor_chain : null,
      structure_suitability: bodyRecord.structure_suitability && typeof bodyRecord.structure_suitability === "object" ? bodyRecord.structure_suitability : {},
      created_by: user.id
    }).select("id").single();
    if (persistError || !job) {
      return NextResponse.json({ error: "Vina completed, but the result could not be persisted. Do not treat this run as registered evidence; preserve the returned output and contact a workspace administrator.", persistence_error: persistError?.message ?? "No job row returned.", execution: payload }, { status: 500 });
    }
    const artifactPrefix = `${organisationId}/docking/${job.id}`;
    const artifactInputs = [
      { key: "receptor_pdbqt", path: `${artifactPrefix}/receptor.pdbqt`, body: String(bodyRecord.receptor_pdbqt || ""), contentType: "chemical/x-pdbqt" },
      { key: "ligand_pdbqt", path: `${artifactPrefix}/ligand.pdbqt`, body: String(bodyRecord.ligand_pdbqt || ""), contentType: "chemical/x-pdbqt" },
      { key: "docked_poses_pdbqt", path: `${artifactPrefix}/docked-poses.pdbqt`, body: poses, contentType: "chemical/x-pdbqt" }
    ];
    const artifactUploads = await Promise.all(artifactInputs.map(async artifact => {
      const { error } = await supabase.storage.from("scientific-artifacts").upload(
        artifact.path, new Blob([artifact.body], { type: artifact.contentType }),
        { contentType: artifact.contentType, upsert: true }
      );
      return {
        key: artifact.key, path: artifact.path,
        bytes: new TextEncoder().encode(artifact.body).byteLength,
        sha256: createHash("sha256").update(artifact.body).digest("hex"),
        content_type: artifact.contentType, saved: !error, error: error?.message ?? null
      };
    }));
    const artifactManifest = {
      schema_version: 1, storage_bucket: "scientific-artifacts",
      saved_at: new Date().toISOString(),
      artifacts: Object.fromEntries(artifactUploads.map(item => [item.key, item])),
      complete: artifactUploads.every(item => item.saved)
    };
    const { error: manifestError } = await (supabase as any)
      .from("screening_jobs").update({ artifact_manifest: artifactManifest })
      .eq("id", job.id).eq("organisation_id", organisationId);
    const { data: indexedRows, error: resultError } = await (supabase as any)
      .rpc("rebuild_screening_result_rows", { p_screening_job_id: job.id });
    if (resultError) {
      return NextResponse.json({
        error: "Docking run was persisted, but ranked screening result rows could not be indexed. The completed run is retained and can be recovered without rerunning Vina.",
        job_id: job.id,
        result_error: resultError.message,
        execution: payload
      }, { status: 500 });
    }
    const indexedCount = Number(indexedRows) || 0;
    if (!artifactManifest.complete || manifestError) {
      return NextResponse.json({
        error: "Docking completed and ranked results were saved, but one or more reproducibility files could not be archived. The run remains in Docking History; retry artifact archiving before treating it as fully reproducible.",
        job_id: job.id,
        artifacts: artifactManifest,
        manifest_error: manifestError?.message ?? null,
        screening_results: indexedCount
      }, { status: 500 });
    }
    return NextResponse.json({ ...payload, persistence: { screening_job_id: job.id, screening_results: indexedCount, execution_source: "executed_in_markos_bio", artifacts: artifactManifest } }, { status: 200 });
  } catch {
    return NextResponse.json({
      error: "Docking request timed out or the engine could not be reached. Check job status before retrying; do not blindly resubmit."
    }, { status: 504 });
  }
}
