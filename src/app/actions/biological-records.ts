"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type BiologicalRecordInput = {
  recordType: "protein_sequence" | "protein_structure";
  label: string;
  organism?: string;
  geneSymbol?: string;
  accession?: string;
  sourceName?: string;
  sourceVersion?: string;
  sourceUrl?: string;
  diseaseInvestigationId?: string;
  targetId?: string;
  contentText: string;
  sha256: string;
  validationMethod: string;
  validationSummary: Record<string, unknown>;
};

async function getContext() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in before saving biological records." as const };
  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id").eq("user_id", user.id);
  if (error || !data?.length) return { error: "A MARKOS BIO research workspace is required." as const };
  if (data.length !== 1) return { error: "Select one active research workspace before saving records." as const };
  return { supabase, user, organisationId: data[0].organisation_id };
}

export async function listBiologicalRecords() {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("biological_records" as never) as unknown as {
    select: (columns: string) => { eq: (column: string, value: string) => { order: (column: string, options: {ascending:boolean}) => Promise<{data:unknown[]|null;error:unknown}> } }
  };
  const { data, error } = await table.select("*").eq("organisation_id", c.organisationId)
    .order("created_at", { ascending: false });
  if (error) return { ok: false as const, message: "Could not load biological records." };
  return { ok: true as const, records: data ?? [] };
}

export async function createBiologicalRecord(input: BiologicalRecordInput) {
  if (!input.label?.trim() || !input.contentText || !/^[0-9a-f]{64}$/.test(input.sha256)) {
    return { ok: false as const, message: "A label, validated content and SHA-256 fingerprint are required." };
  }
  const max = input.recordType === "protein_sequence" ? 200000 : 8000000;
  if (input.contentText.length > max) return { ok: false as const, message: "Record exceeds the supported content limit." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("biological_records" as never) as unknown as {
    insert: (row: Record<string,unknown>) => { select: (columns:string) => { single: () => Promise<{data:unknown;error:unknown}> } }
  };
  const { data, error } = await table.insert({
    organisation_id: c.organisationId,
    created_by: c.user.id,
    record_type: input.recordType,
    label: input.label.trim(),
    organism: input.organism?.trim() || null,
    gene_symbol: input.geneSymbol?.trim() || null,
    accession: input.accession?.trim() || null,
    source_name: input.sourceName?.trim() || null,
    source_version: input.sourceVersion?.trim() || null,
    source_url: input.sourceUrl?.trim() || null,
    disease_investigation_id: input.diseaseInvestigationId || null,
    target_id: input.targetId || null,
    content_text: input.contentText,
    sha256: input.sha256,
    validation_method: input.validationMethod,
    validation_summary: input.validationSummary,
  }).select("*").single();
  if (error) return { ok: false as const, message: "Could not save this record. Check linked records and workspace permissions." };
  revalidatePath("/biological-intelligence");
  return { ok: true as const, record: data };
}

export async function deleteBiologicalRecord(id: string) {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("biological_records" as never) as unknown as {
    delete: () => { eq: (column:string,value:string) => { eq: (column:string,value:string) => { select:(columns:string)=>{maybeSingle:()=>Promise<{data:{id:string}|null;error:unknown}>} } } }
  };
  const { data, error } = await table.delete().eq("id", id).eq("organisation_id", c.organisationId)
    .select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Could not delete this biological record. Check your workspace role." };
  revalidatePath("/biological-intelligence");
  return { ok: true as const };
}
