import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { alignSequences } from "@/lib/biology/sequence-intelligence";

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
    return NextResponse.json({ error: "Insufficient role." }, { status: 403 });
  }

  let body: J;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Valid JSON required." }, { status: 400 }); }
  const recordId = String(body.recordId ?? "");
  const accessions = Array.isArray(body.referenceAccessions) ? body.referenceAccessions.map((x: unknown) => String(x).trim()) : [];
  if (!recordId || accessions.length < 2 || accessions.length > 12 ||
      accessions.some((x: string) => !/^[A-Z0-9_.-]{3,32}$/i.test(x)) ||
      new Set(accessions.map((x: string) => x.toUpperCase())).size !== accessions.length) {
    return NextResponse.json({ error: "Provide one observed record and 2–12 unique valid NCBI reference accessions." }, { status: 400 });
  }

  const { data: record, error: recordError } = await (db as any).from("external_source_records")
    .select("id,record_type,normalized_record,organism_context_id,organisation_id")
    .eq("id", recordId).eq("organisation_id", membership.organisation_id).maybeSingle();
  if (recordError || !record) return NextResponse.json({ error: "Observed record not found in this workspace." }, { status: 404 });
  if (!["nucleotide", "protein"].includes(record.record_type)) {
    return NextResponse.json({ error: "Only nucleotide or protein sequence records can be compared." }, { status: 422 });
  }
  const observed = String(record.normalized_record?.sequence ?? "").replace(/\s/g, "").toUpperCase();
  if (!observed) return NextResponse.json({ error: "Observed source record has no retained sequence." }, { status: 422 });
  if (observed.length > 5000) return NextResponse.json({ error: "Observed sequence exceeds bounded alignment limit." }, { status: 413 });
  const molecule = record.record_type === "protein" ? "protein" : "dna";
  const dbName = molecule === "protein" ? "protein" : "nuccore";

  try {
    const comparisons = await Promise.all(accessions.map(async (accession: string) => {
      const fasta = await fetchText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=" + dbName + "&id=" + encodeURIComponent(accession) + "&rettype=fasta&retmode=text");
      const lines = fasta.trim().split(/\r?\n/);
      if (lines.length < 2 || !lines[0].startsWith(">")) throw new Error("Reference " + accession + " did not return FASTA.");
      const reference = lines.slice(1).join("").replace(/[^A-Za-z*]/g, "").toUpperCase();
      if (!reference || reference.length > 5000) throw new Error("Reference " + accession + " is empty or exceeds 5,000 residues.");
      const metrics = alignSequences(observed, reference, molecule);
      const metadataText = await fetchText("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=" + dbName + "&retmode=json&id=" + encodeURIComponent(accession));
      const metadata = JSON.parse(metadataText) as J;
      const uid = metadata.result?.uids?.[0];
      const summary = uid ? metadata.result?.[uid] : null;
      return {
        accession,
        header: lines[0].slice(1),
        referenceLength: reference.length,
        taxonomyId: Number.isFinite(Number(summary?.taxid)) ? Number(summary.taxid) : null,
        metrics,
        fastaSha256: createHash("sha256").update(fasta, "utf8").digest("hex"),
      };
    }));
    comparisons.sort((a, b) =>
      b.metrics.identity * b.metrics.queryCoverage - a.metrics.identity * a.metrics.queryCoverage);
    const top = comparisons[0];
    const second = comparisons[1];
    const topScore = top.metrics.identity * top.metrics.queryCoverage;
    const secondScore = second.metrics.identity * second.metrics.queryCoverage;
    const taxonomyIds = [...new Set(comparisons.map(x => x.taxonomyId).filter((x): x is number => x !== null))];
    const context = {
      comparisonCount: comparisons.length,
      rankingMetric: "alignment identity × observed-sequence coverage",
      topReference: top.accession,
      topReferenceScore: topScore,
      secondReference: second.accession,
      secondReferenceScore: secondScore,
      topVsSecondScoreDelta: topScore - secondScore,
      referencesShareOneKnownTaxonomy: taxonomyIds.length === 1 && comparisons.every(x => x.taxonomyId !== null),
      taxonomyIds,
    };
    const limitations = [
      "This is a bounded pairwise reference-panel comparison, not a validated strain classifier or phylogenetic placement.",
      "The highest-scoring accession is not automatically the correct strain/isolate identity; reference curation and provenance remain mandatory.",
      "Conserved loci may produce indistinguishable scores. Strain attribution requires discriminatory loci, adequate genomic breadth and validated decision thresholds.",
      "The comparison uses global pairwise alignment and is unsuitable for whole genomes, rearranged genomes or highly repetitive sequences.",
      "Taxonomy metadata agreement does not establish strain-level identity.",
    ];
    const result = {
      observedRecordId: recordId,
      molecule,
      comparisons,
      interpretation: "Reference ranking only. No strain or isolate identity is assigned.",
      panelSummary: context,
      limitations,
    };
    const { error: saveError } = await (db as any).from("biological_validation_reports").insert({
      organisation_id: membership.organisation_id,
      external_source_record_id: recordId,
      validator_id: "markos-reference-panel-comparator",
      validator_version: "1.0.0",
      check_id: "multi_reference_sequence_panel_comparison",
      status: "warning",
      method: "NCBI E-utilities FASTA and metadata retrieval; bounded Needleman-Wunsch alignment",
      inputs: { referenceAccessions: accessions, molecule },
      result,
      limitations,
      source_references: comparisons.map(x => ({ name: "NCBI " + x.accession, url: "https://www.ncbi.nlm.nih.gov/" })),
      created_by: user.id,
    });
    if (saveError) return NextResponse.json({ error: "Panel comparison completed but report persistence failed.", detail: saveError.message, result }, { status: 500 });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: "Reference-panel comparison failed.", detail: error instanceof Error ? error.message : "Unknown error" }, { status: 502 });
  }
}
