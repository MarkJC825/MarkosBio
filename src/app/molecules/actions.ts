"use server";

import { createClient } from "@/lib/supabase/server";
import { createHash, randomUUID } from "node:crypto";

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


type LigandAnalysisResult = {
  status: string;
  software: { name: string; version: string };
  input: { submitted_smiles: string; sha256: string };
  identifiers: { canonical_isomeric_smiles: string; canonical_smiles?: string; inchi: string | null; inchikey: string | null };
  svg_2d: string;
  descriptors: Record<string, string | number>;
  fingerprint: { type: string; radius: number; bits: number; on_bits: number[]; on_bit_count: number };
  three_dimensional_conformer: { generated: boolean; format: string | null; mol_block: string | null; random_seed: number | null; force_field: string | null; warning: string | null };
  docking_preparation?: { pdbqt_generated: boolean; pdbqt: string | null; preparation_engine: string | null; preparation_warning: string | null };
  limitations: string[];
};

export async function saveLigandAnalysis(result: LigandAnalysisResult, programmeId?: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false as const, error: "Sign in before saving molecular analysis." };
  if (!result || result.status !== "analysed" || !result.input?.submitted_smiles || !result.input.sha256 || !result.identifiers?.canonical_isomeric_smiles || !result.software?.version) {
    return { ok: false as const, error: "The molecular service returned an incomplete analysis; nothing was saved." };
  }
  const { data: memberships, error: membershipError } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id).limit(2);
  if (membershipError || !memberships?.length) return { ok: false as const, error: "Could not resolve your research workspace." };
  if (memberships.length !== 1) return { ok: false as const, error: "Select one research workspace before saving." };
  const membership = memberships[0] as unknown as { organisation_id: string; role: string };
  if (!["owner","admin","principal_investigator","researcher"].includes(membership.role)) return { ok: false as const, error: "Your workspace role cannot save molecular analyses." };
  const org = membership.organisation_id;
  if (programmeId) {
    const { data: programme, error } = await supabase.from("programmes").select("id").eq("id", programmeId).eq("organisation_id", org).maybeSingle();
    if (error || !programme) return { ok: false as const, error: "The selected programme is not available in this workspace." };
  }
  const inchikey = result.identifiers.inchikey;
  let compoundId: string | null = null;
  if (inchikey) {
    const { data, error } = await supabase.from("compounds").select("id").eq("organisation_id", org).eq("inchikey", inchikey).maybeSingle();
    if (error) return { ok: false as const, error: "Could not check the compound registry." };
    compoundId = (data as {id:string}|null)?.id ?? null;
  }
  let reusedCompound = Boolean(compoundId);
  if (!compoundId) {
    const d = result.descriptors;
    const table = supabase.from("compounds") as any;
    const { data, error } = await table.insert({
      organisation_id: org, programme_id: programmeId || null,
      preferred_name: String(d.molecular_formula || "Molecule") + " · " + (inchikey || result.input.sha256).slice(0,10),
      submitted_smiles: result.input.submitted_smiles, canonical_smiles: result.identifiers.canonical_smiles || result.identifiers.canonical_isomeric_smiles,
      isomeric_smiles: result.identifiers.canonical_isomeric_smiles, inchi: result.identifiers.inchi, inchikey,
      molecular_formula: d.molecular_formula || null, molecular_weight: d.molecular_weight_g_mol ?? null,
      formal_charge: d.formal_charge ?? null, source_type: "manual", evidence_class: "computational_hypothesis", created_by: user.id
    }).select("id").single();
    if (error || !data) return { ok:false as const, error:"The compound could not be registered: " + (error?.message || "no record returned") };
    compoundId = data.id;
  }
  const base = org + "/" + compoundId + "/" + result.input.sha256;
  const uploaded: string[] = [];
  async function put(suffix: string, content: string, contentType: string) {
    if (!content) return null;
    const path = base + "/" + suffix;
    const { error } = await supabase.storage.from("scientific-artifacts").upload(path, new Blob([content], {type:contentType}), {contentType,upsert:true});
    if (error) throw new Error("Could not store " + suffix + ": " + error.message);
    uploaded.push(path);
    return path;
  }
  try {
    const [svgPath, molPath, pdbqtPath] = await Promise.all([
      put("structure-2d.svg", result.svg_2d || "", "image/svg+xml"),
      put("conformer-3d.mol", result.three_dimensional_conformer?.mol_block || "", "chemical/x-mdl-molfile"),
      put("ligand-prepared.pdbqt", result.docking_preparation?.pdbqt || "", "chemical/x-pdbqt")
    ]);
    const table = supabase.from("molecular_analyses") as any;
    const { data: analysis, error } = await table.insert({
      organisation_id:org, programme_id:programmeId || null, compound_id:compoundId,
      submitted_smiles:result.input.submitted_smiles, canonical_smiles:result.identifiers.canonical_smiles || result.identifiers.canonical_isomeric_smiles,
      canonical_isomeric_smiles:result.identifiers.canonical_isomeric_smiles, inchi:result.identifiers.inchi,
      inchikey, molecular_formula:result.descriptors.molecular_formula || null, descriptors:result.descriptors,
      standardisation_pipeline:"rdkit-ligand-analysis", rdkit_version:result.software.version,
      input_sha256:result.input.sha256, service_version:result.software.version, analysis_status:"completed",
      warnings:[...(result.three_dimensional_conformer?.warning?[result.three_dimensional_conformer.warning]:[]),...(result.docking_preparation?.preparation_warning?[result.docking_preparation.preparation_warning]:[])],
      fingerprint:result.fingerprint, depiction_storage_path:svgPath, conformer_storage_path:molPath,
      ligand_pdbqt_storage_path:pdbqtPath,
      conformer_parameters:{generated:result.three_dimensional_conformer?.generated,format:result.three_dimensional_conformer?.format,random_seed:result.three_dimensional_conformer?.random_seed,force_field:result.three_dimensional_conformer?.force_field},
      artifact_manifest:{svg_2d:svgPath,conformer_3d:molPath,ligand_pdbqt:pdbqtPath,limitations:result.limitations}, created_by:user.id
    }).select("id").single();
    if(error || !analysis) throw new Error("The analysis record could not be saved: " + (error?.message || "no record returned"));
    return {ok:true as const, compoundId, analysisId:analysis.id, reusedCompound, storedArtifacts:uploaded.length};
  } catch(error) {
    if(uploaded.length) await supabase.storage.from("scientific-artifacts").remove(uploaded);
    return {ok:false as const,error:error instanceof Error?error.message:"Molecular analysis could not be saved."};
  }
}


export async function listSavedLigandAnalyses(compoundId?: string) {
  const supabase = await createClient();
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user)return {ok:false as const,error:"Sign in to view saved molecular analyses.",records:[]};
  let query=(supabase.from("molecular_analyses") as any)
    .select("id,compound_id,programme_id,submitted_smiles,canonical_isomeric_smiles,inchikey,molecular_formula,descriptors,rdkit_version,service_version,input_sha256,fingerprint,depiction_storage_path,conformer_storage_path,ligand_pdbqt_storage_path,conformer_parameters,artifact_manifest,created_at")
    .order("created_at",{ascending:false}).limit(100);
  if(compoundId)query=query.eq("compound_id",compoundId);
  const {data,error}=await query;
  if(error)return {ok:false as const,error:"Could not retrieve saved molecular records: "+error.message,records:[]};
  const records=await Promise.all((data??[]).map(async(row:any)=>{
    const assets:Record<string,string|null>={};
    for(const [key,storagePath] of Object.entries({structure_2d:row.depiction_storage_path,conformer_3d:row.conformer_storage_path,ligand_pdbqt:row.ligand_pdbqt_storage_path}) as [string,string|null][]){
      if(!storagePath){assets[key]=null;continue;}
      const {data:file,error:assetError}=await supabase.storage.from("scientific-artifacts").createSignedUrl(storagePath,300);
      assets[key]=assetError?null:file?.signedUrl??null;
    }
    return {...row,assets};
  }));
  return {ok:true as const,records};
}


type RegistryLigandRow = {
  id: string; preferred_name: string; submitted_smiles: string | null;
  canonical_smiles: string | null; isomeric_smiles: string | null;
  source_type: string; source_reference: string | null; programme_id: string | null;
};
type RegistryStandardised = {
  row_id: string; status: "valid" | "duplicate" | "invalid"; error?: string;
  canonical_isomeric_smiles?: string; canonical_smiles?: string; inchi?: string | null;
  inchikey?: string | null; formula?: string; descriptors?: Record<string, number>;
  fingerprint?: { type: string; radius: number; bits: number; on_bits: number[] };
  duplicate_scope?: string; duplicate_of_row_id?: string | null; identity_warning?: string | null;
};

function tanimotoFromOnBits(left: number[], right: number[]) {
  let i = 0, j = 0, intersection = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { intersection++; i++; j++; }
    else if (left[i] < right[j]) i++;
    else j++;
  }
  const union = left.length + right.length - intersection;
  return union ? intersection / union : 0;
}

export async function runRegistryLigandAnalysis(programmeId: string, investigationId?: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false as const, error: "Sign in before running registry analysis." };
  if (!programmeId) return { ok: false as const, error: "Select an active research programme first." };

  const { data: memberships, error: membershipError } = await supabase.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id).limit(2);
  if (membershipError || !memberships?.length) return { ok: false as const, error: "Could not resolve your research workspace." };
  if (memberships.length !== 1) return { ok: false as const, error: "Select one research workspace before running ligand analysis." };
  const membership = memberships[0] as unknown as { organisation_id: string; role: string };
  if (!["owner", "admin", "principal_investigator", "researcher"].includes(membership.role)) return { ok: false as const, error: "Your workspace role cannot run molecular analyses." };
  const organisationId = membership.organisation_id;

  const { data: programme, error: programmeError } = await supabase.from("programmes")
    .select("id").eq("id", programmeId).eq("organisation_id", organisationId).maybeSingle();
  if (programmeError || !programme) return { ok: false as const, error: "The active programme is not available in this workspace." };
  let validatedInvestigationId: string | null = null;
  if (investigationId) {
    const { data: investigation, error: investigationError } = await (supabase.from("disease_investigations") as any)
      .select("id").eq("id", investigationId).eq("organisation_id", organisationId).eq("programme_id", programmeId).maybeSingle();
    if (investigationError || !investigation) return { ok: false as const, error: "The active investigation does not belong to the selected programme and workspace." };
    validatedInvestigationId = investigation.id;
  }

  const compounds: RegistryLigandRow[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await (supabase.from("compounds") as any)
      .select("id,preferred_name,submitted_smiles,canonical_smiles,isomeric_smiles,source_type,source_reference,programme_id")
      .eq("organisation_id", organisationId)
      .or("programme_id.eq." + programmeId + ",programme_id.is.null")
      .order("created_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) return { ok: false as const, error: "Could not retrieve the programme compound registry: " + error.message };
    compounds.push(...((data ?? []) as RegistryLigandRow[]));
    if (!data || data.length < pageSize) break;
    if (compounds.length > 2000) return { ok: false as const, error: "This programme contains more than 2,000 compounds. No records were changed. Run analysis in a future paginated batch mode rather than silently truncating the registry." };
  }
  if (!compounds.length) return { ok: false as const, error: "No compounds are assigned to this programme or the shared workspace registry yet." };

  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;
  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) return { ok: false as const, error: "The authenticated RDKit molecular informatics service is not configured." };

  const runId = randomUUID();
  const standardised = new Map<string, RegistryStandardised>();
  let rdkitVersion = "unknown";
  let serviceVersion = "unknown";
  const structured = compounds.filter((compound) => Boolean(
    compound.submitted_smiles?.trim() || compound.isomeric_smiles?.trim() || compound.canonical_smiles?.trim()
  ));
  for (let offset = 0; offset < structured.length; offset += 100) {
    const batch = structured.slice(offset, offset + 100);
    const structures = batch.map((compound) => ({
      row_id: compound.id,
      name: compound.preferred_name,
      smiles: (compound.submitted_smiles || compound.isomeric_smiles || compound.canonical_smiles || "").trim(),
    }));
    let response: Response;
    try {
      response = await fetch(new URL("/v1/ligands/batch-standardise", upstream), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ structures }),
        cache: "no-store",
        signal: AbortSignal.timeout(45000),
      });
    } catch {
      return { ok: false as const, error: "RDKit could not be reached. No analysis records were saved." };
    }
    const payload = await response.json().catch(() => ({})) as any;
    if (!response.ok || !Array.isArray(payload.results)) return { ok: false as const, error: payload.detail || payload.error || "RDKit batch standardisation failed. No analysis records were saved." };
    rdkitVersion = payload.software?.version || rdkitVersion;
    serviceVersion = payload.service_version || serviceVersion;
    for (const row of payload.results as RegistryStandardised[]) standardised.set(row.row_id, row);
  }

  const valid = compounds.map((compound) => ({ compound, result: standardised.get(compound.id) }))
    .filter((item): item is { compound: RegistryLigandRow; result: RegistryStandardised & { fingerprint: NonNullable<RegistryStandardised["fingerprint"]> } } =>
      Boolean(item.result && (item.result.status === "valid" || item.result.status === "duplicate") && item.result.fingerprint?.on_bits)
    );
  const threshold = 0.4;
  const matches = new Map<string, Array<{ compound_id: string; name: string; inchikey: string | null; tanimoto_similarity: number }>>();
  for (const item of valid) matches.set(item.compound.id, []);
  let pairCount = 0;
  for (let i = 0; i < valid.length; i++) {
    const left = valid[i];
    for (let j = i + 1; j < valid.length; j++) {
      const right = valid[j];
      const score = tanimotoFromOnBits(left.result.fingerprint.on_bits, right.result.fingerprint.on_bits);
      if (score < threshold) continue;
      pairCount++;
      matches.get(left.compound.id)!.push({ compound_id: right.compound.id, name: right.compound.preferred_name, inchikey: right.result.inchikey ?? null, tanimoto_similarity: Number(score.toFixed(6)) });
      matches.get(right.compound.id)!.push({ compound_id: left.compound.id, name: left.compound.preferred_name, inchikey: left.result.inchikey ?? null, tanimoto_similarity: Number(score.toFixed(6)) });
    }
  }
  for (const list of matches.values()) list.sort((a, b) => b.tanimoto_similarity - a.tanimoto_similarity);

  const analysisRows = compounds.map((compound) => {
    const result = standardised.get(compound.id);
    const smiles = (compound.submitted_smiles || compound.isomeric_smiles || compound.canonical_smiles || "").trim();
    const status = !smiles ? "review_required" : result?.status === "invalid" ? "failed" : result ? "completed" : "review_required";
    const warnings = [
      ...(result?.error ? [result.error] : []),
      ...(result?.identity_warning ? [result.identity_warning] : []),
      ...(!smiles ? ["No SMILES or structure representation is recorded for this registry compound; manual structure resolution is required."] : []),
    ];
    return {
      organisation_id: organisationId, programme_id: programmeId, compound_id: compound.id,
      submitted_smiles: smiles, canonical_smiles: result?.canonical_smiles ?? null,
      canonical_isomeric_smiles: result?.canonical_isomeric_smiles ?? null,
      inchi: result?.inchi ?? null, inchikey: result?.inchikey ?? null,
      molecular_formula: result?.formula ?? null, descriptors: result?.descriptors ?? {},
      standardisation_pipeline: "RDKit parse/sanitise, canonical identity and Morgan fingerprint (radius 2, 2048 bits); no salt, tautomer or protonation normalisation",
      rdkit_version: rdkitVersion, input_sha256: createHash("sha256").update(smiles).digest("hex"),
      service_version: serviceVersion,
      analysis_status: status,
      warnings,
      fingerprint: result?.fingerprint ?? {},
      artifact_manifest: {
        analysis_run_id: runId, investigation_id: validatedInvestigationId,
        registry_source: { source_type: compound.source_type, source_reference: compound.source_reference },
        similarity: { method: "Morgan radius 2, 2048-bit fingerprint; Tanimoto coefficient", threshold, match_count: matches.get(compound.id)?.length ?? 0, matches: matches.get(compound.id) ?? [] },
        identity_status: result?.status ?? (smiles ? "not_processed" : "missing_structure"),
        duplicate_scope: result?.duplicate_scope ?? null, duplicate_of_row_id: result?.duplicate_of_row_id ?? null,
        limitations: ["Chemical similarity is not target binding, biological activity, efficacy or safety.", "This analysis does not infer disease relevance or target engagement.", "Salt, tautomer, protonation and stereochemistry review has not been performed."],
      },
      created_by: user.id,
    };
  });

  for (let offset = 0; offset < analysisRows.length; offset += 100) {
    const { error } = await (supabase.from("molecular_analyses") as any).insert(analysisRows.slice(offset, offset + 100));
    if (error) return { ok: false as const, error: "Analysis was computed but persistence failed after " + offset + " records: " + error.message + ". The run identifier is " + runId + "." };
  }

  return {
    ok: true as const, runId, programmeId, totalCompounds: compounds.length,
    standardisedCount: valid.length,
    invalidCount: compounds.filter((compound) => standardised.get(compound.id)?.status === "invalid").length,
    missingStructureCount: compounds.filter((compound) => !(compound.submitted_smiles?.trim() || compound.isomeric_smiles?.trim() || compound.canonical_smiles?.trim())).length,
    similarPairs: pairCount, similarityThreshold: threshold, rdkitVersion,
    results: compounds.map((compound) => {
      const result = standardised.get(compound.id);
      return { id: compound.id, name: compound.preferred_name, status: !result ? "review_required" : result.status, formula: result?.formula ?? null, inchikey: result?.inchikey ?? null, similarityMatches: matches.get(compound.id)?.length ?? 0, warnings: result?.error ? [result.error] : [] };
    }),
  };
}
