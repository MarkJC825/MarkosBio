import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;
const ESMFOLD_ENDPOINT = "https://api.esmatlas.com/foldSequence/v1/pdb/";
const ALLOWED_AA = /^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to run protein structure prediction." }, { status: 401 });
  const { data: memberships, error: membershipError } = await supabase.from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "An authorised MARKOS BIO research workspace is required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active research workspace before continuing." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const sequence = typeof body === "object" && body !== null && "sequence" in body
    ? String((body as { sequence: unknown }).sequence ?? "").replace(/^>[^\n]*\n/gm, "").replace(/\s+/g, "").toUpperCase()
    : "";
  if (!sequence || !ALLOWED_AA.test(sequence)) return NextResponse.json({ error: "Enter a valid amino-acid sequence using standard or supported ambiguous residue codes." }, { status: 422 });
  if (sequence.length > 400) return NextResponse.json({ error: "The public ESMFold endpoint is limited here to sequences of 400 amino acids. Split domains only when biologically justified." }, { status: 413 });
  if (sequence.length < 10) return NextResponse.json({ error: "Sequence is too short for this structure-prediction workflow." }, { status: 422 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);
  try {
    const response = await fetch(ESMFOLD_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain", "Accept": "text/plain" }, body: sequence, cache: "no-store", signal: controller.signal });
    const pdb = await response.text();
    if (!response.ok) return NextResponse.json({ error: `ESMFold inference service returned HTTP ${response.status}. Try a shorter sequence or retry later.` }, { status: 502 });
    if (!pdb.startsWith("HEADER") && !pdb.includes("\nATOM  ") && !pdb.startsWith("ATOM  ")) return NextResponse.json({ error: "The inference service did not return a valid PDB coordinate model." }, { status: 502 });
    const atomLines = pdb.split(/\r?\n/).filter(line => line.startsWith("ATOM  ") && line.length >= 66);
    const residueConfidence = new Map<string, number>();
    for (const line of atomLines) {
      const value = Number(line.slice(60, 66).trim());
      if (Number.isFinite(value)) residueConfidence.set(line.slice(21, 27), value);
    }
    const confidence = [...residueConfidence.values()];
    const residues = new Set(atomLines.map(line => line.slice(21, 27)));
    const meanPlddt = confidence.length ? Number((confidence.reduce((sum, value) => sum + value, 0) / confidence.length).toFixed(2)) : null;
    return NextResponse.json({ model: "ESMFold", source: "ESM Atlas public inference API", sourceUrl: ESMFOLD_ENDPOINT, sequenceLength: sequence.length, residueCount: residues.size, meanPlddt, sequenceSha256: createHash("sha256").update(sequence).digest("hex"), pdb, warnings: ["This is a computationally predicted monomer structure, not an experimental structure.", "pLDDT is a local confidence estimate, not proof of biological function or correct oligomeric state.", "The public endpoint is rate-limited and may be unavailable; no dedicated GPU is provisioned by MARKOS BIO."] });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    return NextResponse.json({ error: timedOut ? "ESMFold inference exceeded the 55-second request window. Try a shorter sequence." : "Could not reach the public ESMFold inference service." }, { status: timedOut ? 504 : 502 });
  } finally { clearTimeout(timeout); }
}
