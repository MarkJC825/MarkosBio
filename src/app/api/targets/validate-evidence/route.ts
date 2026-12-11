import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 45;

type Json = Record<string, any>;
const timeout = () => AbortSignal.timeout(12000);

export async function POST(request: Request) {
  const db = (await createClient()) as any;
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: memberError } = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (memberError || !memberships?.length) return NextResponse.json({ error: "Research workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace before assessing a target." }, { status: 409 });
  const membership = memberships[0];
  if (!["owner","admin","principal_investigator","researcher"].includes(membership.role))
    return NextResponse.json({ error: "Insufficient workspace role." }, { status: 403 });

  let body: Json;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const targetId = String(body.targetId || "");
  if (!targetId) return NextResponse.json({ error: "A saved target is required." }, { status: 400 });
  const { data: target, error: targetError } = await db.from("targets")
    .select("id,programme_id,preferred_name,organism,uniprot_accession,protein_sequence,structure_accession,target_class")
    .eq("id", targetId).eq("organisation_id", membership.organisation_id).maybeSingle();
  if (targetError || !target) return NextResponse.json({ error: "Target not found in this workspace." }, { status: 404 });
  if (!target.uniprot_accession) return NextResponse.json({ error: "Add a UniProt accession before running biological evidence assessment." }, { status: 422 });

  try {
    const uniRes = await fetch("https://rest.uniprot.org/uniprotkb/" + encodeURIComponent(target.uniprot_accession) + ".json",
      { headers: { Accept: "application/json" }, cache: "no-store", signal: timeout() });
    if (!uniRes.ok) return NextResponse.json({ error: "UniProtKB could not resolve this accession (HTTP " + uniRes.status + ")." }, { status: 502 });
    const uni = await uniRes.json() as Json;
    const proteinName = uni.proteinDescription?.recommendedName?.fullName?.value ?? target.preferred_name;
    const organism = uni.organism?.scientificName ?? target.organism;
    const proteinExistence = String(uni.proteinExistence ?? "not provided");
    const reviewed = uni.entryType === "Swiss-Prot";
    const functions = (uni.comments ?? []).filter((x: Json) => x.commentType === "FUNCTION")
      .map((x: Json) => (x.text ?? []).map((t: Json) => t.value).filter(Boolean).join(" ")).filter(Boolean).slice(0, 5);
    const goTerms = (uni.uniProtKBCrossReferences ?? []).filter((x: Json) => x.database === "GO")
      .map((x: Json) => ({ id: x.id, term: x.properties?.find((p: Json) => p.key === "GoTerm")?.value ?? "" })).slice(0, 20);
    const pdbIds = (uni.uniProtKBCrossReferences ?? []).filter((x: Json) => x.database === "PDB").map((x: Json) => x.id).slice(0, 10);
    const literatureQuery = '"' + String(proteinName).replace(/["']/g, " ") + '" AND (' + ["essential","knockout","gene deletion","viability","survival"].map(x => '"' + x + '"').join(" OR ") + ')';
    let literature: Array<{ title: string; year: string; doi: string | null; pmid: string | null; url: string }> = [];
    try {
      const params = new URLSearchParams({ query: literatureQuery, format: "json", pageSize: "10", resultType: "core" });
      const litRes = await fetch("https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + params.toString(),
        { headers: { Accept: "application/json" }, cache: "no-store", signal: timeout() });
      if (litRes.ok) {
        const lit = await litRes.json() as Json;
        literature = (lit.resultList?.result ?? []).map((x: Json) => ({
          title: String(x.title ?? "Untitled record"), year: String(x.firstPublicationDate ?? x.pubYear ?? ""),
          doi: x.doi ?? null, pmid: x.pmid ?? null,
          url: x.doi ? "https://doi.org/" + x.doi : x.pmid ? "https://pubmed.ncbi.nlm.nih.gov/" + x.pmid + "/" : "https://europepmc.org/article/MED/" + (x.pmid ?? "")
        }));
      }
    } catch { /* Literature is an optional evidence source; absence is reported below. */ }

    const evidence = {
      source: "UniProtKB",
      accession: target.uniprot_accession,
      proteinName, organism, reviewedUniProtEntry: reviewed,
      proteinExistence, annotationScore: Number(uni.annotationScore ?? 0),
      functionAnnotations: functions, geneOntologyTerms: goTerms,
      linkedPdbStructures: pdbIds,
      essentialityLiterature: literature,
      humanHostSimilarity: { status: "not_assessed", reason: "No sequence-alignment result against the human proteome was produced in this assessment." },
      sequenceIdentity: { status: target.protein_sequence ? "stored_sequence_available" : "not_available", length: String(target.protein_sequence ?? "").replace(/^>[^\n]*\n/m, "").replace(/\s/g, "").length },
      assessedAt: new Date().toISOString()
    };
    const score = Math.min(100,
      (reviewed ? 15 : 0) +
      (proteinExistence.includes("evidence at protein level") ? 20 : proteinExistence.includes("transcript level") ? 10 : 0) +
      (functions.length ? 15 : 0) + (goTerms.length ? 10 : 0) +
      (literature.length ? Math.min(25, literature.length * 5) : 0) +
      (pdbIds.length ? 15 : 0));
    const status = score >= 65 && literature.length > 0 ? "evidence_supported" : score >= 30 ? "preliminary" : "insufficient_evidence";
    const confidence = score >= 75 ? "high" : score >= 45 ? "moderate" : "low";
    const limitations = [
      "This is an automated evidence-triage report, not proof that the target is essential or therapeutically validated.",
      "Literature search uses the protein name and broad essentiality terms; each article must be checked for organism, strain, gene and experimental context.",
      "Human-host sequence similarity was not assessed. Run a pathogen-versus-human alignment before making selectivity claims.",
      "PDB cross-references indicate available structures, not that a particular chain, construct or conformation is suitable for docking."
    ];
    const { data: assessment, error: saveError } = await db.from("target_validation_assessments").insert({
      organisation_id: membership.organisation_id, programme_id: target.programme_id, target_id: target.id,
      assessment_status: status, evidence_score: score, confidence,
      evidence_snapshot: evidence, limitations, method_version: "target-evidence-triage-1.0", assessed_by: user.id
    }).select("id,assessment_status,evidence_score,confidence,assessed_at").single();
    if (saveError) return NextResponse.json({ error: "Assessment completed but could not be saved: " + saveError.message }, { status: 500 });
    return NextResponse.json({ ok: true, target: { id: target.id, name: target.preferred_name, organism }, assessment, evidence, limitations,
      interpretation: "A higher score means more source-backed evidence was found. It is not a probability of druggability or clinical success." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Target assessment failed." }, { status: 502 });
  }
}
