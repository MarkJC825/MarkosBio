import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { assessTargetStructureCompatibility, extractPdbSeqres, isEligibleAutomatedReceptorCoverage } from "@/lib/biology/target-structure-compatibility";

export const runtime = "nodejs";
export const maxDuration = 120;

const COFACTORS = new Set(["NDP","NAP","FAD","FMN","HEM","MG","ZN","CA","CL","SO4","PO4","HOH","WAT","DOD"]);
const EXECUTION_ROLES = new Set(["owner","admin","principal_investigator","researcher"]);

export async function POST(request: Request) {
  const db = (await createClient()) as any;
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: memberships, error: membershipError } = await db.from("organisation_memberships").select("organisation_id,role").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "Workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });
  if (!EXECUTION_ROLES.has(String(memberships[0].role))) return NextResponse.json({ error: "Insufficient workspace role." }, { status: 403 });

  let body: { targetId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Valid JSON is required." }, { status: 400 }); }
  const targetId = typeof body.targetId === "string" ? body.targetId : "";
  if (!/^[0-9a-f-]{36}$/i.test(targetId)) return NextResponse.json({ error: "A saved target is required." }, { status: 400 });
  const { data: target, error } = await db.from("targets").select("id,organisation_id,protein_sequence,structure_accession,preferred_name,organism").eq("id", targetId).eq("organisation_id", memberships[0].organisation_id).maybeSingle();
  if (error || !target || !target.protein_sequence) return NextResponse.json({ error: "Target or its validated protein sequence was not found in this workspace." }, { status: 404 });
  const pdbId = String(target.structure_accession || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(pdbId)) return NextResponse.json({ error: "The selected target has no supported four-character RCSB PDB accession. Attach a validated experimental structure first." }, { status: 422 });

  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;
  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) return NextResponse.json({ error: "The receptor-preparation service is not configured." }, { status: 503 });
  try {
    const response = await fetch(`https://files.rcsb.org/download/${pdbId}.pdb`, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!response.ok) return NextResponse.json({ error: `RCSB could not retrieve ${pdbId}.` }, { status: 422 });
    const pdbText = await response.text();
    if (new TextEncoder().encode(pdbText).byteLength > 15 * 1024 * 1024) return NextResponse.json({ error: "Structure exceeds the preparation size limit." }, { status: 413 });
    const chains = [...new Set(pdbText.split(/\r?\n/).filter(line => line.startsWith("SEQRES")).map(line => line.slice(11,12).trim() || " "))];
    const compatible = chains.map(chain => ({ chain, sequence: extractPdbSeqres(pdbText, chain) }))
      .map(item => ({ ...item, assessment: assessTargetStructureCompatibility(String(target.protein_sequence), item.sequence) }))
      .filter(item => item.assessment.compatible)
      .sort((a,b) => b.sequence.length - a.sequence.length);
    const eligible = compatible.filter(item => isEligibleAutomatedReceptorCoverage(item.assessment.target_sequence_coverage_percent));
    if (!eligible.length) return NextResponse.json({ error: "Receptor preparation blocked: the matching structure represents less than 20% of the registered full target. Short fragments may be reviewed separately, but cannot be promoted as whole-target docking receptors. Register a biologically defined domain target if this fragment is intentionally being studied.", chains: chains.map(chain => ({ chain, assessment: assessTargetStructureCompatibility(String(target.protein_sequence), extractPdbSeqres(pdbText, chain)) })) }, { status: 409 });
    const chosen = eligible[0];
    const solventNames = new Set(["HOH", "WAT", "DOD"]);
    const heteroComponents = new Map<string, { residue_name: string; residue_number: string; atom_count: number; center: number[] }>();
    for (const line of pdbText.split(/\r?\n/)) {
      if (!line.startsWith("HETATM") || line.length < 54 || (line.slice(21,22).trim() || " ") !== chosen.chain) continue;
      const residueName = line.slice(17,20).trim().toUpperCase();
      if (!residueName || solventNames.has(residueName)) continue;
      const residueNumber = line.slice(22,27).trim();
      const key = residueName + ":" + residueNumber;
      const xyz = [Number(line.slice(30,38)), Number(line.slice(38,46)), Number(line.slice(46,54))];
      if (xyz.some(value => !Number.isFinite(value))) continue;
      const current = heteroComponents.get(key) || { residue_name: residueName, residue_number: residueNumber, atom_count: 0, center: [0,0,0] };
      current.atom_count += 1;
      current.center = current.center.map((sum, index) => sum + xyz[index]);
      heteroComponents.set(key, current);
    }
    const heteroComponentReview = [...heteroComponents.values()].map(component => ({
      ...component,
      center: component.center.map(value => Number((value / component.atom_count).toFixed(3))),
      classification_hint: COFACTORS.has(component.residue_name) ? "cofactor_or_ion_review" : "bound_component_review"
    }));
    const ligandAtoms = new Map<string, Array<[number,number,number]>>();
    for (const line of pdbText.split(/\r?\n/)) {
      if (!line.startsWith("HETATM") || line.length < 54 || (line.slice(21,22).trim() || " ") !== chosen.chain) continue;
      const residue = line.slice(17,20).trim().toUpperCase();
      if (!residue || COFACTORS.has(residue)) continue;
      const key = residue + ":" + line.slice(22,27).trim();
      const xyz: [number,number,number] = [Number(line.slice(30,38)),Number(line.slice(38,46)),Number(line.slice(46,54))];
      if (xyz.some(n => !Number.isFinite(n))) continue;
      const atoms = ligandAtoms.get(key) || [];
      atoms.push(xyz); ligandAtoms.set(key, atoms);
    }
    const reference = [...ligandAtoms.entries()].filter(([,atoms]) => atoms.length >= 3)
      .sort((a,b) => b[1].length-a[1].length)[0];
    let center: number[];
    let pocketProvenance: Record<string, unknown>;
    if (reference) {
      center = [0,1,2].map(axis => Number((reference[1].reduce((sum,xyz)=>sum+xyz[axis],0)/reference[1].length).toFixed(3)));
      pocketProvenance = { method: "co-crystallised ligand centroid", ligand: reference[0], center_angstrom: center, ranking: "experimental ligand coordinates" };
    } else {
      const pocketResponse = await fetch(new URL("/v1/detect-pockets", upstream), {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ pdb_id: pdbId, pdb_text: pdbText, chain: chosen.chain }),
        cache: "no-store", signal: AbortSignal.timeout(125000)
      });
      const pocketResult = await pocketResponse.json();
      if (!pocketResponse.ok || !Array.isArray(pocketResult.pockets) || !pocketResult.pockets.length)
        return NextResponse.json({ error: pocketResult.detail || pocketResult.error || "No validated binding pocket could be detected. Docking is blocked.", pdb_id: pdbId, selected_chain: chosen.chain }, { status: 422 });
      const topPocket = pocketResult.pockets[0];
      if (!Array.isArray(topPocket.center) || topPocket.center.length !== 3 || !topPocket.center.every(Number.isFinite))
        return NextResponse.json({ error: "Pocket detector returned invalid coordinates. Docking is blocked." }, { status: 502 });
      center = topPocket.center;
      pocketProvenance = { method: "fpocket", version: pocketResult.version, selected_pocket_id: topPocket.pocket_id, pocket_atom_count: topPocket.atom_count, center_angstrom: center, ranking: "fpocket output order", requires_review: true };
    }
    const prep = await fetch(new URL("/v1/prepare-receptor", upstream), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ pdb_id: pdbId, pdb_text: pdbText, chain: chosen.chain, reference_ligand: reference ? reference[0].split(":")[0] : undefined }),
      cache: "no-store", signal: AbortSignal.timeout(100000)
    });
    const prepared = await prep.json();
    if (!prep.ok) return NextResponse.json(prepared, { status: prep.status });
    if (typeof prepared.receptor_pdbqt !== "string" || !prepared.receptor_pdbqt.includes("ATOM")) return NextResponse.json({ error: "Preparation service returned no validated receptor PDBQT." }, { status: 502 });
    const receptorHash = createHash("sha256").update(prepared.receptor_pdbqt, "utf8").digest("hex");
    const storagePath = memberships[0].organisation_id + "/targets/" + target.id + "/receptors/" + receptorHash + ".pdbqt";
    const upload = await db.storage.from("scientific-artifacts").upload(storagePath, prepared.receptor_pdbqt, { contentType: "chemical/x-pdbqt", upsert: true });
    if (upload.error) return NextResponse.json({ error: "Prepared receptor could not be persisted to private scientific storage: " + upload.error.message }, { status: 502 });
    const resolutionLine = pdbText.split(/\r?\n/).find(line => line.startsWith("REMARK   2") && line.includes("RESOLUTION."));
    const resolutionMatch = resolutionLine?.match(/RESOLUTION\.\s+([0-9.]+)\s+ANGSTROMS/i);
    const resolutionAngstrom = resolutionMatch ? Number(resolutionMatch[1]) : null;
    const experimentalMethod = pdbText.split(/\r?\n/).filter(line => line.startsWith("EXPDTA")).map(line => line.slice(10).trim()).join(" ") || null;
    const manifest = {
      schema: "markos-target-receptor-v1",
      source: { provider: "RCSB PDB", accession: pdbId, sha256: createHash("sha256").update(pdbText, "utf8").digest("hex") },
      selected_chain: chosen.chain, target_sequence_compatibility: chosen.assessment,
      experimental_structure: { resolution_angstrom: resolutionAngstrom, method: experimentalMethod, hetero_components: heteroComponentReview },
      preparation: { engine: prepared.preparation_engine || "Meeko", atom_count: prepared.atom_count, residue_count: prepared.residue_count },
      pocket: { ...pocketProvenance, box_size_angstrom: [20,20,20], requires_scientific_review: true },
      receptor_sha256: receptorHash, prepared_at: new Date().toISOString(), warnings: prepared.warnings || []
    };
    const saved = await db.from("targets").update({ prepared_receptor_storage_path: storagePath, prepared_receptor_sha256: receptorHash, prepared_receptor_manifest: manifest }).eq("id", target.id).eq("organisation_id", memberships[0].organisation_id);
    if (saved.error) return NextResponse.json({ error: "Receptor file was stored but target provenance could not be updated: " + saved.error.message }, { status: 502 });
    return NextResponse.json({
      status: "prepared", target_id: target.id, pdb_id: pdbId, chain: chosen.chain,
      compatibility: chosen.assessment, structure_metadata: { resolution_angstrom: resolutionAngstrom, experimental_method: experimentalMethod, hetero_components: heteroComponentReview }, reference_ligand: reference ? reference[0] : null, center, size: [20,20,20], pocket: pocketProvenance,
      receptor_pdbqt: prepared.receptor_pdbqt, receptor_sha256: receptorHash, storage_path: storagePath, provenance: manifest,
      preparation_engine: prepared.preparation_engine, atom_count: prepared.atom_count, residue_count: prepared.residue_count,
      warnings: [...(prepared.warnings || []), ...(heteroComponentReview.length ? ["Non-solvent HETATM components were excluded from the prepared receptor and require identity/functional review: " + heteroComponentReview.map(item => item.residue_name + " (" + item.atom_count + " atoms)").join(", ") + "."] : ["No non-solvent HETATM components were present on the selected chain; verify whether this target requires a cofactor, metal or partner absent from this structure."]), "The docking grid uses a 20 Å search box. Pocket selection and grid dimensions require scientific review; fpocket ranking is not proof of ligand binding."]
    });
  } catch {
    return NextResponse.json({ error: "Automatic target receptor preparation timed out or the preparation service was unavailable." }, { status: 504 });
  }
}
