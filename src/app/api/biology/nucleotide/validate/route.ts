import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
const IUPAC = new Set("ACGTURYSWKMBDHVN".split(""));

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const raw = typeof body === "object" && body !== null && "sequence" in body
    ? String((body as { sequence: unknown }).sequence ?? "") : "";
  if (!raw.trim()) return NextResponse.json({ error: "Paste a nucleotide sequence in FASTA or plain-text format." }, { status: 400 });
  if (raw.length > 2_000_000) return NextResponse.json({ error: "Nucleotide input exceeds the 2,000,000-character limit." }, { status: 413 });
  const lines = raw.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const headers = lines.filter(line => line.startsWith(">"));
  if (headers.length > 1) return NextResponse.json({ error: "Submit one nucleotide sequence at a time. Multiple FASTA records are not supported." }, { status: 422 });
  const sequence = lines.filter(line => !line.startsWith(">")).join("").replace(/\s/g, "").toUpperCase();
  if (!sequence) return NextResponse.json({ error: "No nucleotide sequence was found after the FASTA header." }, { status: 422 });
  const invalid = [...new Set([...sequence].filter(base => !IUPAC.has(base)))];
  if (invalid.length) return NextResponse.json({ error: "Sequence contains unsupported nucleotide symbols.", invalidSymbols: invalid, acceptedAlphabet: "ACGTURYSWKMBDHVN (IUPAC DNA/RNA ambiguity alphabet)" }, { status: 422 });
  const composition: Record<string, number> = {};
  for (const base of "ACGTURYSWKMBDHVN") composition[base] = 0;
  for (const base of sequence) composition[base] = (composition[base] ?? 0) + 1;
  const gcCount = composition.G + composition.C;
  const canonicalCount = composition.A + composition.C + composition.G + composition.T + composition.U;
  return NextResponse.json({
    valid: true, header: headers[0]?.slice(1) ?? null, sequence, length: sequence.length,
    composition, ambiguousSymbols: sequence.length - canonicalCount,
    gcPercent: canonicalCount ? Number((gcCount / canonicalCount * 100).toFixed(2)) : null,
    containsUracil: composition.U > 0, containsThymine: composition.T > 0,
    sha256: createHash("sha256").update(sequence, "utf8").digest("hex"),
    validation: "IUPAC alphabet, single-record FASTA formatting and composition checks only. This does not establish organism identity, assembly completeness, variant correctness or biological function.",
    method: "single-nucleotide-sequence-iupac-v1"
  });
}
