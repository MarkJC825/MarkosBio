import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assessTargetStructureCompatibility, extractPdbSeqres, isEligibleAutomatedReceptorCoverage } from "@/lib/biology/target-structure-compatibility";

export const runtime = "nodejs";
export const maxDuration = 120;

type TargetRow = {
  id: string;
  programme_id: string | null;
  protein_sequence: string | null;
  uniprot_accession: string | null;
  structure_accession: string | null;
  preferred_name: string;
  organism: string;
};
type Candidate = {
  pdb_id: string;
  chain: string;
  identity_percent: number;
  structure_coverage_percent: number;
  target_sequence_coverage_percent: number;
  coordinate_atom_count: number;
  coordinate_residue_count: number;
  resolution_angstrom: number | null;
  experimental_method: string | null;
  reference_ligand_count: number;
  source: "existing_target_structure" | "uniprot_cross_reference" | "sequence_similarity";
};

async function searchRcsb(query: Record<string, unknown>, rows = 20): Promise<string[]> {
  const response = await fetch("https://search.rcsb.org/rcsbsearch/v2/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      query,
      return_type: "polymer_entity",
      request_options: {
        paginate: { start: 0, rows },
        results_content_type: ["experimental"],
        sort: [{ sort_by: "score", direction: "desc" }]
      }
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(18000)
  });
  if (response.status === 204) return [];
  if (!response.ok) throw new Error("RCSB structure search returned HTTP " + response.status + ".");
  const payload = await response.json() as { result_set?: Array<{ identifier?: string }> };
  return [...new Set((payload.result_set || []).map(item => String(item.identifier || "").split("_")[0].toUpperCase()).filter(id => /^[A-Z0-9]{4}$/.test(id)))];
}

async function candidateIds(target: TargetRow): Promise<{ ids: string[]; source: Candidate["source"] }> {
  // Existing PDB IDs and UniProt links are hints, not exclusive sources.
  // Always add sequence-search results so a short linked peptide cannot hide
  // better experimental domain/construct structures.
  const ids: string[] = [];
  let source: Candidate["source"] = "sequence_similarity";
  if (target.structure_accession && /^[A-Z0-9]{4}$/i.test(target.structure_accession.trim())) {
    ids.push(target.structure_accession.trim().toUpperCase());
    source = "existing_target_structure";
  }
  if (target.uniprot_accession) {
    const linked = await searchRcsb({
      type: "terminal", service: "text",
      parameters: {
        attribute: "rcsb_polymer_entity_container_identifiers.reference_sequence_identifiers.database_accession",
        operator: "exact_match", value: target.uniprot_accession.trim()
      }
    });
    if (linked.length && source === "sequence_similarity") source = "uniprot_cross_reference";
    ids.push(...linked);
  }
  if (target.protein_sequence) {
    const matches = await searchRcsb({
      type: "terminal", service: "sequence",
      parameters: {
        evalue_cutoff: 1, identity_cutoff: 0.3, sequence_type: "protein",
        value: target.protein_sequence.replace(/\s/g, "").toUpperCase()
      }
    });
    ids.push(...matches);
  }
  return { ids: [...new Set(ids)], source };
}
async function inspectPdb(pdbId: string, target: TargetRow, source: Candidate["source"]): Promise<Candidate[]> {
  const response = await fetch("https://files.rcsb.org/download/" + pdbId + ".pdb", {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: "chemical/x-pdb, text/plain" }
  });
  if (!response.ok) return [];
  const pdb = await response.text();
  if (pdb.length > 15 * 1024 * 1024 || !pdb.includes("ATOM  ")) return [];
  const chains = [...new Set(pdb.split(/\r?\n/).filter(line => line.startsWith("SEQRES")).map(line => line.slice(11, 12).trim() || " "))];
  const expdta = pdb.split(/\r?\n/).filter(line => line.startsWith("EXPDTA")).map(line => line.slice(10).trim()).join(" ") || null;
  const resolutionLine = pdb.split(/\r?\n/).find(line => line.startsWith("REMARK   2") && line.includes("RESOLUTION."));
  const resolutionMatch = resolutionLine?.match(/RESOLUTION\.\s+([0-9.]+)\s+ANGSTROMS/i);
  const resolution = resolutionMatch ? Number(resolutionMatch[1]) : null;
  const ligandCounts = new Map<string, number>();
  for (const line of pdb.split(/\r?\n/)) {
    if (!line.startsWith("HETATM") || line.length < 54) continue;
    const residue = line.slice(17, 20).trim().toUpperCase();
    if (!residue || ["HOH", "WAT", "DOD", "NDP", "NAP", "FAD", "FMN", "HEM", "MG", "ZN", "CA", "CL", "SO4", "PO4"].includes(residue)) continue;
    ligandCounts.set(residue, (ligandCounts.get(residue) || 0) + 1);
  }
  const output: Candidate[] = [];
  for (const chain of chains) {
    const sequence = extractPdbSeqres(pdb, chain);
    const assessment = assessTargetStructureCompatibility(String(target.protein_sequence || ""), sequence);
    if (!assessment.compatible || assessment.identity_percent !== 100) continue;
    const coordinateAtoms = pdb.split(/\r?\n/).filter(line =>
      line.startsWith("ATOM  ") && line.length >= 54 &&
      (line.slice(21, 22).trim() || " ") === chain &&
      ["ALA","ARG","ASN","ASP","CYS","GLN","GLU","GLY","HIS","ILE","LEU","LYS","MET","PHE","PRO","SER","THR","TRP","TYR","VAL"].includes(line.slice(17, 20).trim().toUpperCase())
    );
    const coordinateResidues = new Set(coordinateAtoms.map(line => line.slice(22, 27).trim()));
    // SEQRES can describe a complete construct even when only a few atoms were
    // resolved. Exclude structures that cannot support receptor preparation.
    if (coordinateAtoms.length < 30 || coordinateResidues.size < 5) continue;
    output.push({
      pdb_id: pdbId,
      chain,
      identity_percent: assessment.identity_percent,
      structure_coverage_percent: assessment.structure_coverage_percent,
      target_sequence_coverage_percent: assessment.target_sequence_coverage_percent,
      coordinate_atom_count: coordinateAtoms.length,
      coordinate_residue_count: coordinateResidues.size,
      resolution_angstrom: resolution,
      experimental_method: expdta,
      reference_ligand_count: [...ligandCounts.values()].filter(count => count >= 3).length,
      source
    });
  }
  return output;
}

export async function POST(request: Request) {
  const db = (await createClient()) as any;
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: membershipError } = await db.from("organisation_memberships")
    .select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "Workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });
  if (!["owner", "admin", "principal_investigator", "researcher"].includes(String(memberships[0].role))) {
    return NextResponse.json({ error: "Your role cannot prepare docking structures." }, { status: 403 });
  }
  let body: { programmeId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Valid JSON is required." }, { status: 400 }); }
  const programmeId = typeof body.programmeId === "string" ? body.programmeId : "";
  if (!/^[0-9a-f-]{36}$/i.test(programmeId)) return NextResponse.json({ error: "Select an active research programme." }, { status: 400 });
  const { data: programme, error: programmeError } = await db.from("programmes").select("id").eq("id", programmeId)
    .eq("organisation_id", memberships[0].organisation_id).maybeSingle();
  if (programmeError || !programme) return NextResponse.json({ error: "Research programme not found in this workspace." }, { status: 404 });
  const { data: targets, error: targetError } = await db.from("targets")
    .select("id,programme_id,protein_sequence,uniprot_accession,structure_accession,preferred_name,organism")
    .eq("organisation_id", memberships[0].organisation_id).eq("programme_id", programmeId).order("preferred_name");
  if (targetError) return NextResponse.json({ error: "Could not load programme targets: " + targetError.message }, { status: 500 });
  if (!targets?.length) return NextResponse.json({ error: "No registered targets belong to this programme." }, { status: 404 });

  const results = await Promise.all((targets as TargetRow[]).map(async target => {
    if (!target.protein_sequence) return { target_id: target.id, target_name: target.preferred_name, status: "blocked", message: "No registered protein sequence; structure search cannot run." };
    try {
      let search = await candidateIds(target);
      let inspected = await Promise.all(search.ids.slice(0, 30).map(id => inspectPdb(id, target, search.source).catch(() => [])));
      let candidates = inspected.flat();
      // Existing PDB cross-references are only search hints. If the accession
      // is unavailable or its chain does not match, fall back to UniProt and
      // then sequence similarity instead of treating the hint as validated.
      if (!candidates.length && search.source !== "sequence_similarity") {
        const fallbackTarget = {
          ...target,
          structure_accession: null,
          uniprot_accession: search.source === "uniprot_cross_reference" ? null : target.uniprot_accession
        };
        search = await candidateIds(fallbackTarget);
        inspected = await Promise.all(search.ids.slice(0, 30).map(id => inspectPdb(id, target, search.source).catch(() => [])));
        candidates = inspected.flat();
      }
      candidates.sort((a, b) => {
        if (a.target_sequence_coverage_percent !== b.target_sequence_coverage_percent) return b.target_sequence_coverage_percent - a.target_sequence_coverage_percent;
        if (a.reference_ligand_count !== b.reference_ligand_count) return b.reference_ligand_count - a.reference_ligand_count;
        if (a.coordinate_residue_count !== b.coordinate_residue_count) return b.coordinate_residue_count - a.coordinate_residue_count;
        if (a.resolution_angstrom == null) return 1;
        if (b.resolution_angstrom == null) return -1;
        return a.resolution_angstrom - b.resolution_angstrom;
      });
      if (!candidates.length) return { target_id: target.id, target_name: target.preferred_name, status: "no_compatible_structure", message: "RCSB candidates were found, but none had an exact sequence match with enough resolved standard-protein coordinates for receptor preparation. No accession was attached.", candidates: [] };
      const eligibleCandidates = candidates.filter(candidate => isEligibleAutomatedReceptorCoverage(candidate.target_sequence_coverage_percent));
      if (!eligibleCandidates.length) return {
        target_id: target.id, target_name: target.preferred_name, status: "no_suitable_structure",
        message: "Exact sequence matches were found, but all represent less than 20% of the registered full target. These may be short domain/peptide constructs; they are retained for review but are not attached or prepared as whole-target docking receptors. Register a biologically defined domain target if one is intended.",
        candidates: candidates.slice(0, 10)
      };
      const selected = eligibleCandidates[0];
      const { error: updateError } = await db.from("targets").update({ structure_accession: selected.pdb_id })
        .eq("id", target.id).eq("organisation_id", memberships[0].organisation_id);
      if (updateError) return { target_id: target.id, target_name: target.preferred_name, status: "persistence_failed", message: "A compatible structure was found, but the accession could not be saved: " + updateError.message, candidates };
      return { target_id: target.id, target_name: target.preferred_name, status: "structure_resolved", selected, candidates: candidates.slice(0, 10), message: "A sequence-compatible experimental structure above the minimum full-target coverage floor was found and its accession saved. Domain relevance, construct integrity and pocket review are still required." };
    } catch (error) {
      return { target_id: target.id, target_name: target.preferred_name, status: "search_failed", message: error instanceof Error ? error.message : "RCSB structure search failed.", candidates: [] };
    }
  }));
  return NextResponse.json({ programme_id: programmeId, total_targets: targets.length, results });
}
