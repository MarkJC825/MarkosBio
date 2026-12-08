import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assessTargetStructureCompatibility, extractPdbSeqres } from "@/lib/biology/target-structure-compatibility";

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

  let body: { pdb_id?: unknown; chain?: unknown; reference_ligand?: unknown; query_compound_name?: unknown; target_id?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }

  const pdbId = typeof body.pdb_id === "string" ? body.pdb_id.trim().toUpperCase() : "";
  const chain = typeof body.chain === "string" ? body.chain.trim() : "";
  const referenceLigand = typeof body.reference_ligand === "string" ? body.reference_ligand.trim().toUpperCase() : "";
  const targetId = typeof body.target_id === "string" ? body.target_id : "";
  if (!/^[A-Z0-9]{4}$/.test(pdbId)) {
    return NextResponse.json({ error: "Enter a valid four-character PDB accession." }, { status: 400 });
  }
  if (chain.length !== 1) {
    return NextResponse.json({ error: "Select one PDB chain identifier." }, { status: 400 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(targetId)) return NextResponse.json({ error: "Select a saved biological target. Structure preparation requires a registered target sequence." }, { status: 400 });
  if (referenceLigand && !/^[A-Z0-9]{1,3}$/.test(referenceLigand)) {
    return NextResponse.json({ error: "Reference ligand must be a one-to-three character residue code." }, { status: 400 });
  }

  const { data: target, error: targetError } = await supabase.from("targets").select("id,protein_sequence,uniprot_accession,preferred_name,organism").eq("id", targetId).eq("organisation_id", memberships[0].organisation_id).maybeSingle();
  const targetRow = target as unknown as { id:string; protein_sequence:string|null; uniprot_accession:string|null; preferred_name:string; organism:string } | null;
  if (targetError || !targetRow || !targetRow.protein_sequence) return NextResponse.json({ error: "The selected target has no saved protein sequence. Save and validate its sequence before preparing a structure." }, { status: 409 });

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
    const structureSequence = extractPdbSeqres(pdbText, chain);
    const compatibility = assessTargetStructureCompatibility(String(targetRow.protein_sequence), structureSequence);
    if (!compatibility.compatible) {
      return NextResponse.json({ error: compatibility.message, target_structure_compatibility: compatibility, docking_submitted: false }, { status: 409 });
    }
    if (new TextEncoder().encode(pdbText).byteLength > MAX_PDB_BYTES) {
      return NextResponse.json({ error: "The PDB structure exceeds the 15 MB preparation limit." }, { status: 413 });
    }
    if (!pdbText.startsWith("HEADER") && !pdbText.includes("\nATOM  ")) {
      return NextResponse.json({ error: "RCSB did not return a recognised PDB coordinate file." }, { status: 422 });
    }

    const pdbLines = pdbText.split(/\r?\n/);
    const header = pdbLines.find(line => line.startsWith("HEADER"))?.slice(10).trim() ?? null;
    const expdta = pdbLines.filter(line => line.startsWith("EXPDTA")).map(line => line.slice(10).trim()).join(" ");
    const resolutionLine = pdbLines.find(line => line.startsWith("REMARK   2") && line.includes("RESOLUTION."));
    const resolutionMatch = resolutionLine?.match(/RESOLUTION\.\s+([0-9.]+)\s+ANGSTROMS/i);
    const missingResidues = pdbLines.filter(line => line.startsWith("REMARK 465") && line.length > 15).map(line => line.slice(10).trim()).filter(Boolean);
    const heteroCounts = new Map<string, number>();
    for (const line of pdbLines) {
      if (!line.startsWith("HETATM") || line.length < 54) continue;
      const residue = line.slice(17, 20).trim().toUpperCase();
      if (!residue || ["HOH", "WAT", "DOD"].includes(residue)) continue;
      heteroCounts.set(residue, (heteroCounts.get(residue) ?? 0) + 1);
    }
    const heteroResidues = Array.from(heteroCounts, ([residue_name, atom_count]) => ({ residue_name, atom_count }));
    const ligandNames: Record<string, string> = { WRA: "WR99210" };
    const compoundName = typeof body.query_compound_name === "string" ? body.query_compound_name.trim() : "";
    const coCrystallized = heteroResidues.filter(item => item.atom_count >= 3);
    const ligandLike = coCrystallized.filter(item => !["NDP", "NAP", "FAD", "FMN", "HEM", "MG", "ZN", "CA", "CL", "SO4", "PO4", "UMP"].includes(item.residue_name));
    const mismatch = ligandLike.length > 0 && compoundName && !ligandLike.some(item => {
      const name = (ligandNames[item.residue_name] ?? item.residue_name).toLowerCase();
      return compoundName.toLowerCase().includes(name) || name.includes(compoundName.toLowerCase());
    });
    const structureSuitability = {
      pdb_id: pdbId, header, experimental_method: expdta || null,
      resolution_angstrom: resolutionMatch ? Number(resolutionMatch[1]) : null,
      missing_residues: missingResidues, hetero_residues: heteroResidues,
      co_crystallized_ligands: ligandLike.map(item => ({ ...item, common_name: ligandNames[item.residue_name] ?? null })),
      cofactors: coCrystallized.filter(item => ["NDP", "NAP", "FAD", "FMN", "HEM"].includes(item.residue_name)).map(item => ({ ...item, common_name: item.residue_name === "NDP" ? "NADPH" : null })),
      reference_substrates: coCrystallized.filter(item => item.residue_name === "UMP").map(item => ({ ...item, common_name: "dUMP" })),

      query_compound_name: compoundName || null,
      warning: mismatch ? "PDB " + pdbId + " is co-crystallized with reference ligand/inhibitor " + ligandLike.map(item => item.residue_name + (ligandNames[item.residue_name] ? " (" + ligandNames[item.residue_name] + ")" : "")).join(", ") + " and may contain cofactors " + coCrystallized.filter(item => ["NDP", "NAP", "FAD", "FMN", "HEM"].includes(item.residue_name)).map(item => item.residue_name).join(", ") + ", not " + compoundName + ". Verify binding-site residue compatibility before docking." : null
    };

    const response = await fetch(new URL("/v1/prepare-receptor", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ pdb_id: pdbId, pdb_text: pdbText, chain, reference_ligand: referenceLigand || null }),
      cache: "no-store",
      signal: AbortSignal.timeout(110000),
    });
    const payload = await response.json();
    if (!response.ok) return NextResponse.json(payload, { status: response.status });
    return NextResponse.json({ ...payload, structure_suitability: structureSuitability, target_structure_compatibility: compatibility }, { status: response.status });
  } catch {
    return NextResponse.json({ error: "RCSB retrieval or receptor preparation timed out. Check the structure accession and retry." }, { status: 504 });
  }
}
