import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assessDiscriminatoryLoci } from "@/lib/biology/discriminatory-loci";

export const runtime = "nodejs";
export const maxDuration = 60;
type J = Record<string, any>;

async function fetchText(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("NCBI retrieval HTTP " + response.status);
  return response.text();
}

export async function POST(req: Request) {
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: membershipError } = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "Workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });
  const membership = memberships[0] as { organisation_id: string; role: string };
  if (!["owner", "admin", "principal_investigator", "researcher"].includes(membership.role)) {
    return NextResponse.json({ error: "Insufficient workspace role." }, { status: 403 });
  }

  let body: J;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Valid JSON required." }, { status: 400 }); }
  const recordId = String(body.recordId ?? "");
  const lociInput = Array.isArray(body.loci) ? body.loci : [];
  if (!recordId || lociInput.length < 2 || lociInput.length > 20) {
    return NextResponse.json({ error: "Provide an observed sequence source record and 2–20 discriminatory loci." }, { status: 400 });
  }
  const { data: record, error: recordError } = await (db as any).from("external_source_records")
    .select("id,record_type,normalized_record,organism_context_id,organisation_id,source_name,source_record_id,source_url")
    .eq("id", recordId).eq("organisation_id", membership.organisation_id).maybeSingle();
  if (recordError || !record) return NextResponse.json({ error: "Observed source record not found in this workspace." }, { status: 404 });
  if (record.record_type !== "nucleotide") return NextResponse.json({ error: "Discriminatory genomic loci require a nucleotide source record." }, { status: 422 });
  const observed = String(record.normalized_record?.sequence ?? "").replace(/\s/g, "").toUpperCase();
  if (!observed || observed.length > 5000) return NextResponse.json({ error: "Observed record must contain a retained sequence of at most 5,000 bases per locus assessment." }, { status: 422 });

  let context: J | null = null;
  if (record.organism_context_id) {
    const { data } = await (db as any).from("organism_contexts")
      .select("id,strain,isolate,lineage,organism_taxa(ncbi_taxonomy_id,scientific_name)")
      .eq("id", record.organism_context_id).eq("organisation_id", membership.organisation_id).maybeSingle();
    context = data;
  }
  const taxon = Array.isArray(context?.organism_taxa) ? context.organism_taxa[0] : context?.organism_taxa;
  const observedLoci: Array<{ locus: string; observedSequence: string; references: Array<{ accession: string; strainLabel: string; taxonomyId: number | null; sequence: string }> }> = [];

  try {
    for (const item of lociInput) {
      const locus = String(item?.locus ?? "").trim();
      const observedSequence = String(item?.observedSequence ?? "").replace(/\s/g, "").toUpperCase();
      const referenceItems = Array.isArray(item?.references) ? item.references : [];
      if (!locus || !observedSequence || observedSequence.length > 5000 || referenceItems.length < 2 || referenceItems.length > 12) {
        return NextResponse.json({ error: "Each locus requires an observed sequence and 2–12 accession-labelled reference sequences.", locus }, { status: 400 });
      }
      const references = [];
      for (const ref of referenceItems) {
        const accession = String(ref?.accession ?? "").trim();
        const strainLabel = String(ref?.strainLabel ?? "").trim();
        if (!/^[A-Z0-9_.-]{3,32}$/i.test(accession) || !strainLabel || strainLabel.length > 180) {
          return NextResponse.json({ error: "Each reference requires a valid NCBI accession and researcher-supplied strain label.", locus }, { status: 400 });
        }
        const fasta = await fetchText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=nuccore&id=" + encodeURIComponent(accession) + "&rettype=fasta&retmode=text");
        const lines = fasta.trim().split(/\r?\n/);
        if (lines.length < 2 || !lines[0].startsWith(">")) throw new Error("Reference " + accession + " did not return a FASTA sequence.");
        const sequence = lines.slice(1).join("").replace(/[^A-Za-z]/g, "").toUpperCase();
        if (!sequence || sequence.length > 5000) throw new Error("Reference " + accession + " is empty or exceeds 5,000 bases.");
        const metadataText = await fetchText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=nuccore&retmode=json&id=" + encodeURIComponent(accession));
        const metadata = JSON.parse(metadataText) as J;
        const uid = metadata.result?.uids?.[0];
        const summary = uid ? metadata.result?.[uid] : null;
        const taxonomyId = Number(summary?.taxid);
        references.push({ accession, strainLabel, taxonomyId: Number.isSafeInteger(taxonomyId) && taxonomyId > 0 ? taxonomyId : null, sequence });
      }
      observedLoci.push({ locus, observedSequence, references });
    }
    const result = assessDiscriminatoryLoci(observedLoci);
    const reportPayload = {
      organismContextId: record.organism_context_id ?? null,
      registeredTaxonomyId: Number(taxon?.ncbi_taxonomy_id) || null,
      registeredStrain: context?.strain ?? null,
      registeredIsolate: context?.isolate ?? null,
      result,
      referenceProvenance: observedLoci.map(x => ({ locus: x.locus, references: x.references.map(r => ({ accession: r.accession, strainLabel: r.strainLabel, taxonomyId: r.taxonomyId, sequenceSha256: createHash("sha256").update(r.sequence).digest("hex") })) })),
      observedLocusHashes: observedLoci.map(x => ({ locus: x.locus, sequenceSha256: createHash("sha256").update(x.observedSequence).digest("hex") })),
      interpretation: "This is a candidate multilocus comparison against a researcher-labelled reference panel. It does not modify or confirm the registered strain/isolate identity."
    };
    const { error: saveError } = await (db as any).from("biological_validation_reports").insert({
      organisation_id: membership.organisation_id,
      external_source_record_id: recordId,
      validator_id: "markos-discriminatory-locus-assessment",
      validator_version: "1.1.0",
      check_id: "multilocus_discriminatory_reference_panel",
      status: result.attributionAssessment.status === "candidate_supported_by_supplied_panel" ? "warning" : "not_assessed",
      method: "NCBI accession retrieval and multi-locus global reference-panel comparison",
      inputs: { locusNames: observedLoci.map(x => x.locus), referenceCount: observedLoci.reduce((n,x) => n + x.references.length, 0) },
      result: reportPayload,
      limitations: result.limitations,
      source_references: observedLoci.flatMap(x => x.references.map(r => ({ name: "NCBI " + r.accession, url: "https://www.ncbi.nlm.nih.gov/nuccore/" + encodeURIComponent(r.accession) }))),
      created_by: user.id
    });
    if (saveError) return NextResponse.json({ error: "Assessment completed but report persistence failed.", detail: saveError.message, report: reportPayload }, { status: 500 });
    return NextResponse.json({ report: reportPayload, persistence: "saved", registeredContextChanged: false });
  } catch (error) {
    return NextResponse.json({ error: "Discriminatory-locus assessment failed.", detail: error instanceof Error ? error.message : "Unknown error" }, { status: 502 });
  }
}
