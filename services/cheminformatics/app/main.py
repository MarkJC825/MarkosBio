from __future__ import annotations

import hashlib
import os
import secrets
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from rdkit import Chem, DataStructs, rdBase
from rdkit.Chem import Crippen, Descriptors, Lipinski, rdMolDescriptors
from rdkit.Chem import AllChem, Draw

APP_VERSION = "0.1.0"
MAX_SMILES_LENGTH = 10000
MAX_BATCH = 250

app = FastAPI(
    title="MARKOS BIO Cheminformatics Service",
    version=APP_VERSION,
    description=(
        "Deterministic molecular parsing, standardisation, descriptors, "
        "depiction and similarity calculations. Outputs are computational "
        "representations, not evidence of efficacy, safety or novelty."
    ),
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "Authorization"],
    )


def verify_service_token(authorization: str | None = Header(default=None)) -> None:
    configured = os.getenv("CHEMISTRY_SERVICE_TOKEN")
    if not configured:
        raise HTTPException(status_code=503, detail="Cheminformatics service authentication is not configured")
    expected = f"Bearer {configured}"
    if not authorization or not secrets.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing service credentials")


class StructureInput(BaseModel):
    smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    include_2d: bool = False

    @field_validator("smiles")
    @classmethod
    def trim_smiles(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("SMILES cannot be blank")
        return value


class BatchInput(BaseModel):
    smiles: list[str] = Field(min_length=1, max_length=MAX_BATCH)


class SimilarityInput(BaseModel):
    query_smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    reference_smiles: list[str] = Field(min_length=1, max_length=MAX_BATCH)
    radius: int = Field(default=2, ge=1, le=4)
    n_bits: int = Field(default=2048, ge=256, le=8192)


def parse_molecule(smiles: str):
    if not smiles or len(smiles) > MAX_SMILES_LENGTH:
        raise HTTPException(status_code=422, detail="SMILES is empty or exceeds the length limit")
    mol = Chem.MolFromSmiles(smiles, sanitize=True)
    if mol is None:
        raise HTTPException(status_code=422, detail="RDKit could not parse and sanitise this SMILES")
    return mol


def structure_record(smiles: str, include_2d: bool = False) -> dict:
    mol = parse_molecule(smiles)
    canonical = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
    non_isomeric = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=False)
    inchi = Chem.MolToInchi(mol)
    inchikey = Chem.InchiToInchiKey(inchi) if inchi else None
    formula = rdMolDescriptors.CalcMolFormula(mol)
    result = {
        "submitted_smiles": smiles,
        "canonical_isomeric_smiles": canonical,
        "canonical_smiles": non_isomeric,
        "inchi": inchi or None,
        "inchikey": inchikey,
        "formula": formula,
        "descriptors": {
            "molecular_weight": round(Descriptors.MolWt(mol), 5),
            "exact_molecular_weight": round(Descriptors.ExactMolWt(mol), 6),
            "heavy_atom_count": int(mol.GetNumHeavyAtoms()),
            "formal_charge": int(Chem.GetFormalCharge(mol)),
            "h_bond_donors": int(Lipinski.NumHDonors(mol)),
            "h_bond_acceptors": int(Lipinski.NumHAcceptors(mol)),
            "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(mol), 4),
            "logp_wildman_crippen": round(Crippen.MolLogP(mol), 4),
            "rotatable_bonds": int(Lipinski.NumRotatableBonds(mol)),
            "fraction_csp3": round(rdMolDescriptors.CalcFractionCSP3(mol), 4),
            "rings": int(rdMolDescriptors.CalcNumRings(mol)),
        },
        "standardisation": {
            "method": "RDKit sanitisation and canonical SMILES serialisation",
            "rdkit_version": rdBase.rdkitVersion,
            "standardisation_pipeline": "basic-v1",
            "warning": (
                "No salt stripping, tautomer canonicalisation, charge normalisation, "
                "or parent-compound selection has been applied."
            ),
        },
        "input_sha256": hashlib.sha256(smiles.encode("utf-8")).hexdigest(),
        "evidence_class": "computational_representation_only",
    }
    if include_2d:
        from rdkit.Chem import rdDepictor
        rdDepictor.Compute2DCoords(mol)
        drawer = Draw.rdMolDraw2D.MolDraw2DSVG(520, 360)
        drawer.DrawMolecule(mol)
        drawer.FinishDrawing()
        result["depiction_svg"] = drawer.GetDrawingText()
    return result


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "markos-bio-cheminformatics",
        "service_version": APP_VERSION,
        "rdkit_version": rdBase.rdkitVersion,
    }


@app.post("/v1/chemistry/standardise")
def standardise(payload: StructureInput, _: None = Depends(verify_service_token)):
    return structure_record(payload.smiles, payload.include_2d)


@app.post("/v1/chemistry/descriptors")
def descriptors(payload: StructureInput, _: None = Depends(verify_service_token)):
    record = structure_record(payload.smiles, include_2d=False)
    return {
        "canonical_isomeric_smiles": record["canonical_isomeric_smiles"],
        "inchikey": record["inchikey"],
        "formula": record["formula"],
        "descriptors": record["descriptors"],
        "rdkit_version": rdBase.rdkitVersion,
        "evidence_class": record["evidence_class"],
    }


@app.post("/v1/chemistry/batch")
def batch(payload: BatchInput, _: None = Depends(verify_service_token)):
    results = []
    for index, smiles in enumerate(payload.smiles):
        try:
            results.append({"index": index, "ok": True, "result": structure_record(smiles)})
        except HTTPException as exc:
            results.append({"index": index, "ok": False, "error": exc.detail})
    return {"count": len(results), "results": results, "rdkit_version": rdBase.rdkitVersion}


@app.post("/v1/chemistry/similarity")
def similarity(payload: SimilarityInput, _: None = Depends(verify_service_token)):
    query = parse_molecule(payload.query_smiles)
    query_fp = AllChem.GetMorganGenerator(
        radius=payload.radius, fpSize=payload.n_bits
    ).GetFingerprint(query)
    generator = AllChem.GetMorganGenerator(
        radius=payload.radius, fpSize=payload.n_bits
    )
    results = []
    for index, smiles in enumerate(payload.reference_smiles):
        try:
            mol = parse_molecule(smiles)
            fingerprint = generator.GetFingerprint(mol)
            score = DataStructs.TanimotoSimilarity(query_fp, fingerprint)
            results.append({
                "index": index,
                "submitted_smiles": smiles,
                "canonical_isomeric_smiles": Chem.MolToSmiles(
                    mol, canonical=True, isomericSmiles=True
                ),
                "tanimoto_similarity": round(float(score), 6),
            })
        except HTTPException as exc:
            results.append({"index": index, "submitted_smiles": smiles, "error": exc.detail})
    results.sort(key=lambda item: item.get("tanimoto_similarity", -1), reverse=True)
    return {
        "fingerprint": {
            "type": "Morgan",
            "radius": payload.radius,
            "bits": payload.n_bits,
            "rdkit_version": rdBase.rdkitVersion,
        },
        "interpretation": (
            "Structural similarity only. A Tanimoto score does not establish "
            "shared biological activity, target engagement, safety or novelty."
        ),
        "results": results,
    }
