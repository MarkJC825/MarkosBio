from __future__ import annotations

import hashlib
import os
import re
import tempfile
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from vina import Vina

app = FastAPI(title="MARKOS BIO Docking Engine", version="0.1.0")

TOKEN = os.environ.get("MARKOS_DOCKING_TOKEN", "")
MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_BOX_EDGE = 40.0
MAX_EXHAUSTIVENESS = 64
MAX_MODES = 20
MAX_RUNTIME_SECONDS = 240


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


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def validate_pdbqt(value: str, kind: str) -> None:
    encoded = value.encode("utf-8")
    if len(encoded) > MAX_FILE_BYTES:
        raise HTTPException(413, f"{kind} PDBQT exceeds 20 MB.")
    if "\\x00" in value:
        raise HTTPException(422, f"{kind} contains a null byte.")
    records = [
        line.rstrip()
        for line in value.splitlines()
        if line.startswith(("ATOM  ", "HETATM"))
    ]
    if not records:
        raise HTTPException(422, f"{kind} contains no ATOM/HETATM PDBQT records.")

    # PDBQT stores AutoDock atom types in columns 77-79. The former
    # end-anchored uppercase regex rejected valid mixed-case types (Cl, Br,
    # Mg, etc.) and records padded with trailing spaces.
    valid_atom_types = {
        "C", "A", "N", "NA", "NS", "OA", "OS", "SA", "HD", "HS", "H",
        "P", "S", "F", "Cl", "Br", "I", "Si", "B", "Mg", "Mn", "Zn",
        "Ca", "Fe", "Cu", "Co", "Ni", "Na", "K", "Hg", "Cd", "Sn", "Pb",
    }
    invalid_types: list[str] = []
    for line in records:
        atom_type = line[76:79].strip() if len(line) >= 79 else ""
        if not atom_type:
            fields = line.split()
            atom_type = fields[-1] if fields else ""
        if atom_type not in valid_atom_types:
            invalid_types.append(atom_type or "blank")
    if invalid_types:
        examples = ", ".join(sorted(set(invalid_types))[:8])
        raise HTTPException(
            422,
            f"{kind} contains unsupported or missing AutoDock atom types: {examples}. "
            "Re-prepare the receptor/ligand with a Vina-compatible PDBQT generator.",
        )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "markos-vina", "version": "0.1.0"}


@app.post("/v1/dock")
def dock(payload: DockRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not TOKEN:
        raise HTTPException(503, "Docking service is not configured with an access token.")
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "Unauthorised.")

    if payload.scoring_function != "vina":
        raise HTTPException(422, "Only the Vina scoring function is enabled.")
    if any(not isinstance(v, (int, float)) for v in payload.center + payload.size):
        raise HTTPException(422, "Grid coordinates and dimensions must be numeric.")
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
            engine.compute_vina_maps(
                center=payload.center,
                box_size=payload.size,
            )
            engine.dock(
                exhaustiveness=payload.exhaustiveness,
                n_poses=payload.num_modes,
            )
            engine.write_poses(
                str(output),
                n_poses=payload.num_modes,
                energy_range=payload.energy_range,
            )
            energies = engine.energies(
                n_poses=payload.num_modes,
                energy_range=payload.energy_range,
            )
            poses = output.read_text(encoding="utf-8")

    except HTTPException:
        raise
    except Exception as exc:
        # Return a safe diagnostic; never expose stack traces or filesystem paths.
        raise HTTPException(422, f"Vina could not complete this run: {type(exc).__name__}. Check PDBQT preparation and search-box parameters.") from None

    elapsed = round(time.monotonic() - started, 3)
    if elapsed > MAX_RUNTIME_SECONDS:
        raise HTTPException(504, "Docking exceeded the configured runtime limit.")

    return {
        "status": "completed",
        "engine": "AutoDock Vina",
        "engine_version": getattr(__import__("vina"), "__version__", "version-not-reported"),
        "scoring_function": "vina",
        "runtime_seconds": elapsed,
        "inputs": {
            "receptor_sha256": receptor_hash,
            "ligand_sha256": ligand_hash,
        },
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
