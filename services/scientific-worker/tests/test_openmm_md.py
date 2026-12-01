import base64
import unittest
from pathlib import Path

from openmm_md import decode_amber_inputs, run_openmm_md, validate_parameters


class OpenMMInputTests(unittest.TestCase):
    def test_openmm_cpu_runtime_is_available(self):
        import openmm
        self.assertTrue(openmm.__version__)
        self.assertEqual(openmm.Platform.getPlatformByName("CPU").getName(), "CPU")

    def test_decodes_amber_topology_and_coordinates(self):
        topology = b"%FLAG TITLE\nMARKOS TEST\n"
        coordinates = b"TITLE\n1\n0.0 0.0 0.0\n"
        result = decode_amber_inputs({
            "amber_prmtop_base64": base64.b64encode(topology).decode(),
            "amber_inpcrd_base64": base64.b64encode(coordinates).decode(),
        })
        self.assertEqual(result, (topology, coordinates))

    def test_rejects_unparameterised_or_missing_inputs(self):
        with self.assertRaisesRegex(ValueError, "parameterised amber"):
            decode_amber_inputs({})

    def test_rejects_invalid_base64(self):
        with self.assertRaisesRegex(ValueError, "valid base64"):
            decode_amber_inputs({
                "amber_prmtop_base64": "not base64!",
                "amber_inpcrd_base64": "also invalid!",
            })

    def test_defaults_are_bounded_and_reproducible(self):
        result = validate_parameters({})
        self.assertEqual(result["production_steps"], 5000)
        self.assertEqual(result["random_seed"], 2026)
        self.assertEqual(result["timestep_fs"], 2.0)

    def test_rejects_unbounded_production_steps(self):
        with self.assertRaisesRegex(ValueError, "production_steps"):
            validate_parameters({"production_steps": 200001})

    def test_rejects_non_finite_temperature(self):
        with self.assertRaisesRegex(ValueError, "temperature_k"):
            validate_parameters({"temperature_k": float("nan")})

    def test_rejects_invalid_pressure(self):
        with self.assertRaisesRegex(ValueError, "pressure_bar"):
            validate_parameters({"pressure_bar": 5.0})


    def test_real_amber_system_runs_cpu_minimisation_and_md(self):
        fixture = Path(__file__).parent / "fixtures"
        topology = (fixture / "alanine-dipeptide-implicit.prmtop").read_bytes()
        coordinates = (fixture / "alanine-dipeptide-implicit.inpcrd").read_bytes()
        progress = []
        result = run_openmm_md(
            {
                "amber_prmtop_base64": base64.b64encode(topology).decode(),
                "amber_inpcrd_base64": base64.b64encode(coordinates).decode(),
            },
            {"production_steps": 20, "equilibration_steps": 10, "report_interval": 5, "minimization_iterations": 25, "random_seed": 2026},
            lambda percent, message: progress.append((percent, message)),
        )
        metadata = result["metadata"]
        self.assertEqual(metadata["engine"], "OpenMM")
        self.assertEqual(metadata["platform"], "CPU")
        self.assertEqual(metadata["execution"]["production_steps"], 20)
        self.assertGreater(metadata["system"]["atom_count"], 0)
        artifacts = {item["filename"]: item["content"] for item in result["artifacts"]}
        self.assertIn("trajectory.dcd", artifacts)
        self.assertIn("final-frame.pdb", artifacts)
        self.assertIn("state-data.csv", artifacts)
        self.assertGreater(len(artifacts["trajectory.dcd"]), 100)
        self.assertTrue(any(percent == 90 for percent, _ in progress))

if __name__ == "__main__":
    unittest.main()
