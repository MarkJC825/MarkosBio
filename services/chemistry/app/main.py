from __future__ import annotations

import hashlib
import os
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from rdkit import Chem, rdBase, DataStructs
from rdkit.Chem import Crippen, Descriptors, Lipinski, rdFingerprintGenerator, rdMolDescriptors
from rdkit.Chem import AllChem, Draw

app = FastAPI(title="MARKOS BIO Ligand Preparation", version="0.1.0")
TOKEN = os.environ.get("MARKOS_CHEMISTRY_TOKEN", "")
MAX_SMILES = 10000
fingerprints = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=2048)


class LigandRequest(BaseModel):
    smiles: str = Field(min_length=1, max_length=MAX_SMILES)
    generate_3d: bool = True
    include_2d: bool = True
    random_seed: int = Field(default=2026, ge=1, le=2147483647)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "markos-rdkit", "rdkit_version": rdBase.rdkitVersion}


@app.post("/v1/ligands/analyse")
def analyse(payload: LigandRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not TOKEN:
        raise HTTPException(503, "Chemistry service is not configured with an access token.")
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "Unauthorised.")
    submitted = payload.smiles.strip()
    mol = Chem.MolFromSmiles(submitted)
    if mol is None:
        raise HTTPException(422, "RDKit could not parse this SMILES string.")
    canonical = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
    inchi = Chem.MolToInchi(mol)
    inchikey = Chem.MolToInchiKey(mol)
    fp = fingerprints.GetFingerprint(mol)
    bits = list(fp.GetOnBits())
    descriptors = {
        "molecular_formula": rdMolDescriptors.CalcMolFormula(mol),
        "molecular_weight_g_mol": round(Descriptors.MolWt(mol), 4),
        "exact_mass_da": round(Descriptors.ExactMolWt(mol), 5),
        "clogp_rdkit": round(Crippen.MolLogP(mol), 4),
        "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(mol), 3),
        "h_bond_donors": int(Lipinski.NumHDonors(mol)),
        "h_bond_acceptors": int(Lipinski.NumHAcceptors(mol)),
        "rotatable_bonds": int(Lipinski.NumRotatableBonds(mol)),
        "heavy_atoms": int(mol.GetNumHeavyAtoms()),
        "formal_charge": int(Chem.GetFormalCharge(mol)),
        "fraction_csp3": round(rdMolDescriptors.CalcFractionCSP3(mol), 4),
        "rings": int(rdMolDescriptors.CalcNumRings(mol)),
    }
    conformer = None
    conformer_warning = None
    if payload.generate_3d:
        work = Chem.AddHs(mol)
        params = AllChem.ETKDGv3()
        params.randomSeed = payload.random_seed
        status = AllChem.EmbedMolecule(work, params)
        if status == 0:
            forcefield = "MMFF94"
            opt = AllChem.MMFFOptimizeMolecule(work, mmffVariant="MMFF94")
            if opt == -1:
                conformer_warning = "MMFF94 parameters unavailable; geometry was embedded but not force-field optimised."
            conformer = Chem.MolToMolBlock(work)
        else:
            conformer_warning = "RDKit could not generate a 3D conformer for this structure."
    return {
        "status": "analysed",
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "input": {"submitted_smiles": submitted, "sha256": digest(submitted)},
        "identifiers": {"canonical_isomeric_smiles": canonical, "inchi": inchi, "inchikey": inchikey},
        "descriptors": descriptors,
        "fingerprint": {"type": "Morgan/ECFP-like", "radius": 2, "bits": 2048, "on_bits": bits, "on_bit_count": len(bits)},
        "three_dimensional_conformer": {
            "generated": conformer is not None,
            "format": "MolBlock" if conformer else None,
            "mol_block": conformer,
            "random_seed": payload.random_seed if conformer else None,
            "force_field": "MMFF94" if conformer else None,
            "warning": conformer_warning,
        },
        "limitations": [
            "Descriptors and fingerprints are computed from the submitted molecular graph; they do not predict efficacy or safety.",
            "No pH-dependent protonation-state enumeration, tautomer enumeration, salt stripping policy, stereochemical review or medicinal-chemistry curation was performed.",
            "A 3D conformer is not a prepared docking ligand and is not PDBQT. Dedicated preparation and charge assignment are still required.",
            "Lipinski-style descriptors are descriptive heuristics, not a drug-likeness verdict.",
        ],
    }

@app.post("/v1/chemistry/standardise")
def standardise(payload: LigandRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not TOKEN:
        raise HTTPException(503, "Chemistry service is not configured with an access token.")
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "Unauthorised.")
    submitted = payload.smiles.strip()
    mol = Chem.MolFromSmiles(submitted)
    if mol is None:
        raise HTTPException(422, "RDKit could not parse this SMILES string.")
    canonical = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
    formula = rdMolDescriptors.CalcMolFormula(mol)
    try:
        inchi = Chem.MolToInchi(mol)
        inchikey = Chem.MolToInchiKey(mol)
    except Exception:
        inchi, inchikey = None, None
    descriptors = {
        "molecular_weight": round(Descriptors.MolWt(mol), 4),
        "exact_mass": round(Descriptors.ExactMolWt(mol), 5),
        "logp": round(Crippen.MolLogP(mol), 4),
        "tpsa": round(rdMolDescriptors.CalcTPSA(mol), 3),
        "h_bond_donors": int(Lipinski.NumHDonors(mol)),
        "h_bond_acceptors": int(Lipinski.NumHAcceptors(mol)),
        "rotatable_bonds": int(Lipinski.NumRotatableBonds(mol)),
        "heavy_atoms": int(mol.GetNumHeavyAtoms()),
        "formal_charge": int(Chem.GetFormalCharge(mol)),
        "fraction_csp3": round(rdMolDescriptors.CalcFractionCSP3(mol), 4),
        "rings": int(rdMolDescriptors.CalcNumRings(mol)),
    }
    svg = None
    if getattr(payload, "include_2d", False):
        try:
            # Existing UI expects SVG; generate actual SVG with RDKit drawer.
            from rdkit.Chem.Draw import rdMolDraw2D
            drawer = rdMolDraw2D.MolDraw2DSVG(600, 400)
            drawer.DrawMolecule(mol)
            drawer.FinishDrawing()
            svg = drawer.GetDrawingText()
        except Exception:
            svg = None
    return {
        "submitted_smiles": submitted,
        "canonical_isomeric_smiles": canonical,
        "canonical_smiles": Chem.MolToSmiles(mol, canonical=True, isomericSmiles=False),
        "inchi": inchi,
        "inchikey": inchikey,
        "formula": formula,
        "descriptors": descriptors,
        "standardisation": {
            "rdkit_version": rdBase.rdkitVersion,
            "standardisation_pipeline": "RDKit parse, sanitise and canonicalise; no salt/tautomer/protonation transformations",
            "warning": "Canonicalisation does not establish identity, activity, purity or stereochemical correctness."
        },
        "evidence_class": "computed_structure_descriptors",
        "depiction_svg": svg,
    }

class SimilarityCandidate(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=240)
    smiles: str = Field(min_length=1, max_length=MAX_SMILES)


class SimilarityRequest(BaseModel):
    query_smiles: str = Field(min_length=1, max_length=MAX_SMILES)
    candidates: list[SimilarityCandidate] = Field(min_length=1, max_length=500)
    threshold: float = Field(default=0.0, ge=0.0, le=1.0)


@app.post("/v1/ligands/similarity")
def similarity_search(payload: SimilarityRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not TOKEN:
        raise HTTPException(503, "Chemistry service is not configured with an access token.")
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "Unauthorised.")
    query = Chem.MolFromSmiles(payload.query_smiles)
    if query is None:
        raise HTTPException(422, "RDKit could not parse the reference SMILES.")
    query_fp = fingerprints.GetFingerprint(query)
    results = []
    invalid = []
    seen_ids = set()
    for candidate in payload.candidates:
        if candidate.id in seen_ids:
            invalid.append({"id": candidate.id, "reason": "Duplicate candidate ID; skipped."})
            continue
        seen_ids.add(candidate.id)
        mol = Chem.MolFromSmiles(candidate.smiles)
        if mol is None:
            invalid.append({"id": candidate.id, "name": candidate.name, "reason": "Invalid SMILES; skipped."})
            continue
        fp = fingerprints.GetFingerprint(mol)
        score = float(DataStructs.TanimotoSimilarity(query_fp, fp))
        if score >= payload.threshold:
            results.append({
                "id": candidate.id,
                "name": candidate.name,
                "canonical_smiles": Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True),
                "inchikey": Chem.MolToInchiKey(mol),
                "tanimoto_similarity": round(score, 6),
                "fingerprint": "Morgan",
                "radius": 2,
                "bits": 2048,
            })
    results.sort(key=lambda item: (-item["tanimoto_similarity"], item["name"].casefold()))
    return {
        "status": "completed",
        "method": "Morgan fingerprint (radius 2, 2048 bits) with Tanimoto coefficient",
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "query": {
            "submitted_smiles": payload.query_smiles,
            "canonical_isomeric_smiles": Chem.MolToSmiles(query, canonical=True, isomericSmiles=True),
            "inchikey": Chem.MolToInchiKey(query),
            "sha256": digest(payload.query_smiles),
        },
        "candidate_count": len(payload.candidates),
        "valid_candidate_count": len(results) + sum(1 for c in payload.candidates if c.id not in {x["id"] for x in invalid}),
        "invalid_candidates": invalid,
        "threshold": payload.threshold,
        "results": results,
        "interpretation": [
            "Tanimoto similarity measures overlap between the selected molecular fingerprints, not binding affinity or biological activity.",
            "Similarity is sensitive to fingerprint settings, molecular representation, stereochemistry and salt handling.",
            "A high score does not prove shared mechanism, target engagement, safety or efficacy. Review matched structures and test experimentally.",
            "This is a small-registry similarity search, not an exhaustive virtual screen or validated activity-cliff analysis."
        ]
    }


class BatchStructure(BaseModel):
    row_id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=240)
    smiles: str = Field(min_length=1, max_length=MAX_SMILES)


class ExistingIdentity(BaseModel):
    inchikey: str = Field(default="", max_length=64)
    canonical_isomeric_smiles: str = Field(default="", max_length=MAX_SMILES)


class BatchStandardiseRequest(BaseModel):
    structures: list[BatchStructure] = Field(min_length=1, max_length=500)
    existing: list[ExistingIdentity] = Field(default_factory=list, max_length=10000)


@app.post("/v1/ligands/batch-standardise")
def batch_standardise(payload: BatchStandardiseRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not TOKEN:
        raise HTTPException(503, "Chemistry service is not configured with an access token.")
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "Unauthorised.")

    existing_keys = {item.inchikey.strip() for item in payload.existing if item.inchikey.strip()}
    existing_smiles = {item.canonical_isomeric_smiles.strip() for item in payload.existing if item.canonical_isomeric_smiles.strip()}
    seen_keys: dict[str, str] = {}
    seen_smiles: dict[str, str] = {}
    results: list[dict[str, Any]] = []

    for item in payload.structures:
        submitted = item.smiles.strip()
        mol = Chem.MolFromSmiles(submitted)
        if mol is None:
            results.append({
                "row_id": item.row_id, "name": item.name, "submitted_smiles": submitted,
                "status": "invalid", "error": "RDKit could not parse or sanitise this SMILES string."
            })
            continue

        canonical = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
        try:
            inchi = Chem.MolToInchi(mol)
            inchikey = Chem.MolToInchiKey(mol)
        except Exception as exc:
            inchi, inchikey = None, None
            identity_warning = f"InChI generation failed: {type(exc).__name__}"
        else:
            identity_warning = None

        duplicate_of = None
        duplicate_scope = None
        if inchikey and inchikey in existing_keys:
            duplicate_scope = "existing_registry"
        elif canonical in existing_smiles:
            duplicate_scope = "existing_registry"
        elif inchikey and inchikey in seen_keys:
            duplicate_scope = "this_import"
            duplicate_of = seen_keys[inchikey]
        elif canonical in seen_smiles:
            duplicate_scope = "this_import"
            duplicate_of = seen_smiles[canonical]

        if inchikey:
            seen_keys.setdefault(inchikey, item.row_id)
        seen_smiles.setdefault(canonical, item.row_id)

        results.append({
            "row_id": item.row_id,
            "name": item.name,
            "submitted_smiles": submitted,
            "canonical_isomeric_smiles": canonical,
            "canonical_smiles": Chem.MolToSmiles(mol, canonical=True, isomericSmiles=False),
            "inchi": inchi,
            "inchikey": inchikey,
            "formula": rdMolDescriptors.CalcMolFormula(mol),
            "descriptors": {
                "molecular_weight_g_mol": round(Descriptors.MolWt(mol), 4),
                "exact_mass_da": round(Descriptors.ExactMolWt(mol), 5),
                "clogp_rdkit": round(Crippen.MolLogP(mol), 4),
                "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(mol), 3),
                "h_bond_donors": int(Lipinski.NumHDonors(mol)),
                "h_bond_acceptors": int(Lipinski.NumHAcceptors(mol)),
                "rotatable_bonds": int(Lipinski.NumRotatableBonds(mol)),
                "heavy_atoms": int(mol.GetNumHeavyAtoms()),
                "formal_charge": int(Chem.GetFormalCharge(mol)),
                "rings": int(rdMolDescriptors.CalcNumRings(mol)),
            },
            "status": "duplicate" if duplicate_scope else "valid",
            "duplicate_scope": duplicate_scope,
            "duplicate_of_row_id": duplicate_of,
            "identity_warning": identity_warning,
        })

    return {
        "status": "completed",
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "method": "RDKit parse/sanitise, canonical isomeric SMILES, InChI/InChIKey and descriptor calculation",
        "policy": "No salt stripping, tautomer canonicalisation, protonation adjustment or stereochemistry inference is applied.",
        "submitted_count": len(payload.structures),
        "valid_count": sum(1 for row in results if row["status"] in ("valid", "duplicate")),
        "invalid_count": sum(1 for row in results if row["status"] == "invalid"),
        "duplicate_count": sum(1 for row in results if row["status"] == "duplicate"),
        "results": results,
        "limitations": [
            "InChIKey matching is an identity aid, not a substitute for expert structure review.",
            "Different salt, tautomer, protonation and stereochemical representations may require a documented project-specific standardisation policy.",
            "No chemical source verification, purity assessment, activity prediction or safety assessment is performed.",
        ],
    }
