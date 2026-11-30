"use server";

import { createClient } from "@/lib/supabase/server";

type MolecularResult = {
  submitted_smiles: string;
  canonical_smiles: string;
  canonical_isomeric_smiles: string;
  inchi: string | null;
  inchikey: string | null;
  formula: string;
  descriptors: Record<string, number>;
  standardisation: {
    rdkit_version: string;
    standardisation_pipeline: string;
    warning: string;
  };
  input_sha256: string;
  service_version: string;
};

export async function saveMolecularAnalysis(submittedSmiles: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false as const, error: "Sign in before saving molecular analyses." };

  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;
  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) return { ok: false as const, error: "The authenticated molecular informatics service is not connected." };

  let result: MolecularResult;
  try {
    const response = await fetch(new URL("/v1/chemistry/standardise", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ smiles: submittedSmiles, include_2d: false }),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
    const payload = await response.json();
    if (!response.ok) return { ok: false as const, error: typeof payload.detail === "string" ? payload.detail : "RDKit could not verify this structure." };
    result = payload as MolecularResult;
  } catch {
    return { ok: false as const, error: "RDKit could not be reached to verify this structure for saving." };
  }

  if (!result.canonical_isomeric_smiles || !result.input_sha256 || !result.standardisation?.rdkit_version || !result.service_version) {
    return { ok: false as const, error: "The molecular service returned an incomplete provenance record." };
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("organisation_id, role")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(2);
  if (membershipError) return { ok: false as const, error: "Could not resolve your research workspace." };
  if (!memberships?.length) return { ok: false as const, error: "Create or join a research workspace before saving." };
  if (memberships.length > 1) return { ok: false as const, error: "Select a research workspace before saving. Multiple memberships are available." };
  const membership = memberships[0] as unknown as { organisation_id: string; role: string };
  if (!["owner", "admin", "principal_investigator", "researcher"].includes(membership.role)) {
    return { ok: false as const, error: "Your workspace role does not permit saving compound analyses." };
  }

  const organisationId = membership.organisation_id;
  let compoundId: string | null = null;
  if (result.inchikey) {
    const { data: existing, error } = await supabase
      .from("compounds")
      .select("id")
      .eq("organisation_id", organisationId)
      .eq("inchikey", result.inchikey)
      .maybeSingle();
    if (error) return { ok: false as const, error: "Could not check the compound registry." };
    const existingRecord = existing as unknown as { id: string } | null;
    compoundId = existingRecord?.id ?? null;
  }

  const reusedCompound = Boolean(compoundId);
  if (!compoundId) {
    const d = result.descriptors;
    const compoundsTable = supabase.from("compounds") as unknown as { insert: (values: Record<string, unknown>) => { select: (columns: string) => { single: () => Promise<{ data: unknown; error: { message: string } | null }> } } };
    const { data: compound, error } = await compoundsTable.insert({
        organisation_id: organisationId,
        preferred_name: `${result.formula} · ${(result.inchikey ?? result.input_sha256).slice(0, 10)}`,
        submitted_smiles: result.submitted_smiles,
        canonical_smiles: result.canonical_smiles,
        isomeric_smiles: result.canonical_isomeric_smiles,
        inchi: result.inchi,
        inchikey: result.inchikey,
        molecular_formula: result.formula,
        molecular_weight: d.molecular_weight ?? null,
        formal_charge: d.formal_charge ?? null,
        structure_standardisation_version: result.standardisation.standardisation_pipeline,
        source_type: "manual",
        evidence_class: "computational_hypothesis",
        created_by: user.id,
      }).select("id").single();
    if (error || !compound) return { ok: false as const, error: error?.message ?? "Compound could not be registered." };
    const insertedCompound = compound as unknown as { id: string };
    compoundId = insertedCompound.id;
  }

  const analysesTable = supabase.from("molecular_analyses") as unknown as { insert: (values: Record<string, unknown>) => Promise<{ error: unknown }> };
  const { error: analysisError } = await analysesTable.insert({
    organisation_id: organisationId,
    compound_id: compoundId,
    submitted_smiles: result.submitted_smiles,
    canonical_smiles: result.canonical_smiles,
    canonical_isomeric_smiles: result.canonical_isomeric_smiles,
    inchi: result.inchi,
    inchikey: result.inchikey,
    molecular_formula: result.formula,
    descriptors: result.descriptors,
    standardisation_pipeline: result.standardisation.standardisation_pipeline,
    rdkit_version: result.standardisation.rdkit_version,
    input_sha256: result.input_sha256,
    service_version: result.service_version,
    analysis_status: "completed",
    warnings: [result.standardisation.warning],
    created_by: user.id,
  });
  if (analysisError) return { ok: false as const, error: "The compound was registered, but its analysis record could not be saved." };
  return { ok: true as const, compoundId, reusedCompound };
}
