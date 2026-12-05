import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const EXECUTION_ROLES = ["owner", "admin", "principal_investigator", "researcher"];
const MAX_PDB_BYTES = 15 * 1024 * 1024;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sign in before preparing a receptor." }, { status: 401 });
  }

  const { data: membershipRows, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("organisation_id,role")
    .eq("user_id", user.id);
  const memberships = (membershipRows ?? []) as unknown as Array<{ organisation_id: string; role: string }>;
  if (membershipError || !memberships?.length) {
    return NextResponse.json({ error: "An authorised research workspace is required." }, { status: 403 });
  }
  if (memberships.length !== 1) {
    return NextResponse.json({ error: "Select one active research workspace before receptor preparation." }, { status: 409 });
  }
  if (!EXECUTION_ROLES.includes(String(memberships[0].role))) {
    return NextResponse.json({ error: "Your workspace role cannot prepare docking structures." }, { status: 403 });
  }

  let body: { pdb_id?: unknown; chain?: unknown; reference_ligand?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }

  const pdbId = typeof body.pdb_id === "string" ? body.pdb_id.trim().toUpperCase() : "";
  const chain = typeof body.chain === "string" ? body.chain.trim() : "";
  const referenceLigand = typeof body.reference_ligand === "string" ? body.reference_ligand.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{4}$/.test(pdbId)) {
    return NextResponse.json({ error: "Enter a valid four-character PDB accession." }, { status: 400 });
  }
  if (chain.length !== 1) {
    return NextResponse.json({ error: "Select one PDB chain identifier." }, { status: 400 });
  }
  if (referenceLigand && !/^[A-Z0-9]{1,3}$/.test(referenceLigand)) {
    return NextResponse.json({ error: "Reference ligand must be a one-to-three character residue code." }, { status: 400 });
  }

  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;
  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) {
    return NextResponse.json({ error: "The molecular informatics service is not configured." }, { status: 503 });
  }

  try {
    const pdbResponse = await fetch(`https://files.rcsb.org/download/${pdbId}.pdb`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "chemical/x-pdb, text/plain" },
    });
    if (!pdbResponse.ok) {
      return NextResponse.json({ error: `RCSB could not retrieve PDB ${pdbId} (HTTP ${pdbResponse.status}).` }, { status: 422 });
    }
    const pdbText = await pdbResponse.text();
    if (new TextEncoder().encode(pdbText).byteLength > MAX_PDB_BYTES) {
      return NextResponse.json({ error: "The PDB structure exceeds the 15 MB preparation limit." }, { status: 413 });
    }
    if (!pdbText.startsWith("HEADER") && !pdbText.includes("\nATOM  ")) {
      return NextResponse.json({ error: "RCSB did not return a recognised PDB coordinate file." }, { status: 422 });
    }

    const response = await fetch(new URL("/v1/prepare-receptor", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ pdb_id: pdbId, pdb_text: pdbText, chain, reference_ligand: referenceLigand || null }),
      cache: "no-store",
      signal: AbortSignal.timeout(110000),
    });
    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json({ error: "RCSB retrieval or receptor preparation timed out. Check the structure accession and retry." }, { status: 504 });
  }
}
