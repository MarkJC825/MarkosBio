import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
type J = Record<string, any>;

function extractSourceText(record: J): { title: string | null; abstract: string | null; text: string } {
  const normalized = record.normalized_record ?? {};
  const raw = record.raw_source_payload ?? {};
  const rawRecord = raw.record ?? raw;
  const title = String(normalized.title ?? rawRecord.title ?? "").trim() || null;
  const abstract = String(normalized.abstract ?? normalized.abstractText ?? rawRecord.abstractText ?? rawRecord.abstract ?? "").trim() || null;
  return { title, abstract, text: [title, abstract].filter(Boolean).join("\n\n") };
}

function classify(sentence: string): string {
  const s = sentence.toLowerCase();
  if (/inhibit|inhibition|susceptib|resistan|antimicrobial|antiviral|antifungal/.test(s)) return "drug_susceptibility";
  if (/vaccine|immunogenic|antigen|neutraliz|antibody/.test(s)) return "vaccine_response";
  if (/host range|host tropism|zoonot|reservoir|transmi/.test(s)) return "host_range";
  if (/pathogen|virulen|pathogenic|disease severity|mortality/.test(s)) return "pathogenicity";
  if (/mechanism|pathway|binds to|interact|mediates|activates|express/.test(s)) return "mechanism";
  if (/prevalen|incidence|outbreak|epidemiolog|case fatality/.test(s)) return "epidemiology";
  if (/diagnos|sensitivity|specificity|biomarker/.test(s)) return "diagnostic";
  return "other";
}

const SIGNAL = /\b(significant|associated|correlat|inhibit|increased|decreased|reduced|resistan|susceptib|express|bind|interact|transmi|prevalen|incidence|outbreak|virulen|pathogenic|neutraliz|protect|efficacy|mechanism|identified|demonstrat|observed|detected|mutat|variant|antigen|vaccine|host range|reservoir)\b/i;

export async function POST(req: Request) {
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: membershipError } = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "Workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });
  const membership = memberships[0] as { organisation_id: string; role: string };
  if (!["owner","admin","principal_investigator","researcher"].includes(membership.role)) return NextResponse.json({ error: "Insufficient role." }, { status: 403 });

  let body: J;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Valid JSON required." }, { status: 400 }); }
  const recordId = String(body.recordId ?? "");
  if (!recordId) return NextResponse.json({ error: "Source record ID is required." }, { status: 400 });
  const { data: record, error } = await (db as any).from("external_source_records")
    .select("id,source_name,source_record_id,source_url,normalized_record,raw_source_payload,raw_source_payload_text,raw_sha256,source_retrieved_at")
    .eq("id", recordId).eq("organisation_id", membership.organisation_id).maybeSingle();
  if (error || !record) return NextResponse.json({ error: "Source record not found in this workspace." }, { status: 404 });

  const source = extractSourceText(record);
  if (!source.abstract) return NextResponse.json({
    error: "No abstract text is available in the retained source payload.",
    sourceRecordId: record.source_record_id,
    limitations: ["Bibliographic metadata alone cannot support claim extraction.", "Retrieve a source version containing abstract text or attach a full-text source record."]
  }, { status: 422 });

  const sentences = source.abstract.replace(/\s+/g, " ").match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [];
  const candidates = sentences.map((rawSentence: string, index: number) => rawSentence.trim())
    .filter((sentence: string) => sentence.length >= 45 && sentence.length <= 1200 && SIGNAL.test(sentence))
    .slice(0, 30)
    .map((sentence: string, index: number) => ({
      candidateIndex: index + 1,
      sentence,
      suggestedClaimType: classify(sentence),
      extractionMethod: "deterministic_scientific_signal_sentence_filter",
      assessmentStatus: "unassessed",
      evidenceDirection: "not_assessed",
      sourceExcerpt: sentence,
      sourceSentenceOrdinal: sentences.findIndex((x: string) => x.trim() === sentence) + 1
    }));

  const payloadHash = createHash("sha256").update(
    typeof record.raw_source_payload_text === "string"
      ? record.raw_source_payload_text
      : JSON.stringify(record.raw_source_payload ?? record.normalized_record ?? {}),
    "utf8"
  ).digest("hex");

  return NextResponse.json({
    sourceRecord: {
      id: record.id,
      sourceName: record.source_name,
      sourceRecordId: record.source_record_id,
      sourceUrl: record.source_url,
      title: source.title,
      retrievedAt: record.source_retrieved_at ?? null,
      rawPayloadSha256: record.raw_sha256 ?? payloadHash
    },
    extraction: {
      method: "deterministic_scientific_signal_sentence_filter",
      version: "1.0.0",
      candidateCount: candidates.length,
      candidates
    },
    interpretation: "These are sentence-level claim candidates for researcher review, not extracted facts or automatically assessed evidence.",
    limitations: [
      "Sentence filtering is lexical and does not resolve negation, causal direction, study design, population, model system, statistical validity or contradictory context.",
      "No evidence direction or strength is inferred. Every candidate remains unassessed until a researcher links and reviews it.",
      "A sentence may contain multiple claims or depend on context elsewhere in the paper.",
      "Abstract-only extraction may omit methods, limitations, supplementary results and full-text evidence.",
      "The source excerpt is returned verbatim from the retained abstract and is not rewritten."
    ]
  });
}
