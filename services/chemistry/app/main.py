from __future__ import annotations

import hashlib
import os
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from rdkit import Chem, rdBase
from rdkit.Chem import Crippen, Descriptors, Lipinski, rdFingerprintGenerator, rdMolDescriptors
from rdkit.Chem import AllChem, Draw

app = FastAPI(title="MARKOS BIO Ligand Preparation", version="0.1.0")
TOKEN = os.environ.get("MARKOS_CHEMISTRY_TOKEN", "")
MAX_SMILES = 10000
fingerprints = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=2048)


class LigandRequest(BaseModel):
    smiles: str = Field(min_length=1, max_length=MAX_SMILES)
    generate_3d: bool = True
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
            svg = Draw.MolToImage(mol, size=(600, 400), kekulize=True)
            import io
            from PIL import Image
            buffer = io.BytesIO()
            svg.save(buffer, format="PNG")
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
