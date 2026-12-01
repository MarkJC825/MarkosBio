from __future__ import annotations

import base64
import binascii
import hashlib
import json
import math
import tempfile
from pathlib import Path
from typing import Any, Callable


MAX_INPUT_BYTES = 10 * 1024 * 1024
MAX_PRODUCTION_STEPS = 200_000
MAX_EQUILIBRATION_STEPS = 20_000


def decode_amber_inputs(snapshot: dict[str, Any]) -> tuple[bytes, bytes]:
    encoded_topology = snapshot.get("amber_prmtop_base64")
    encoded_coordinates = snapshot.get("amber_inpcrd_base64")
    if not isinstance(encoded_topology, str) or not isinstance(encoded_coordinates, str):
        raise ValueError(
            "Provide parameterised amber_prmtop_base64 and amber_inpcrd_base64 inputs. "
            "MARKOS BIO does not silently parameterise ligands or prepare systems."
        )
    try:
        topology = base64.b64decode(encoded_topology, validate=True)
        coordinates = base64.b64decode(encoded_coordinates, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("Amber topology and coordinate inputs must be valid base64.") from None
    if not topology or not coordinates:
        raise ValueError("Amber topology and coordinate files cannot be empty.")
    if len(topology) > MAX_INPUT_BYTES or len(coordinates) > MAX_INPUT_BYTES:
        raise ValueError("Each Amber input file must be 10 MB or smaller.")
    if b"%FLAG" not in topology[:4096]:
        raise ValueError("Topology input does not look like an Amber prmtop file.")
    coordinate_lines = coordinates.decode("ascii", errors="ignore").splitlines()
    if len(coordinate_lines) < 2:
        raise ValueError("Coordinate input does not look like an Amber inpcrd file.")
    try:
        atom_count = int(coordinate_lines[1].split()[0])
    except (ValueError, IndexError):
        raise ValueError("Amber inpcrd second line must contain the atom count.") from None
    if atom_count < 1 or atom_count > 10_000_000:
        raise ValueError("Amber inpcrd atom count is outside the supported range.")
    return topology, coordinates


def validate_parameters(parameters: dict[str, Any]) -> dict[str, Any]:
    def integer(name: str, default: int, low: int, high: int) -> int:
        value = parameters.get(name, default)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"{name} must be a whole number between {low} and {high}.")
        return value

    def number(name: str, default: float, low: float, high: float) -> float:
        value = parameters.get(name, default)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{name} must be numeric.")
        value = float(value)
        if not math.isfinite(value) or not low <= value <= high:
            raise ValueError(f"{name} must be between {low} and {high}.")
        return value

    return {
        "production_steps": integer("production_steps", 5000, 1, MAX_PRODUCTION_STEPS),
        "equilibration_steps": integer("equilibration_steps", 1000, 0, MAX_EQUILIBRATION_STEPS),
        "report_interval": integer("report_interval", 100, 1, 10_000),
        "minimization_iterations": integer("minimization_iterations", 1000, 1, 10_000),
        "timestep_fs": number("timestep_fs", 2.0, 0.5, 4.0),
        "temperature_k": number("temperature_k", 300.0, 250.0, 350.0),
        "pressure_bar": (
            None if parameters.get("pressure_bar") is None
            else number("pressure_bar", 1.0, 0.01, 2.0)
        ),
        "random_seed": integer("random_seed", 2026, 1, 2_147_483_647),
    }


def run_openmm_md(
    snapshot: dict[str, Any],
    parameters: dict[str, Any],
    progress: Callable[[int, str], None],
) -> dict[str, Any]:
    topology_bytes, coordinate_bytes = decode_amber_inputs(snapshot)
    settings = validate_parameters(parameters)

    # Import lazily so non-MD worker functions do not depend on OpenMM at import time.
    try:
        import openmm
        from openmm import unit
        from openmm.app import (
            AmberInpcrdFile,
            AmberPrmtopFile,
            DCDReporter,
            PDBFile,
            Simulation,
            StateDataReporter,
        )
    except ImportError as exc:
        raise RuntimeError("OpenMM is not installed in this scientific worker image.") from exc

    with tempfile.TemporaryDirectory(prefix="markos-openmm-") as directory:
        root = Path(directory)
        topology_path = root / "system.prmtop"
        coordinates_path = root / "system.inpcrd"
        trajectory_path = root / "trajectory.dcd"
        energy_path = root / "state-data.csv"
        final_path = root / "final-frame.pdb"
        topology_path.write_bytes(topology_bytes)
        coordinates_path.write_bytes(coordinate_bytes)

        progress(10, "Loading parameterised Amber system")
        amber_topology = AmberPrmtopFile(str(topology_path))
        amber_coordinates = AmberInpcrdFile(str(coordinates_path))
        if amber_coordinates.boxVectors is not None:
            amber_topology.topology.setPeriodicBoxVectors(amber_coordinates.boxVectors)
        periodic = amber_topology.topology.getPeriodicBoxVectors() is not None

        if settings["pressure_bar"] is not None and not periodic:
            raise ValueError("NPT pressure coupling requires periodic box vectors in the Amber input.")

        nonbonded_method = openmm.app.PME if periodic else openmm.app.NoCutoff
        system = amber_topology.createSystem(
            nonbondedMethod=nonbonded_method,
            nonbondedCutoff=1.0 * unit.nanometer,
            constraints=openmm.app.HBonds,
            rigidWater=True,
        )
        if settings["pressure_bar"] is not None:
            system.addForce(
                openmm.MonteCarloBarostat(
                    settings["pressure_bar"] * unit.bar,
                    settings["temperature_k"] * unit.kelvin,
                    25,
                )
            )

        integrator = openmm.LangevinMiddleIntegrator(
            settings["temperature_k"] * unit.kelvin,
            1.0 / unit.picosecond,
            settings["timestep_fs"] * unit.femtoseconds,
        )
        integrator.setRandomNumberSeed(settings["random_seed"])
        platform = openmm.Platform.getPlatformByName("CPU")
        properties = {"Threads": "1"} if "Threads" in platform.getPropertyNames() else {}
        simulation = Simulation(
            amber_topology.topology, system, integrator, platform, properties
        )
        simulation.context.setPositions(amber_coordinates.positions)

        progress(20, "Energy minimisation")
        simulation.minimizeEnergy(maxIterations=settings["minimization_iterations"])
        simulation.context.setVelocitiesToTemperature(
            settings["temperature_k"] * unit.kelvin,
            settings["random_seed"],
        )

        if settings["equilibration_steps"]:
            progress(35, "NVT/NPT equilibration")
            simulation.step(settings["equilibration_steps"])

        progress(55, "Production molecular dynamics")
        simulation.reporters.append(
            DCDReporter(str(trajectory_path), settings["report_interval"])
        )
        simulation.reporters.append(
            StateDataReporter(
                str(energy_path),
                settings["report_interval"],
                step=True,
                time=True,
                potentialEnergy=True,
                kineticEnergy=True,
                temperature=True,
                density=periodic,
                separator=",",
            )
        )
        simulation.step(settings["production_steps"])
        progress(90, "Writing final coordinates and simulation outputs")
        state = simulation.context.getState(getPositions=True, getEnergy=True)
        with final_path.open("w", encoding="utf-8") as handle:
            PDBFile.writeFile(amber_topology.topology, state.getPositions(), handle)
        potential_energy = state.getPotentialEnergy().value_in_unit(
            unit.kilojoule_per_mole
        )
        elapsed_ps = (
            settings["production_steps"] * settings["timestep_fs"] / 1000.0
        )

        artifacts = [
            {
                "filename": "trajectory.dcd",
                "content": trajectory_path.read_bytes(),
                "mime_type": "chemical/x-md-dcd",
                "artifact_type": "molecular_dynamics_trajectory",
                "label": "OpenMM production trajectory",
            },
            {
                "filename": "final-frame.pdb",
                "content": final_path.read_bytes(),
                "mime_type": "chemical/x-pdb",
                "artifact_type": "protein_structure",
                "label": "OpenMM final simulation frame",
            },
        ]
        if energy_path.exists():
            artifacts.append({
                "filename": "state-data.csv",
                "content": energy_path.read_bytes(),
                "mime_type": "text/csv",
                "artifact_type": "other",
                "label": "OpenMM energy and thermodynamic time series",
            })

        return {
            "metadata": {
                "engine": "OpenMM",
                "engine_version": openmm.__version__,
                "platform": "CPU",
                "input_sha256": {
                    "amber_prmtop": hashlib.sha256(topology_bytes).hexdigest(),
                    "amber_inpcrd": hashlib.sha256(coordinate_bytes).hexdigest(),
                },
                "parameters": settings,
                "system": {
                    "atom_count": amber_topology.topology.getNumAtoms(),
                    "residue_count": sum(1 for _ in amber_topology.topology.residues()),
                    "periodic_box": periodic,
                    "ensemble": "NPT" if settings["pressure_bar"] is not None else "NVT",
                },
                "execution": {
                    "minimization": "completed",
                    "equilibration_steps": settings["equilibration_steps"],
                    "production_steps": settings["production_steps"],
                    "production_duration_ps": round(elapsed_ps, 6),
                    "final_potential_energy_kj_mol": round(potential_energy, 6),
                },
                "interpretation": [
                    "This run requires a fully parameterised Amber prmtop/inpcrd system. Ligand parameterisation and system preparation occur upstream and must be documented.",
                    "The CPU worker runs a bounded development simulation, not a validated production protocol.",
                    "A stable trajectory, RMSD or potential-energy value does not establish binding affinity, efficacy, safety or biological function.",
                    "Review force-field suitability, equilibration, convergence, replicate simulations and analysis before scientific interpretation.",
                ],
            },
            "artifacts": artifacts,
        }
