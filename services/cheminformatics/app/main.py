from __future__ import annotations

import hashlib
import os
import secrets
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from rdkit import Chem, DataStructs, rdBase
from meeko import MoleculePreparation, PDBQTWriterLegacy
from rdkit.Chem import (
    AllChem,
    Crippen,
    Descriptors,
    Draw,
    Lipinski,
    rdFingerprintGenerator,
    rdMolDescriptors,
    rdDepictor,
)
from rdkit.Chem.Draw import rdMolDraw2D

APP_VERSION = "0.2.0"
STANDARDISATION_PIPELINE = "rdkit-basic-v1"
MAX_SMILES_LENGTH = 10_000
MAX_BATCH = 500
MAX_REGISTRY_IDENTITIES = 10_000
DEFAULT_FINGERPRINT_RADIUS = 2
DEFAULT_FINGERPRINT_BITS = 2048

app = FastAPI(
    title="MARKOS BIO Molecular Informatics Service",
    version=APP_VERSION,
    description=(
        "Single authoritative RDKit service for molecular standardisation, "
        "descriptors, identifiers, fingerprints, similarity, batch imports "
        "and reproducible ligand conformer generation. Computed outputs are "
        "not evidence of efficacy, safety, novelty or experimental validation."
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
        raise HTTPException(
            status_code=503,
            detail="Molecular informatics service authentication is not configured.",
        )
    expected = f"Bearer {configured}"
    if not authorization or not secrets.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing service credentials.")


def sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def parse_molecule(smiles: str) -> Chem.Mol:
    value = smiles.strip() if isinstance(smiles, str) else ""
    if not value or len(value) > MAX_SMILES_LENGTH:
        raise HTTPException(
            status_code=422,
            detail="SMILES is empty or exceeds the configured length limit.",
        )
    molecule = Chem.MolFromSmiles(value, sanitize=True)
    if molecule is None:
        raise HTTPException(
            status_code=422,
            detail="RDKit could not parse and sanitise this SMILES representation.",
        )
    return molecule


def molecular_identifiers(molecule: Chem.Mol) -> dict[str, str | None]:
    canonical_isomeric = Chem.MolToSmiles(
        molecule, canonical=True, isomericSmiles=True
    )
    canonical = Chem.MolToSmiles(
        molecule, canonical=True, isomericSmiles=False
    )
    try:
        inchi = Chem.MolToInchi(molecule) or None
        inchikey = Chem.InchiToInchiKey(inchi) if inchi else None
    except Exception:
        inchi, inchikey = None, None
    return {
        "canonical_isomeric_smiles": canonical_isomeric,
        "canonical_smiles": canonical,
        "inchi": inchi,
        "inchikey": inchikey,
    }


def molecular_descriptors(molecule: Chem.Mol) -> dict[str, float | int]:
    return {
        "molecular_weight": round(Descriptors.MolWt(molecule), 5),
        "exact_molecular_weight": round(Descriptors.ExactMolWt(molecule), 6),
        "heavy_atom_count": int(molecule.GetNumHeavyAtoms()),
        "formal_charge": int(Chem.GetFormalCharge(molecule)),
        "h_bond_donors": int(Lipinski.NumHDonors(molecule)),
        "h_bond_acceptors": int(Lipinski.NumHAcceptors(molecule)),
        "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(molecule), 4),
        "logp_wildman_crippen": round(Crippen.MolLogP(molecule), 4),
        "rotatable_bonds": int(Lipinski.NumRotatableBonds(molecule)),
        "fraction_csp3": round(rdMolDescriptors.CalcFractionCSP3(molecule), 4),
        "rings": int(rdMolDescriptors.CalcNumRings(molecule)),
    }


def structure_record(smiles: str, include_2d: bool = False) -> dict[str, Any]:
    submitted = smiles.strip()
    molecule = parse_molecule(submitted)
    identifiers = molecular_identifiers(molecule)
    descriptors = molecular_descriptors(molecule)
    violations = sum([
        descriptors["molecular_weight"] > 500,
        descriptors["h_bond_donors"] > 5,
        descriptors["h_bond_acceptors"] > 10,
        descriptors["logp_wildman_crippen"] > 5,
    ])
    result: dict[str, Any] = {
        "submitted_smiles": submitted,
        **identifiers,
        "formula": rdMolDescriptors.CalcMolFormula(molecule),
        "descriptors": descriptors,
        "lipinski_rule_of_five": {
            "passes": violations <= 1,
            "violations": violations,
            "status": "pass" if violations <= 1 else "does_not_pass",
            "criteria": {"molecular_weight_max": 500, "h_bond_donors_max": 5, "h_bond_acceptors_max": 10, "logp_max": 5},
            "interpretation": "Heuristic drug-likeness filter, not a prediction of oral bioavailability, efficacy or safety."
        },
        "standardisation": {
            "method": "RDKit sanitisation and canonical SMILES serialisation",
            "rdkit_version": rdBase.rdkitVersion,
            "standardisation_pipeline": STANDARDISATION_PIPELINE,
            "warning": (
                "No salt stripping, tautomer canonicalisation, charge normalisation, "
                "protonation-state enumeration or parent-compound selection has been applied."
            ),
        },
        "input_sha256": sha256_text(submitted),
        "service_version": APP_VERSION,
        "evidence_class": "computational_representation_only",
    }
    if include_2d:
        from rdkit.Chem import rdDepictor
        rdDepictor.Compute2DCoords(molecule)
        drawer = Draw.rdMolDraw2D.MolDraw2DSVG(600, 400)
        drawer.DrawMolecule(molecule)
        drawer.FinishDrawing()
        result["depiction_svg"] = drawer.GetDrawingText()
    return result


class StructureInput(BaseModel):
    smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    include_2d: bool = False

    @field_validator("smiles")
    @classmethod
    def trim_smiles(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("SMILES cannot be blank.")
        return value


class BatchInput(BaseModel):
    smiles: list[str] = Field(min_length=1, max_length=MAX_BATCH)


class SimilarityInput(BaseModel):
    query_smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    reference_smiles: list[str] = Field(min_length=1, max_length=MAX_BATCH)
    radius: int = Field(default=DEFAULT_FINGERPRINT_RADIUS, ge=1, le=4)
    n_bits: int = Field(default=DEFAULT_FINGERPRINT_BITS, ge=256, le=8192)


class LigandAnalysisInput(BaseModel):
    smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    generate_3d: bool = True
    include_2d: bool = True
    random_seed: int = Field(default=2026, ge=1, le=2_147_483_647)

    @field_validator("smiles")
    @classmethod
    def trim_smiles(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("SMILES cannot be blank.")
        return value


class SimilarityCandidate(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=240)
    smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)


class RegistrySimilarityInput(BaseModel):
    query_smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)
    candidates: list[SimilarityCandidate] = Field(min_length=1, max_length=MAX_BATCH)
    threshold: float = Field(default=0.0, ge=0.0, le=1.0)


class BatchStructure(BaseModel):
    row_id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=240)
    smiles: str = Field(min_length=1, max_length=MAX_SMILES_LENGTH)


class ExistingIdentity(BaseModel):
    inchikey: str = Field(default="", max_length=64)
    canonical_isomeric_smiles: str = Field(default="", max_length=MAX_SMILES_LENGTH)


class BatchStandardiseInput(BaseModel):
    structures: list[BatchStructure] = Field(min_length=1, max_length=MAX_BATCH)
    existing: list[ExistingIdentity] = Field(
        default_factory=list, max_length=MAX_REGISTRY_IDENTITIES
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "markos-bio-molecular-informatics",
        "service_version": APP_VERSION,
        "rdkit_version": rdBase.rdkitVersion,
        "standardisation_pipeline": STANDARDISATION_PIPELINE,
    }


@app.post("/v1/chemistry/standardise")
def standardise(
    payload: StructureInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    return structure_record(payload.smiles, payload.include_2d)


@app.post("/v1/chemistry/descriptors")
def descriptors(
    payload: StructureInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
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
def batch(
    payload: BatchInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    results = []
    for index, smiles in enumerate(payload.smiles):
        try:
            results.append({
                "index": index,
                "ok": True,
                "result": structure_record(smiles),
            })
        except HTTPException as exc:
            results.append({"index": index, "ok": False, "error": exc.detail})
    return {
        "count": len(results),
        "results": results,
        "rdkit_version": rdBase.rdkitVersion,
    }


@app.post("/v1/chemistry/similarity")
def similarity(
    payload: SimilarityInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    query = parse_molecule(payload.query_smiles)
    generator = rdFingerprintGenerator.GetMorganGenerator(
        radius=payload.radius, fpSize=payload.n_bits
    )
    query_fingerprint = generator.GetFingerprint(query)
    results = []
    for index, smiles in enumerate(payload.reference_smiles):
        try:
            molecule = parse_molecule(smiles)
            fingerprint = generator.GetFingerprint(molecule)
            score = DataStructs.TanimotoSimilarity(query_fingerprint, fingerprint)
            results.append({
                "index": index,
                "submitted_smiles": smiles,
                "canonical_isomeric_smiles": Chem.MolToSmiles(
                    molecule, canonical=True, isomericSmiles=True
                ),
                "tanimoto_similarity": round(float(score), 6),
            })
        except HTTPException as exc:
            results.append({
                "index": index,
                "submitted_smiles": smiles,
                "error": exc.detail,
            })
    results.sort(
        key=lambda item: item.get("tanimoto_similarity", -1), reverse=True
    )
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


@app.post("/v1/ligands/analyse")
def analyse_ligand(
    payload: LigandAnalysisInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    molecule = parse_molecule(payload.smiles)
    identifiers = molecular_identifiers(molecule)
    fingerprint_generator = rdFingerprintGenerator.GetMorganGenerator(
        radius=DEFAULT_FINGERPRINT_RADIUS,
        fpSize=DEFAULT_FINGERPRINT_BITS,
    )
    fingerprint = fingerprint_generator.GetFingerprint(molecule)
    descriptor_values = molecular_descriptors(molecule)

    depiction_molecule = Chem.Mol(molecule)
    rdDepictor.Compute2DCoords(depiction_molecule)
    drawer = rdMolDraw2D.MolDraw2DSVG(320, 220)
    draw_options = drawer.drawOptions()
    draw_options.bondLineWidth = 1.6
    draw_options.clearBackground = False
    drawer.DrawMolecule(depiction_molecule)
    drawer.FinishDrawing()
    svg_2d = drawer.GetDrawingText()

    conformer_block = None
    conformer_warning = None
    force_field = None
    ligand_pdbqt = None
    pdbqt_warning = None
    if payload.generate_3d:
        hydrogenated = Chem.AddHs(molecule)
        parameters = AllChem.ETKDGv3()
        parameters.randomSeed = payload.random_seed
        embed_status = AllChem.EmbedMolecule(hydrogenated, parameters)
        if embed_status == 0:
            if AllChem.MMFFHasAllMoleculeParams(hydrogenated):
                optimisation_status = AllChem.MMFFOptimizeMolecule(
                    hydrogenated, mmffVariant="MMFF94"
                )
                force_field = "MMFF94"
                if optimisation_status != 0:
                    conformer_warning = (
                        "A 3D conformer was generated, but MMFF94 optimisation "
                        "did not converge within the configured iteration limit."
                    )
            else:
                conformer_warning = (
                    "A 3D conformer was generated, but MMFF94 parameters were "
                    "unavailable; the geometry was not force-field optimised."
                )
            conformer_block = Chem.MolToMolBlock(hydrogenated)
            try:
                prepared = MoleculePreparation().prepare(hydrogenated)
                if not prepared:
                    raise ValueError("Meeko produced no prepared ligand setup.")
                pdbqt_text, is_ok, error_message = PDBQTWriterLegacy.write_string(prepared[0])
                if not is_ok or not pdbqt_text:
                    raise ValueError(str(error_message or "Meeko could not serialise PDBQT."))
                ligand_pdbqt = pdbqt_text
            except Exception as exc:
                pdbqt_warning = ("RDKit generated a conformer, but Meeko could not produce PDBQT: " + type(exc).__name__ + ". Review the ligand chemistry and preparation.")
        else:
            conformer_warning = "RDKit could not generate a 3D conformer for this structure."

    return {
        "status": "analysed",
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "input": {
            "submitted_smiles": payload.smiles,
            "sha256": sha256_text(payload.smiles),
        },
        "identifiers": identifiers,
        "svg_2d": svg_2d,
        "descriptors": {
            "molecular_formula": rdMolDescriptors.CalcMolFormula(molecule),
            "molecular_weight_g_mol": round(Descriptors.MolWt(molecule), 4),
            "exact_mass_da": round(Descriptors.ExactMolWt(molecule), 5),
            "clogp_rdkit": round(Crippen.MolLogP(molecule), 4),
            "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(molecule), 3),
            "h_bond_donors": int(Lipinski.NumHDonors(molecule)),
            "h_bond_acceptors": int(Lipinski.NumHAcceptors(molecule)),
            "rotatable_bonds": int(Lipinski.NumRotatableBonds(molecule)),
            "heavy_atoms": int(molecule.GetNumHeavyAtoms()),
            "formal_charge": int(Chem.GetFormalCharge(molecule)),
            "fraction_csp3": round(rdMolDescriptors.CalcFractionCSP3(molecule), 4),
            "rings": int(rdMolDescriptors.CalcNumRings(molecule)),
        },
        "fingerprint": {
            "type": "Morgan",
            "radius": DEFAULT_FINGERPRINT_RADIUS,
            "bits": DEFAULT_FINGERPRINT_BITS,
            "on_bits": list(fingerprint.GetOnBits()),
            "on_bit_count": int(fingerprint.GetNumOnBits()),
        },
        "three_dimensional_conformer": {
            "generated": conformer_block is not None,
            "format": "MolBlock" if conformer_block else None,
            "mol_block": conformer_block,
            "random_seed": payload.random_seed if conformer_block else None,
            "force_field": force_field,
            "warning": conformer_warning,
        },
        "docking_preparation": {
            "pdbqt_generated": ligand_pdbqt is not None,
            "pdbqt_format": "AutoDock PDBQT" if ligand_pdbqt else None,
            "pdbqt": ligand_pdbqt,
            "preparation_engine": "Meeko" if ligand_pdbqt else None,
            "preparation_warning": pdbqt_warning,
            "random_seed": payload.random_seed if ligand_pdbqt else None,
        },
        "limitations": [
            "Descriptors and fingerprints are calculated from the submitted molecular graph; they do not predict efficacy or safety.",
            "No pH-dependent protonation-state enumeration, tautomer enumeration, salt stripping, stereochemical review or medicinal-chemistry curation was performed.",
            "PDBQT generation uses Meeko atom typing and partial-charge preparation from the submitted molecular graph; receptor preparation, protonation review, tautomer selection and binding-site definition remain researcher responsibilities.",
            "Lipinski-style descriptors are descriptive heuristics, not a drug-likeness verdict.",
        ],
    }


@app.post("/v1/ligands/similarity")
def registry_similarity(
    payload: RegistrySimilarityInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    query = parse_molecule(payload.query_smiles)
    generator = rdFingerprintGenerator.GetMorganGenerator(
        radius=DEFAULT_FINGERPRINT_RADIUS,
        fpSize=DEFAULT_FINGERPRINT_BITS,
    )
    query_fingerprint = generator.GetFingerprint(query)
    results: list[dict[str, Any]] = []
    invalid: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    valid_candidate_count = 0

    for candidate in payload.candidates:
        if candidate.id in seen_ids:
            invalid.append({
                "id": candidate.id,
                "reason": "Duplicate candidate ID; skipped.",
            })
            continue
        seen_ids.add(candidate.id)
        try:
            molecule = parse_molecule(candidate.smiles)
        except HTTPException as exc:
            invalid.append({
                "id": candidate.id,
                "name": candidate.name,
                "reason": str(exc.detail),
            })
            continue

        valid_candidate_count += 1
        fingerprint = generator.GetFingerprint(molecule)
        score = float(DataStructs.TanimotoSimilarity(
            query_fingerprint, fingerprint
        ))
        if score >= payload.threshold:
            identifiers = molecular_identifiers(molecule)
            results.append({
                "id": candidate.id,
                "name": candidate.name,
                "canonical_smiles": identifiers["canonical_isomeric_smiles"],
                "inchikey": identifiers["inchikey"],
                "tanimoto_similarity": round(score, 6),
                "fingerprint": "Morgan",
                "radius": DEFAULT_FINGERPRINT_RADIUS,
                "bits": DEFAULT_FINGERPRINT_BITS,
            })

    results.sort(
        key=lambda item: (-item["tanimoto_similarity"], item["name"].casefold())
    )
    return {
        "status": "completed",
        "method": (
            "Morgan fingerprint (radius 2, 2048 bits) with Tanimoto coefficient"
        ),
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "query": {
            "submitted_smiles": payload.query_smiles,
            "canonical_isomeric_smiles": Chem.MolToSmiles(
                query, canonical=True, isomericSmiles=True
            ),
            "inchikey": molecular_identifiers(query)["inchikey"],
            "sha256": sha256_text(payload.query_smiles),
        },
        "candidate_count": len(payload.candidates),
        "valid_candidate_count": valid_candidate_count,
        "invalid_candidates": invalid,
        "threshold": payload.threshold,
        "results": results,
        "interpretation": [
            "Tanimoto similarity measures overlap between selected molecular fingerprints, not binding affinity or biological activity.",
            "Similarity is sensitive to fingerprint settings, molecular representation, stereochemistry and salt handling.",
            "A high score does not prove shared mechanism, target engagement, safety or efficacy. Review matched structures and test experimentally.",
            "This registry comparison is not an exhaustive virtual screen or a validated activity-cliff analysis.",
        ],
    }


@app.post("/v1/ligands/batch-standardise")
def batch_standardise(
    payload: BatchStandardiseInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    existing_keys = {
        item.inchikey.strip()
        for item in payload.existing
        if item.inchikey.strip()
    }
    existing_smiles = {
        item.canonical_isomeric_smiles.strip()
        for item in payload.existing
        if item.canonical_isomeric_smiles.strip()
    }
    seen_keys: dict[str, str] = {}
    seen_smiles: dict[str, str] = {}
    results: list[dict[str, Any]] = []

    for item in payload.structures:
        submitted = item.smiles.strip()
        try:
            molecule = parse_molecule(submitted)
        except HTTPException as exc:
            results.append({
                "row_id": item.row_id,
                "name": item.name,
                "submitted_smiles": submitted,
                "status": "invalid",
                "error": str(exc.detail),
            })
            continue

        identifiers = molecular_identifiers(molecule)
        canonical = identifiers["canonical_isomeric_smiles"]
        inchikey = identifiers["inchikey"]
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
            **identifiers,
            "formula": rdMolDescriptors.CalcMolFormula(molecule),
            "descriptors": {
                "molecular_weight_g_mol": round(Descriptors.MolWt(molecule), 4),
                "exact_mass_da": round(Descriptors.ExactMolWt(molecule), 5),
                "clogp_rdkit": round(Crippen.MolLogP(molecule), 4),
                "tpsa_angstrom2": round(rdMolDescriptors.CalcTPSA(molecule), 3),
                "h_bond_donors": int(Lipinski.NumHDonors(molecule)),
                "h_bond_acceptors": int(Lipinski.NumHAcceptors(molecule)),
                "rotatable_bonds": int(Lipinski.NumRotatableBonds(molecule)),
                "heavy_atoms": int(molecule.GetNumHeavyAtoms()),
                "formal_charge": int(Chem.GetFormalCharge(molecule)),
                "rings": int(rdMolDescriptors.CalcNumRings(molecule)),
            },
            "status": "duplicate" if duplicate_scope else "valid",
            "duplicate_scope": duplicate_scope,
            "duplicate_of_row_id": duplicate_of,
            "identity_warning": (
                "InChIKey generation was unavailable; canonical SMILES was used "
                "as the available duplicate comparison."
                if not inchikey else None
            ),
            "fingerprint": {
                "type": "Morgan",
                "radius": DEFAULT_FINGERPRINT_RADIUS,
                "bits": DEFAULT_FINGERPRINT_BITS,
                "on_bits": list(rdFingerprintGenerator.GetMorganGenerator(
                    radius=DEFAULT_FINGERPRINT_RADIUS,
                    fpSize=DEFAULT_FINGERPRINT_BITS,
                ).GetFingerprint(molecule).GetOnBits()),
            },
        })

    valid_count = sum(row["status"] in ("valid", "duplicate") for row in results)
    invalid_count = sum(row["status"] == "invalid" for row in results)
    duplicate_count = sum(row["status"] == "duplicate" for row in results)
    return {
        "status": "completed",
        "software": {"name": "RDKit", "version": rdBase.rdkitVersion},
        "service_version": APP_VERSION,
        "method": (
            "RDKit parse/sanitise, canonical isomeric SMILES, InChI/InChIKey "
            "and molecular descriptor calculation"
        ),
        "policy": (
            "No salt stripping, tautomer canonicalisation, protonation adjustment "
            "or stereochemistry inference is applied."
        ),
        "submitted_count": len(payload.structures),
        "valid_count": valid_count,
        "invalid_count": invalid_count,
        "duplicate_count": duplicate_count,
        "results": results,
        "limitations": [
            "InChIKey matching is an identity aid, not a substitute for expert structure review.",
            "Different salt, tautomer, protonation and stereochemical representations may require a documented project-specific standardisation policy.",
            "No chemical source verification, purity assessment, activity prediction or safety assessment is performed.",
        ],
    }


class SDFBatchInput(BaseModel):
    sdf_text: str = Field(min_length=1, max_length=20_000_000)

@app.post("/v1/chemistry/sdf-to-smiles")
def sdf_to_smiles(
    payload: SDFBatchInput,
    _: None = Depends(verify_service_token),
) -> dict[str, Any]:
    import io
    supplier = Chem.ForwardSDMolSupplier(
        io.BytesIO(payload.sdf_text.encode("utf-8")),
        sanitize=True,
        removeHs=True,
        strictParsing=False,
    )
    structures = []
    invalid = []
    for index, molecule in enumerate(supplier):
        if molecule is None:
            invalid.append({"row_id": str(index + 1), "error": "RDKit could not parse or sanitise this SDF record."})
            continue
        name = molecule.GetProp("_Name") if molecule.HasProp("_Name") else f"Ligand {index + 1}"
        structures.append({
            "row_id": str(index + 1),
            "name": name[:240] or f"Ligand {index + 1}",
            "smiles": Chem.MolToSmiles(molecule, canonical=True, isomericSmiles=True),
        })
    return {
        "format": "SDF",
        "record_count": len(structures) + len(invalid),
        "valid_record_count": len(structures),
        "invalid_records": invalid,
        "structures": structures,
        "rdkit_version": rdBase.rdkitVersion,
        "limitations": ["SDF sanitisation and SMILES conversion do not establish chemical identity, purity, biological activity or safety."]
    }

from .docking import create_docking_router

app.include_router(create_docking_router(verify_service_token))
