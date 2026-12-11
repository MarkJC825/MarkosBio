import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { POST as estimateAnalogue } from "@/app/api/chemistry/qsar-estimate/route";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const db = (await createClient()) as any;
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: memberError } = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (memberError || !memberships?.length) return NextResponse.json({ error: "Research workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });
  const membership = memberships[0];
  if (!["owner","admin","principal_investigator","researcher"].includes(membership.role))
    return NextResponse.json({ error: "Insufficient workspace role." }, { status: 403 });

  let body: { runId?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }
  if (!body.runId) return NextResponse.json({ error: "A batch screening run ID is required." }, { status: 400 });
  const { data: run, error: runError } = await db.from("batch_screening_runs")
    .select("id,organisation_id,programme_id,target_id,pathogen_name,manifest")
    .eq("id", body.runId).eq("organisation_id", membership.organisation_id).maybeSingle();
  if (runError || !run) return NextResponse.json({ error: "Screening run not found in this workspace." }, { status: 404 });
  const { data: target } = await db.from("targets").select("preferred_name,uniprot_accession,organism")
    .eq("id", run.target_id).eq("organisation_id", membership.organisation_id).maybeSingle();
  const { data: results, error: resultsError } = await db.from("batch_screening_results")
    .select("id,compound_id,compounds(preferred_name,canonical_smiles)")
    .eq("batch_run_id", run.id).eq("organisation_id", membership.organisation_id).order("ordinal").limit(100);
  if (resultsError) return NextResponse.json({ error: "Could not load batch compounds: " + resultsError.message }, { status: 500 });
  if (!results?.length) return NextResponse.json({ error: "Queue the screening run first so its compounds have registered structures and result records." }, { status: 422 });
  if (results.length > 10) return NextResponse.json({ error: "This first QSAR batch implementation is limited to 10 compounds per run to protect execution time. Split larger libraries into smaller screening batches." }, { status: 422 });
  const accession = String(target?.uniprot_accession ?? "").trim();
  let targetChemblId = "";
  if (accession) {
    try {
      const targetResponse = await fetch("https://www.ebi.ac.uk/chembl/api/data/target.json?target_components__accession=" + encodeURIComponent(accession) + "&limit=20", { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (targetResponse.ok) {
        const targetPayload = await targetResponse.json() as { targets?: Array<{ target_chembl_id?: string; target_type?: string; organism?: string }> };
        const exact = (targetPayload.targets ?? []).find(x => x.target_chembl_id && (!target?.organism || String(x.organism ?? "").toLowerCase() === String(target.organism).toLowerCase()));
        targetChemblId = String(exact?.target_chembl_id ?? "");
      }
    } catch { /* Missing target mapping means no target-specific prediction is permitted. */ }
  }
  if (!targetChemblId) return NextResponse.json({ error: "No exact ChEMBL target mapping was found for this target UniProt accession and organism. No target-specific QSAR estimates were generated." }, { status: 422 });

  const { data: predictionRun, error: createError } = await db.from("qsar_prediction_runs").insert({
    organisation_id: membership.organisation_id, programme_id: run.programme_id, batch_run_id: run.id,
    status: "running", method_version: "similarity-weighted-analogue-pIC50-1.0",
    model_description: "Exploratory ChEMBL nearest-analogue similarity-weighted pIC50 estimate; not a trained or externally validated QSAR model.",
    input_count: results.length, created_by: user.id,
    source_snapshot: { source: "ChEMBL", target_context: target ?? null, target_chembl_id: targetChemblId, batch_pathogen: run.pathogen_name },
    limitations: [
      "Estimates are based on ChEMBL analogues with IC50/EC50 records and are not measured values for the query compound.",
      "This endpoint does not establish activity against the selected pathogen or target.",
      "The reported dispersion interval is not a calibrated predictive confidence interval.",
      "Only compounds with adequate analogue evidence receive estimates; no value is imputed for skipped compounds."
    ]
  }).select("id").single();
  if (createError || !predictionRun) return NextResponse.json({ error: "Could not create QSAR provenance record: " + createError?.message }, { status: 500 });

  let predicted = 0, skipped = 0;
  const details: Array<{ compoundId: string; name: string; status: string; error?: string; pIC50?: number }> = [];
  for (const row of results) {
    const compound = Array.isArray(row.compounds) ? row.compounds[0] : row.compounds;
    const smiles = String(compound?.canonical_smiles ?? "");
    const name = String(compound?.preferred_name ?? row.compound_id);
    if (!smiles) { skipped++; details.push({ compoundId: row.compound_id, name, status: "skipped", error: "No canonical SMILES." }); continue; }
    try {
      const estimateRequest = new Request(new URL("/api/chemistry/qsar-estimate", request.url), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ smiles, target: targetChemblId, topK: 10 })
      });
      const response = await estimateAnalogue(estimateRequest);
      const estimate = await response.json() as Record<string, any>;
      if (!response.ok || !Number.isFinite(Number(estimate.pIC50))) {
        skipped++; details.push({ compoundId: row.compound_id, name, status: "insufficient_analogue_evidence", error: String(estimate.error ?? "No defensible estimate returned.") }); continue;
      }
      const evidence = {
        method: estimate.method, source: "ChEMBL", targetContext: target ?? null,
        targetMatched: true, targetChemblId, analogueCount: estimate.analogueCount,
        minimumTanimoto: estimate.minimumTanimoto, applicabilityDomain: estimate.applicabilityDomain,
        analogues: estimate.analogues, limitations: estimate.limitations
      };
      const { error: updateError } = await db.from("batch_screening_results").update({
        qsar_prediction_nm: estimate.predictedPotencyMicroM * 1000,
        qsar_prediction_pic50: estimate.pIC50, qsar_uncertainty_sd: estimate.uncertaintySD,
        qsar_min_similarity: estimate.minimumTanimoto, qsar_analogue_count: estimate.analogueCount,
        qsar_endpoint: "IC50/EC50 analogue-derived", qsar_method: estimate.method,
        qsar_model_id: "similarity-weighted-analogue-pIC50-1.0",
        qsar_applicability_domain: { label: estimate.applicabilityDomain, minimumTanimoto: estimate.minimumTanimoto },
        qsar_evidence_snapshot: evidence, qsar_prediction_run_id: predictionRun.id
      }).eq("id", row.id).eq("organisation_id", membership.organisation_id);
      if (updateError) { skipped++; details.push({ compoundId: row.compound_id, name, status: "persistence_failed", error: updateError.message }); continue; }
      predicted++; details.push({ compoundId: row.compound_id, name, status: "estimated", pIC50: estimate.pIC50 });
    } catch (error) {
      skipped++; details.push({ compoundId: row.compound_id, name, status: "failed", error: error instanceof Error ? error.message : "Estimate failed." });
    }
  }
  const status = predicted === results.length ? "completed" : predicted > 0 ? "partial" : "failed";
  await db.from("qsar_prediction_runs").update({
    status, predicted_count: predicted, skipped_count: skipped, completed_at: new Date().toISOString()
  }).eq("id", predictionRun.id).eq("organisation_id", membership.organisation_id);
  return NextResponse.json({
    ok: predicted > 0, predictionRunId: predictionRun.id, status, inputCount: results.length,
    predictedCount: predicted, skippedCount: skipped, targetContext: target ?? null, targetChemblId, details,
    notice: "These are exploratory nearest-analogue estimates, not validated QSAR predictions and not evidence of activity against the selected pathogen."
  }, { status: predicted ? 200 : 422 });
}
