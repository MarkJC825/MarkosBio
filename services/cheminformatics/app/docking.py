from __future__ import annotations

import hashlib
import re
import tempfile
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from vina import Vina

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_BOX_EDGE = 40.0
MAX_EXHAUSTIVENESS = 64
MAX_MODES = 20
MAX_RUNTIME_SECONDS = 240

import shutil
import subprocess

MAX_PDB_BYTES = 15 * 1024 * 1024
STANDARD_AMINO_ACIDS = {
    "ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS",
    "ILE", "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP",
    "TYR", "VAL",
}


class ReceptorPreparationRequest(BaseModel):
    pdb_id: str = Field(min_length=4, max_length=4)
    pdb_text: str = Field(min_length=100, max_length=MAX_PDB_BYTES)
    chain: str = Field(default="A", min_length=1, max_length=1)
    reference_ligand: str | None = Field(default=None, min_length=1, max_length=3)

    @field_validator("pdb_id")
    @classmethod
    def validate_pdb_id(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z0-9]{4}", value):
            raise ValueError("PDB accession must contain exactly four letters or digits.")
        return value

    @field_validator("chain")
    @classmethod
    def validate_chain(cls, value: str) -> str:
        value = value.strip()
        if len(value) != 1:
            raise ValueError("Select one PDB chain identifier.")
        return value


def _fpocket_invocation(executable: str, pdb_path: Path, working_directory: Path) -> tuple[list[str], dict[str, Any]]:
    return (
        [executable, "-f", str(pdb_path)],
        {"cwd": str(working_directory), "capture_output": True, "text": True, "timeout": 120, "check": False},
    )


def _fpocket_pocket_files(working_directory: Path) -> list[Path]:
    # fpocket versions may differ in how they nest the <stem>_out directory.
    return sorted(working_directory.rglob("pocket*_atm.pdb"))


def _select_chain_atom_records(lines: list[str], chain: str) -> tuple[list[str], set[tuple[str, str, str]], int]:
    # Resolve alternate locations per atom deterministically. Blank altloc atoms
    # are shared by conformers and take precedence; otherwise choose the record
    # with the highest occupancy, then A, then lexical altloc as tie-breakers.
    chosen: dict[tuple[str, str, str, str, str], tuple[tuple[float, float, int, str], str]] = {}
    residues: set[tuple[str, str, str]] = set()
    removed_alternates = 0
    for line in lines:
        if not line.startswith("ATOM  ") or len(line) < 54 or line[21:22].strip() != chain:
            continue
        residue_name = line[17:20].strip().upper()
        if residue_name not in STANDARD_AMINO_ACIDS:
            continue
        residue_key = (line[21:22], line[22:26].strip(), line[26:27].strip())
        atom_name = line[12:16].strip()
        altloc = line[16:17].strip()
        try:
            occupancy = float(line[54:60].strip() or "0") if len(line) >= 60 else 0.0
        except ValueError:
            occupancy = 0.0
        rank = (1.0 if not altloc else 0.0, occupancy, 1 if altloc == "A" else 0, altloc)
        key = (*residue_key, atom_name, line[76:78].strip() if len(line) >= 78 else "")
        previous = chosen.get(key)
        if previous is None or rank > previous[0]:
            if previous is not None:
                removed_alternates += 1
            # Clear the alternate-location column for an unambiguous input file.
            normalised = line[:16] + " " + line[17:]
            chosen[key] = (rank, normalised)
        else:
            removed_alternates += 1
        residues.add(residue_key)
    # Dict insertion order preserves the original coordinate-file atom order.
    records = [entry[1] for entry in chosen.values()]
    return records, residues, removed_alternates


def _prepare_receptor_from_pdb(payload: ReceptorPreparationRequest) -> dict[str, Any]:
    raw = payload.pdb_text
    if len(raw.encode("utf-8")) > MAX_PDB_BYTES:
        raise HTTPException(413, "The downloaded PDB structure exceeds the 15 MB preparation limit.")
    lines = raw.splitlines()
    selected_atoms, residues, removed_alternates = _select_chain_atom_records(lines, payload.chain)
    selected_records = list(selected_atoms)
    ter = next((line for line in lines if line.startswith("TER") and line[21:22].strip() == payload.chain), None)
    if ter:
        selected_records.append(ter)
    if len(selected_atoms) < 30 or len(residues) < 5:
        raise HTTPException(
            422,
            f"PDB {payload.pdb_id} chain {payload.chain} does not contain enough standard protein atoms for receptor preparation.",
        )

    hetero_groups: dict[tuple[str, str, str], list[tuple[float, float, float]]] = {}
    excluded_solvent = {"HOH", "WAT", "DOD"}
    for line in lines:
        if not line.startswith("HETATM") or len(line) < 54 or line[21:22].strip() != payload.chain:
            continue
        residue_name = line[17:20].strip().upper()
        if not residue_name or residue_name in excluded_solvent:
            continue
        key = (residue_name, line[22:26].strip(), line[26:27].strip())
        try:
            xyz = (float(line[30:38]), float(line[38:46]), float(line[46:54]))
        except ValueError:
            continue
        hetero_groups.setdefault(key, []).append(xyz)

    reference_ligands = []
    for (residue_name, residue_number, insertion_code), coordinates in hetero_groups.items():
        if len(coordinates) < 3:
            continue
        count = len(coordinates)
        centroid = [round(sum(atom[i] for atom in coordinates) / count, 3) for i in range(3)]
        reference_ligands.append({
            "residue_name": residue_name,
            "residue_number": residue_number + insertion_code,
            "atom_count": count,
            "center": centroid,
        })

    center = None
    reference_ligand = payload.reference_ligand
    if reference_ligand:
        selected = next((item for item in reference_ligands if item["residue_name"] == reference_ligand.upper()), None)
        if selected:
            center = selected["center"]

    executable = shutil.which("mk_prepare_receptor.py")
    if not executable:
        raise HTTPException(503, "Meeko receptor preparation is unavailable in the chemistry service image.")
    try:
        with tempfile.TemporaryDirectory(prefix="markos-receptor-") as directory:
            root = Path(directory)
            pdb_path = root / "selected_chain.pdb"
            output_path = root / "receptor.pdbqt"
            pdb_path.write_text("\n".join(selected_records + ["END"]) + "\n", encoding="utf-8")
            command = [
                executable,
                "--read_pdb", str(pdb_path),
                "--output_basename", str(root / "receptor"),
                "--write_pdbqt",
                "--allow_bad_res",
            ]
            try:
                completed = subprocess.run(
                    command, capture_output=True, text=True, timeout=90, check=False
                )
            except subprocess.TimeoutExpired:
                raise HTTPException(504, "Meeko receptor preparation exceeded 90 seconds.") from None
            if completed.returncode != 0 or not output_path.is_file():
                diagnostic = (completed.stderr or completed.stdout or "No diagnostic was returned.")[-1800:]
                raise HTTPException(
                    422,
                    "Meeko could not prepare this receptor chain. Check the PDB chain and residue completeness. " + diagnostic,
                )
            pdbqt = output_path.read_text(encoding="utf-8")
            validate_pdbqt(pdbqt, "Prepared receptor")
    except HTTPException:
        raise
    except OSError:
        raise HTTPException(500, "The receptor preparation files could not be processed.") from None

    warnings = [
        "Only standard ATOM protein residues from the selected chain were prepared.",
        "All HETATM records were excluded from the receptor input, including crystallographic HOH/WAT/DOD waters, bound ligands, ions and cofactors; only standard amino-acid ATOM records were prepared. Retain essential cofactors in a separately reviewed receptor-preparation workflow before interpreting scores.",
        "Missing side chains, alternate conformations and unresolved residues may affect the receptor model; inspect the prepared structure before relying on docking results.",
    ]
    if reference_ligand and center is None:
        warnings.append(
            f"Reference ligand {reference_ligand} was not found on chain {payload.chain}; set the grid centre manually."
        )
    return {
        "status": "prepared",
        "pdb_id": payload.pdb_id,
        "chain": payload.chain,
        "preparation_engine": "Meeko mk_prepare_receptor",
        "receptor_pdbqt": pdbqt,
        "atom_count": len(selected_atoms),
        "residue_count": len(residues),
        "reference_ligand": reference_ligand,
        "available_reference_ligands": reference_ligands,
        "suggested_center": center,
        "warnings": warnings,
    }



class DockRequest(BaseModel):
    receptor_pdbqt: str = Field(min_length=100)
    ligand_pdbqt: str = Field(min_length=30)
    center: list[float] = Field(min_length=3, max_length=3)
    size: list[float] = Field(min_length=3, max_length=3)
    exhaustiveness: int = Field(default=8, ge=1, le=MAX_EXHAUSTIVENESS)
    num_modes: int = Field(default=9, ge=1, le=MAX_MODES)
    energy_range: int = Field(default=3, ge=1, le=10)
    seed: int = Field(default=2026, ge=1, le=2_147_483_647)
    scoring_function: str = "vina"

    @field_validator("center", "size")
    @classmethod
    def finite_coordinates(cls, values: list[float]) -> list[float]:
        import math
        if any(not math.isfinite(value) for value in values):
            raise ValueError("Grid coordinates and dimensions must be finite.")
        return values


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def validate_pdbqt(value: str, kind: str) -> None:
    encoded = value.encode("utf-8")
    if len(encoded) > MAX_FILE_BYTES:
        raise HTTPException(413, f"{kind} PDBQT exceeds 20 MB.")
    if "\x00" in value:
        raise HTTPException(422, f"{kind} contains a null byte.")
    atom_records = [
        line for line in value.splitlines()
        if line.startswith(("ATOM  ", "HETATM"))
    ]
    if not atom_records:
        raise HTTPException(422, f"{kind} contains no ATOM/HETATM PDBQT records.")

    # AutoDock4/Vina atom types. PDBQT stores this in columns 77-79;
    # fall back to the final token for whitespace-normalised records.
    valid_atom_types = {
        "C", "A", "N", "NA", "NS", "OA", "OS", "SA", "HD", "HS", "H",
        "P", "S", "F", "Cl", "CL", "Br", "BR", "I", "Mg", "Mn", "Zn",
        "Ca", "Fe",
    }
    for line in atom_records:
        atom_type = line[76:79].strip() if len(line) >= 79 else ""
        if not atom_type:
            fields = line.split()
            atom_type = fields[-1] if fields else ""
        if atom_type not in valid_atom_types:
            raise HTTPException(
                422,
                f"{kind} has an unsupported or missing AutoDock atom type: {atom_type or 'blank'}.",
            )


def create_docking_router(auth_dependency: Callable[..., Any]) -> APIRouter:
    router = APIRouter()

    @router.post("/v1/prepare-receptor")
    def prepare_receptor(
        payload: ReceptorPreparationRequest,
        _: None = Depends(auth_dependency),
    ) -> dict[str, Any]:
        return _prepare_receptor_from_pdb(payload)

    @router.post("/v1/detect-pockets")
    def detect_pockets(
        payload: ReceptorPreparationRequest,
        _: None = Depends(auth_dependency),
    ) -> dict[str, Any]:
        executable = shutil.which("fpocket")
        if not executable:
            raise HTTPException(503, "fpocket is not installed in the chemistry worker image.")
        lines = payload.pdb_text.splitlines()
        selected, _, _ = _select_chain_atom_records(lines, payload.chain)
        if len(selected) < 30:
            raise HTTPException(422, "Selected chain has insufficient standard protein atoms for pocket detection.")
        try:
            with tempfile.TemporaryDirectory(prefix="markos-fpocket-") as directory:
                root = Path(directory)
                pdb = root / "target.pdb"
                pdb.write_text("\n".join(selected + ["END"]) + "\n", encoding="utf-8")
                command, run_options = _fpocket_invocation(executable, pdb, root)\n                completed = subprocess.run(command, **run_options)
                if completed.returncode != 0:
                    raise HTTPException(422, "fpocket failed: " + (completed.stderr or completed.stdout or "no diagnostic")[-1200:])
                # fpocket writes <input_stem>_out relative to its working directory.
                # Search the isolated temporary directory to support version-specific
                # output nesting without ever reading another request's artifacts.
                pocket_files = _fpocket_pocket_files(root)
                if not pocket_files:
                    diagnostic = (completed.stderr or completed.stdout or "No pocket atom files were produced.")[-1000:]
                    raise HTTPException(422, "fpocket completed but produced no pocket atom files. " + diagnostic)
                pockets = []
                for atom_file in pocket_files:
                    coords = []
                    for line in atom_file.read_text(encoding="utf-8", errors="replace").splitlines():
                        if line.startswith(("ATOM  ", "HETATM")) and len(line) >= 54:
                            try:
                                coords.append((float(line[30:38]), float(line[38:46]), float(line[46:54])))
                            except ValueError:
                                continue
                    if len(coords) < 3:
                        continue
                    center = [round(sum(p[i] for p in coords) / len(coords), 3) for i in range(3)]
                    pocket_id = atom_file.stem.replace("pocket", "").replace("_atm", "")
                    pockets.append({"pocket_id": pocket_id, "center": center, "atom_count": len(coords), "method": "fpocket"})
                if not pockets:
                    raise HTTPException(422, "fpocket found no geometrically supported pockets.")
                return {"status": "detected", "method": "fpocket", "version": "runtime-reported", "pockets": pockets[:10], "selection_policy": "Ranked fpocket pocket IDs; user review is required before docking. Pocket centroid is not proof of ligand binding."}
        except subprocess.TimeoutExpired:
            raise HTTPException(504, "fpocket exceeded 120 seconds.") from None

    @router.post("/v1/dock")
    def dock(
        payload: DockRequest,
        _: None = Depends(auth_dependency),
    ) -> dict[str, Any]:
        if payload.scoring_function != "vina":
            raise HTTPException(422, "Only the Vina scoring function is enabled.")
        if any(edge <= 0 or edge > MAX_BOX_EDGE for edge in payload.size):
            raise HTTPException(422, "Each search-box edge must be greater than 0 and at most 40 Å.")

        validate_pdbqt(payload.receptor_pdbqt, "Receptor")
        validate_pdbqt(payload.ligand_pdbqt, "Ligand")
        started = time.monotonic()
        receptor_hash = sha256(payload.receptor_pdbqt)
        ligand_hash = sha256(payload.ligand_pdbqt)

        try:
            with tempfile.TemporaryDirectory(prefix="markos-vina-") as tmp:
                root = Path(tmp)
                receptor = root / "receptor.pdbqt"
                ligand = root / "ligand.pdbqt"
                output = root / "poses.pdbqt"
                receptor.write_text(payload.receptor_pdbqt, encoding="utf-8")
                ligand.write_text(payload.ligand_pdbqt, encoding="utf-8")

                engine = Vina(sf_name="vina", cpu=1, seed=payload.seed, verbosity=0)
                engine.set_receptor(str(receptor))
                engine.set_ligand_from_file(str(ligand))
                engine.compute_vina_maps(center=payload.center, box_size=payload.size)
                engine.dock(exhaustiveness=payload.exhaustiveness, n_poses=payload.num_modes)
                engine.write_poses(
                    str(output), n_poses=payload.num_modes, energy_range=payload.energy_range
                )
                energies = engine.energies(
                    n_poses=payload.num_modes, energy_range=payload.energy_range
                )
                poses = output.read_text(encoding="utf-8")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                422,
                f"Vina could not complete this run: {type(exc).__name__}. "
                "Check PDBQT preparation and search-box parameters.",
            ) from None

        elapsed = round(time.monotonic() - started, 3)
        if elapsed > MAX_RUNTIME_SECONDS:
            raise HTTPException(504, "Docking exceeded the configured runtime limit.")

        return {
            "status": "completed",
            "engine": "AutoDock Vina",
            "engine_version": getattr(__import__("vina"), "__version__", "version-not-reported"),
            "scoring_function": "vina",
            "runtime_seconds": elapsed,
            "inputs": {"receptor_sha256": receptor_hash, "ligand_sha256": ligand_hash},
            "parameters": {
                "center_angstrom": payload.center,
                "box_size_angstrom": payload.size,
                "exhaustiveness": payload.exhaustiveness,
                "num_modes": payload.num_modes,
                "energy_range_kcal_mol": payload.energy_range,
                "seed": payload.seed,
                "cpu": 1,
            },
            "energies": energies.tolist() if hasattr(energies, "tolist") else energies,
            "poses_pdbqt": poses,
            "interpretation": [
                "Docking scores are outputs of an approximate scoring function, not measured binding free energies.",
                "Results depend on receptor and ligand preparation, protonation, water/cofactor handling, search-box placement and sampling.",
                "Docking alone does not establish binding, selectivity, cellular activity, efficacy or safety.",
            ],
        }

    return router
