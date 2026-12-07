"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type BiologicalRecordInput = {
  recordType: "nucleotide_sequence" | "protein_sequence" | "protein_structure";
  label: string;
  organism?: string;
  geneSymbol?: string;
  accession?: string;
  sourceName?: string;
  sourceVersion?: string;
  sourceUrl?: string;
  diseaseInvestigationId?: string;
  programmeId?: string;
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
  const memberships = data as unknown as { organisation_id: string }[];
  if (memberships.length !== 1) return { error: "Select one active research workspace before saving records." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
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
  const max = input.recordType === "nucleotide_sequence" ? 2000000 : input.recordType === "protein_sequence" ? 200000 : 8000000;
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
    programme_id: input.programmeId || null,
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

export async function updateBiologicalRecord(id: string, input: BiologicalRecordInput) {
  if (!id || !input.label?.trim() || !input.contentText || !/^[0-9a-f]{64}$/.test(input.sha256)) {
    return { ok: false as const, message: "A record ID, label, validated content and SHA-256 fingerprint are required." };
  }
  const max = input.recordType === "nucleotide_sequence" ? 2000000 : input.recordType === "protein_sequence" ? 200000 : 8000000;
  if (input.contentText.length > max) return { ok: false as const, message: "Record exceeds the supported content limit." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const { data, error } = await (c.supabase as any).from("biological_records").update({
    record_type: input.recordType, label: input.label.trim(), organism: input.organism?.trim() || null,
    gene_symbol: input.geneSymbol?.trim() || null, accession: input.accession?.trim() || null,
    source_name: input.sourceName?.trim() || null, source_version: input.sourceVersion?.trim() || null,
    source_url: input.sourceUrl?.trim() || null, disease_investigation_id: input.diseaseInvestigationId || null,
    programme_id: input.programmeId || null, target_id: input.targetId || null, content_text: input.contentText,
    sha256: input.sha256, validation_method: input.validationMethod, validation_summary: input.validationSummary,
    updated_at: new Date().toISOString(),
  }).eq("id", id).eq("organisation_id", c.organisationId).select("*").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Could not update this biological record. Check workspace permissions and linked records." };
  revalidatePath("/biological-intelligence"); revalidatePath("/targets"); revalidatePath("/candidate-dossier");
  return { ok: true as const, record: data };
}

export async function deleteBiologicalRecord(id: string) {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("biological_records" as never) as unknown as {
    delete: () => { eq: (column:string,value:string) => { eq: (column:string,value:string) => { select:(columns:string)=>{maybeSingle:()=>Promise<{data:{id:string}|null;error:unknown}>} } } }
  };
  const dependencies=[["vaccine_research_records","biological_record_id"],["diagnostic_research_records","biological_record_id"],["immunoinformatics_analyses","biological_record_id"],["research_project_record_links","biological_record_id"]] as const;
  for(const [table,column] of dependencies){
    const {count,error:dependencyError}=await c.supabase.from(table).select("id",{count:"exact",head:true}).eq(column,id).eq("organisation_id",c.organisationId);
    if(dependencyError)return {ok:false as const,message:"Could not verify linked vaccine, diagnostic or project evidence. Nothing was deleted."};
    if((count??0)>0)return {ok:false as const,message:"This biological record is used by downstream vaccine, diagnostic, immunoinformatics or project evidence. Resolve those dependencies before deleting it."};
  }
  const { data, error } = await table.delete().eq("id", id).eq("organisation_id", c.organisationId)
    .select("id").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Could not delete this biological record. It may be referenced by downstream evidence or protected by workspace permissions." };
  revalidatePath("/biological-intelligence");revalidatePath("/targets");revalidatePath("/candidate-dossier");revalidatePath("/vaccine-research");revalidatePath("/diagnostic-research");revalidatePath("/immunoinformatics");
  return { ok: true as const };
}

export type PathogenVariantInput = {
  diseaseInvestigationId: string;
  organism: string;
  geneSymbol?: string;
  referenceAccession: string;
  genomeAssembly?: string;
  variantIdentifier: string;
  coordinateSystem?: string;
  position: number;
  referenceAllele: string;
  alternateAllele: string;
  consequence?: string;
  evidenceClass?: string;
  sourceReference: string;
  notes?: string;
};

export async function listPathogenVariants() {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const table = c.supabase.from("pathogen_variants" as never) as unknown as {
    select: (columns:string) => { eq:(column:string,value:string)=>{order:(column:string,options:{ascending:boolean})=>Promise<{data:unknown[]|null;error:unknown}>} }
  };
  const {data,error}=await table.select("*").eq("organisation_id",c.organisationId).order("created_at",{ascending:false});
  if(error) return {ok:false as const,message:"Could not load pathogen variant records."};
  return {ok:true as const,records:data??[]};
}

export async function createPathogenVariant(input: PathogenVariantInput) {
  if(!input.diseaseInvestigationId||!input.organism?.trim()||!input.referenceAccession?.trim()||
     !input.variantIdentifier?.trim()||!Number.isSafeInteger(input.position)||input.position<1||
     !input.referenceAllele?.trim()||!input.alternateAllele?.trim()||!input.sourceReference?.trim()) {
    return {ok:false as const,message:"Investigation, organism, reference accession, variant identifier, positive position, alleles and source reference are required."};
  }
  if(input.referenceAllele.trim().toUpperCase()===input.alternateAllele.trim().toUpperCase()) {
    return {ok:false as const,message:"Reference and alternate alleles must differ."};
  }
  const c=await getContext();
  if("error" in c) return {ok:false as const,message:c.error};
  const table=c.supabase.from("pathogen_variants" as never) as unknown as {
    insert:(row:Record<string,unknown>)=>{select:(columns:string)=>{single:()=>Promise<{data:unknown;error:unknown}>}}
  };
  const {data,error}=await table.insert({
    organisation_id:c.organisationId,created_by:c.user.id,
    disease_investigation_id:input.diseaseInvestigationId,
    organism:input.organism.trim(),gene_symbol:input.geneSymbol?.trim()||null,
    reference_accession:input.referenceAccession.trim(),genome_assembly:input.genomeAssembly?.trim()||null,
    variant_identifier:input.variantIdentifier.trim(),coordinate_system:input.coordinateSystem||"genomic_1_based",
    position:input.position,reference_allele:input.referenceAllele.trim().toUpperCase(),
    alternate_allele:input.alternateAllele.trim().toUpperCase(),consequence:input.consequence?.trim()||null,
    evidence_class:input.evidenceClass||"unassessed",source_reference:input.sourceReference.trim(),
    notes:input.notes?.trim()||null
  }).select("*").single();
  if(error) return {ok:false as const,message:"Could not save variant. Confirm the linked investigation belongs to this workspace and verify the reference details."};
  revalidatePath("/biological-intelligence");
  return {ok:true as const,record:data};
}
