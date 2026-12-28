from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from meeko import MoleculePreparation, PDBQTWriterLegacy
from rdkit import Chem
from rdkit.Chem import AllChem


@dataclass
class LigandPreparation:
    mol_block: str
    pdbqt: str
    conformer_id: int
    force_field: str | None
    energy: float | None
    optimisation_converged: bool
    warnings: list[str]
    attempts: list[dict[str, Any]]


def _optimise_conformers(molecule: Chem.Mol) -> tuple[str | None, list[tuple[int, float]], bool]:
    """Optimise all embedded conformers, falling back from MMFF94 to UFF."""
    if AllChem.MMFFHasAllMoleculeParams(molecule):
        mmff = AllChem.MMFFOptimizeMoleculeConfs(
            molecule, numThreads=1, maxIters=1000, mmffVariant="MMFF94"
        )
        mmff_results = [(int(status), float(energy)) for status, energy in mmff]
        if any(status == 0 for status, _ in mmff_results):
            return "MMFF94", mmff_results, True
        if AllChem.UFFHasAllMoleculeParams(molecule):
            uff = AllChem.UFFOptimizeMoleculeConfs(
                molecule, numThreads=1, maxIters=1000
            )
            uff_results = [(int(status), float(energy)) for status, energy in uff]
            if any(status == 0 for status, _ in uff_results):
                return "UFF", uff_results, True
        return "MMFF94", mmff_results, True
    if AllChem.UFFHasAllMoleculeParams(molecule):
        results = AllChem.UFFOptimizeMoleculeConfs(
            molecule, numThreads=1, maxIters=1000
        )
        return "UFF", [(int(status), float(energy)) for status, energy in results], True
    return None, [], False


def _pdbqt_is_complete(pdbqt: str) -> bool:
    lines = pdbqt.splitlines()
    atoms = [line for line in lines if line.startswith(("ATOM  ", "HETATM"))]
    return bool(
        atoms
        and "ROOT" in lines
        and "ENDROOT" in lines
        and any(line.startswith("TORSDOF ") for line in lines)
        and all(len(line) >= 70 for line in atoms)
    )


def prepare_ligand(molecule: Chem.Mol, random_seed: int) -> LigandPreparation:
    """Generate a reproducible conformer, recover from force-field non-convergence,
    and try Meeko against ranked conformers before reporting a preparation failure.
    """
    hydrogenated = Chem.AddHs(Chem.Mol(molecule))
    parameters = AllChem.ETKDGv3()
    parameters.randomSeed = random_seed
    parameters.numThreads = 1
    parameters.pruneRmsThresh = 0.35
    conformer_ids = list(AllChem.EmbedMultipleConfs(
        hydrogenated, numConfs=8, params=parameters
    ))
    if not conformer_ids:
        # A second deterministic embedding strategy is useful for difficult,
        # highly flexible structures without changing the molecular identity.
        parameters.useRandomCoords = True
        parameters.pruneRmsThresh = -1.0
        conformer_ids = list(AllChem.EmbedMultipleConfs(
            hydrogenated, numConfs=8, params=parameters
        ))
    if not conformer_ids:
        raise ValueError("RDKit ETKDGv3 could not generate a 3D conformer after deterministic retry.")

    force_field, optimisation, force_field_available = _optimise_conformers(hydrogenated)
    warnings: list[str] = []
    ranked: list[tuple[float, int, bool]] = []
    if force_field_available:
        for conf_id, (status, energy) in zip(conformer_ids, optimisation):
            if energy == energy and abs(energy) != float("inf"):
                ranked.append((energy, int(conf_id), status == 0))
        if not ranked:
            warnings.append(f"{force_field} optimisation returned no finite conformer energies.")
    else:
        warnings.append("Neither MMFF94 nor UFF parameters were available; ETKDG coordinates are unoptimised.")
    if ranked:
        ranked.sort(key=lambda item: (not item[2], item[0]))
        if not any(item[2] for item in ranked):
            warnings.append(
                f"{force_field} did not converge for the embedded conformers after 1,000 iterations; "
                "the lowest-energy finite conformer is retained for preparation and flagged for review."
            )
    else:
        ranked = [(0.0, int(conf_id), False) for conf_id in conformer_ids]
    attempts: list[dict[str, Any]] = []
    last_error = "Meeko did not return a prepared ligand."
    for energy, conf_id, converged in ranked[:8]:
        single = Chem.Mol(hydrogenated)
        selected = Chem.Conformer(hydrogenated.GetConformer(conf_id))
        single.RemoveAllConformers()
        single.AddConformer(selected, assignId=True)
        try:
            setups = MoleculePreparation().prepare(single)
            if not setups:
                raise ValueError("Meeko returned no ligand setup.")
            pdbqt, ok, error_message = PDBQTWriterLegacy.write_string(setups[0])
            if not ok or not pdbqt:
                raise ValueError(str(error_message or "Meeko PDBQT serialisation failed."))
            if not _pdbqt_is_complete(pdbqt):
                raise ValueError("Meeko output did not contain a complete ROOT/ENDROOT/TORSDOF PDBQT tree.")
            attempts.append({"conformer_id": conf_id, "status": "prepared", "energy": energy, "converged": converged})
            if not converged:
                warnings.append("The selected conformer did not reach force-field convergence; inspect its geometry before interpreting docking.")
            return LigandPreparation(
                mol_block=Chem.MolToMolBlock(single, confId=0),
                pdbqt=pdbqt,
                conformer_id=conf_id,
                force_field=force_field,
                energy=energy if force_field_available else None,
                optimisation_converged=converged,
                warnings=warnings,
                attempts=attempts,
            )
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {str(exc)[:500]}"
            attempts.append({"conformer_id": conf_id, "status": "failed", "energy": energy, "converged": converged, "error": last_error})
    summary = "; ".join(
        f"conformer {item['conformer_id']}: {item.get('error', 'unknown error')}"
        for item in attempts[-4:]
    )
    raise ValueError(
        "Meeko could not produce a complete docking-ready PDBQT after trying "
        f"{len(attempts)} conformer(s). Last error: {last_error}. Attempts: {summary}"
    )
