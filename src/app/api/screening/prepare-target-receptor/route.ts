import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { assessTargetStructureCompatibility, extractPdbSeqres } from "@/lib/biology/target-structure-compatibility";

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
  const { data: target, error } = await db.from("targets").select("id,organisation_id,protein_sequence,uniprot_accession,structure_accession,preferred_name,organism").eq("id", targetId).eq("organisation_id", memberships[0].organisation_id).maybeSingle();
  if (error || !target || !target.protein_sequence) return NextResponse.json({ error: "Target or its validated protein sequence was not found in this workspace." }, { status: 404 });

  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;
  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) return NextResponse.json({ error: "The receptor-preparation service is not configured." }, { status: 503 });
  try {
    // Prefer an already attached experimental structure. If none is attached,
    // resolve candidate PDB entries from the target's UniProt cross-reference.
    let pdbCandidates: string[] = [];
    const attached = String(target.structure_accession || "").trim().toUpperCase();
    if (/^[A-Z0-9]{4}$/.test(attached)) {
      pdbCandidates = [attached];
    } else if (target.uniprot_accession) {
      const accession = String(target.uniprot_accession).split("-")[0].toUpperCase();
      const mappingResponse = await fetch("https://www.ebi.ac.uk/pdbe/graph-api/mappings/best_structures/" + encodeURIComponent(accession), {
        headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20000)
      });
      if (mappingResponse.ok) {
        const mapping = await mappingResponse.json() as Record<string, any>;
        const mapped = mapping[accession] || mapping[String(target.uniprot_accession)] || [];
        if (Array.isArray(mapped)) {
          pdbCandidates = [...new Set(mapped.map((row:any)=>String(row.pdb_id || row.entry_id || "").toUpperCase()).filter((value:string)=>/^[A-Z0-9]{4}$/.test(value)))].slice(0, 20);
        }
      }
    }
    if (!pdbCandidates.length) return NextResponse.json({ error: "No experimental PDB candidates were found for this target's UniProt accession. No structure was attached and docking remains blocked. You can review AlphaFold models separately, but they are not experimental structures." }, { status: 404 });

    const evaluated: Array<{pdbId:string;pdbText:string;chain:string;sequence:string;assessment:ReturnType<typeof assessTargetStructureCompatibility>}> = [];
    const rejected: Array<{pdbId:string;reason:string}> = [];
    for (const candidate of pdbCandidates) {
      const response = await fetch(`https://files.rcsb.org/download/${candidate}.pdb`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!response.ok) { rejected.push({pdbId:candidate,reason:"RCSB PDB file unavailable"}); continue; }
      const pdbText = await response.text();
      if (new TextEncoder().encode(pdbText).byteLength > 15 * 1024 * 1024) { rejected.push({pdbId:candidate,reason:"Structure exceeds 15 MB"}); continue; }
      const chains = [...new Set(pdbText.split(/\r?\n/).filter(line => line.startsWith("SEQRES")).map(line => line.slice(11,12).trim() || " "))];
      for (const chain of chains) {
        const sequence = extractPdbSeqres(pdbText, chain);
        const assessment = assessTargetStructureCompatibility(String(target.protein_sequence), sequence);
        if (assessment.compatible) evaluated.push({pdbId:candidate,pdbText,chain,sequence,assessment});
      }
      if (!chains.length) rejected.push({pdbId:candidate,reason:"No SEQRES polymer chains available for sequence verification"});
    }
    evaluated.sort((a,b) => b.assessment.structure_coverage_percent-a.assessment.structure_coverage_percent || b.assessment.identity_percent-a.assessment.identity_percent);
    if (!evaluated.length) return NextResponse.json({ error: "No retrieved PDB chain passed target-sequence compatibility. Receptor preparation was blocked.", candidates_checked: pdbCandidates.length, rejected_candidates: rejected }, { status: 409 });
    const chosenStructure = evaluated[0];
    const pdbId = chosenStructure.pdbId;
    const pdbText = chosenStructure.pdbText;
    const chosen = { chain: chosenStructure.chain, sequence: chosenStructure.sequence, assessment: chosenStructure.assessment };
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
    const manifest = {
      schema: "markos-target-receptor-v1",
      source: { provider: "RCSB PDB", accession: pdbId, resolution_method: attached ? "previously_attached_accession" : "PDBe UniProt cross-reference with sequence verification", candidate_count: pdbCandidates.length, sha256: createHash("sha256").update(pdbText, "utf8").digest("hex") },
      selected_chain: chosen.chain, target_sequence_compatibility: chosen.assessment,
      preparation: { engine: prepared.preparation_engine || "Meeko", atom_count: prepared.atom_count, residue_count: prepared.residue_count },
      pocket: { ...pocketProvenance, box_size_angstrom: [20,20,20], requires_scientific_review: true },
      receptor_sha256: receptorHash, prepared_at: new Date().toISOString(), warnings: prepared.warnings || []
    };
    const saved = await db.from("targets").update({ structure_accession: pdbId, prepared_receptor_storage_path: storagePath, prepared_receptor_sha256: receptorHash, prepared_receptor_manifest: manifest }).eq("id", target.id).eq("organisation_id", memberships[0].organisation_id);
    if (saved.error) return NextResponse.json({ error: "Receptor file was stored but target provenance could not be updated: " + saved.error.message }, { status: 502 });
    return NextResponse.json({
      status: "prepared", target_id: target.id, pdb_id: pdbId, chain: chosen.chain,
      compatibility: chosen.assessment, reference_ligand: reference ? reference[0] : null, center, size: [20,20,20], pocket: pocketProvenance,
      receptor_pdbqt: prepared.receptor_pdbqt, receptor_sha256: receptorHash, storage_path: storagePath, provenance: manifest,
      preparation_engine: prepared.preparation_engine, atom_count: prepared.atom_count, residue_count: prepared.residue_count,
      warnings: [...(prepared.warnings || []), "The docking grid uses a 20 Å search box. Pocket selection and grid dimensions require scientific review; fpocket ranking is not proof of ligand binding."]
    });
  } catch {
    return NextResponse.json({ error: "Automatic target receptor preparation timed out or the preparation service was unavailable." }, { status: 504 });
  }
}
