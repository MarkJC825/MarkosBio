"use server";

import { createClient } from "@/lib/supabase/server";

type RegistryKey = "programmes" | "targets" | "compounds" | "evidence" | "experiments";

const tableFor: Record<RegistryKey, string> = {
  programmes: "programmes",
  targets: "targets",
  compounds: "compounds",
  evidence: "evidence_sources",
  experiments: "experiments",
};

function mapFromDatabase(key: RegistryKey, row: Record<string, unknown>) {
  const base = { id: String(row.id), createdAt: String(row.created_at ?? "") };
  if (key === "programmes") return { ...base, name: row.name, diseaseArea: row.disease_area, stage: row.discovery_stage, status: row.status, question: row.research_question ?? "", rationale: row.scientific_rationale ?? "" };
  if (key === "targets") return { ...base, programmeId: row.programme_id ?? "", name: row.preferred_name, gene: row.gene_symbol ?? "", organism: row.organism, uniprot: row.uniprot_accession ?? "", targetClass: row.target_class ?? "", taxonId: row.taxon_id ?? "", proteinSequence: row.protein_sequence ?? "", structureAccession: row.structure_accession ?? "", structureSource: row.structure_source ?? "", structureVersion: row.structure_version ?? "", rationale: row.biological_rationale ?? "", evidenceStatus: row.validation_status };
  if (key === "compounds") return { ...base, programmeId: row.programme_id ?? "", name: row.preferred_name, smiles: row.submitted_smiles ?? row.canonical_smiles ?? "", inchiKey: row.inchikey ?? "", formula: row.molecular_formula ?? "", source: row.source_type, reference: row.source_reference ?? "", evidenceStatus: row.evidence_class, notes: row.notes ?? "" };
  if (key === "evidence") return { ...base, programmeId: "", title: row.title, type: row.source_type, doi: row.doi ?? row.accession ?? "", url: row.url ?? "", year: row.publication_year ?? "", summary: row.abstract_or_summary ?? "" };
  return { ...base, programmeId: row.programme_id ?? "", name: row.name, type: row.experiment_type, protocol: [row.protocol_name, row.protocol_version, row.protocol_reference].filter(Boolean).join(" · "), system: row.biological_system ?? "", controls: JSON.stringify(row.controls ?? {}), conditions: JSON.stringify(row.conditions ?? {}), replicates: JSON.stringify(row.replicate_design ?? {}), status: row.status, result: "", limitations: row.limitations ?? row.deviations ?? "", date: row.performed_on ?? "" };
}

function mapToDatabase(key: RegistryKey, input: Record<string, unknown>, organisationId: string, userId: string) {
  const common = { organisation_id: organisationId, created_by: userId };
  if (key === "programmes") return { ...common, name: input.name, disease_area: input.diseaseArea, discovery_stage: input.stage || "discovery", status: input.status || "active", research_question: input.question || null, scientific_rationale: input.rationale || null, owner_id: userId };
  if (key === "targets") return { ...common, programme_id: input.programmeId || null, preferred_name: input.name, gene_symbol: input.gene || null, organism: input.organism, uniprot_accession: input.uniprot || null, target_class: input.targetClass || null, taxon_id: input.taxonId || null, protein_sequence: input.proteinSequence || null, structure_accession: input.structureAccession || null, structure_source: input.structureSource || null, structure_version: input.structureVersion || null, biological_rationale: input.rationale || null, validation_status: input.evidenceStatus || "unassessed" };
  if (key === "compounds") return { ...common, programme_id: input.programmeId || null, preferred_name: input.name, submitted_smiles: input.smiles || null, inchikey: input.inchiKey || null, molecular_formula: input.formula || null, source_type: input.source || "manual", source_reference: input.reference || null, evidence_class: input.evidenceStatus || "computational_hypothesis", notes: input.notes || null };
  if (key === "evidence") return { ...common, source_type: input.type || "other", title: input.title, doi: input.doi || null, url: input.url || null, publication_year: input.year ? Number(input.year) : null, abstract_or_summary: input.summary || null };
  const protocol = String(input.protocol || "");
  const parts = protocol.split(" · ");
  let controls: unknown = {};
  let conditions: unknown = {};
  let replicateDesign: unknown = {};
  try { controls = input.controls ? JSON.parse(String(input.controls)) : {}; } catch { controls = { notes: input.controls }; }
  try { conditions = input.conditions ? JSON.parse(String(input.conditions)) : { notes: input.conditions }; } catch { conditions = { notes: input.conditions }; }
  try { replicateDesign = input.replicates ? JSON.parse(String(input.replicates)) : {}; } catch { replicateDesign = { count: input.replicates }; }
  return { ...common, programme_id: input.programmeId || null, name: input.name, experiment_type: input.type || "other", protocol_name: parts[0] || null, protocol_version: parts[1] || null, protocol_reference: parts[2] || null, biological_system: input.system || null, controls, conditions, replicate_design: replicateDesign, status: input.status || "planned", performed_on: input.date || null, limitations: input.limitations || null };
}

async function getContext() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Authentication required.");
  const { data: memberships, error } = await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id", user.id).order("created_at", { ascending: true }).limit(1);
  if (error) throw new Error("Could not load organisation membership.");
  const membership = memberships?.[0] as unknown as { organisation_id: string; role: string } | undefined;
  if (!membership) throw new Error("Create or join a MARKOS BIO workspace before using persistent registries.");
  return { supabase, user, organisationId: membership.organisation_id };
}

export async function loadPersistentRegistry(key: RegistryKey) {
  const { supabase, organisationId } = await getContext();
  const { data, error } = await supabase.from(tableFor[key] as never).select("*").eq("organisation_id", organisationId).order("created_at", { ascending: false });
  if (error) throw new Error("Could not load " + key + " from the MARKOS BIO database.");
  return (data ?? []).map(row => mapFromDatabase(key, row as unknown as Record<string, unknown>));
}

export async function createPersistentRegistryRecord(key: RegistryKey, input: Record<string, unknown>) {
  const { supabase, user, organisationId } = await getContext();
  const payload = mapToDatabase(key, input, organisationId, user.id);
  const { data, error } = await supabase.from(tableFor[key] as never).insert(payload as never).select("*").single();
  if (error) throw new Error(error.message);
  return mapFromDatabase(key, data as unknown as Record<string, unknown>);
}

export async function deletePersistentRegistryRecord(key: RegistryKey, id: string) {
  const { supabase, organisationId } = await getContext();
  const { error } = await supabase.from(tableFor[key] as never).delete().eq("id", id).eq("organisation_id", organisationId);
  if (error) throw new Error(error.message);
  return { success: true };
}
