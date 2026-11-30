import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const STANDARD = "ACDEFGHIKLMNPQRSTVWY";
const ACCEPTED = new Set([...STANDARD, "X"]);

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }

  const raw = typeof body === "object" && body !== null && "sequence" in body
    ? String((body as { sequence: unknown }).sequence ?? "") : "";
  if (!raw.trim()) return NextResponse.json({ error: "Paste a protein sequence in FASTA or plain-text format." }, { status: 400 });
  if (raw.length > 200000) return NextResponse.json({ error: "Sequence input exceeds the 200,000-character limit." }, { status: 413 });

  const lines = raw.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const headers = lines.filter(line => line.startsWith(">"));
  if (headers.length > 1) return NextResponse.json({ error: "Submit one protein sequence at a time. Multiple FASTA records are not supported in this validator." }, { status: 422 });
  const sequence = lines.filter(line => !line.startsWith(">")).join("").replace(/\s/g, "").toUpperCase();
  if (!sequence) return NextResponse.json({ error: "No amino-acid sequence was found after the FASTA header." }, { status: 422 });

  const invalid = [...new Set([...sequence].filter(residue => !ACCEPTED.has(residue)))];
  if (invalid.length) return NextResponse.json({
    error: "Sequence contains unsupported characters.",
    invalidCharacters: invalid,
    acceptedResidues: "ACDEFGHIKLMNPQRSTVWY and X (unknown/ambiguous residue)"
  }, { status: 422 });

  const composition: Record<string, number> = {};
  for (const residue of STANDARD) composition[residue] = 0;
  for (const residue of sequence) composition[residue] = (composition[residue] ?? 0) + 1;
  const length = sequence.length;
  return NextResponse.json({
    valid: true,
    header: headers[0]?.slice(1) ?? null,
    sequence,
    length,
    ambiguousResidues: composition.X ?? 0,
    composition,
    sha256: createHash("sha256").update(sequence, "utf8").digest("hex"),
    validation: "Alphabet and formatting check only. This does not establish sequence identity, biological activity, structure, or target validity.",
    method: "single-sequence-basic-aa-alphabet-v1"
  });
}
