import base64
import unittest

from openmm_md import decode_amber_inputs, validate_parameters


class OpenMMInputTests(unittest.TestCase):
    def test_openmm_cpu_runtime_is_available(self):
        import openmm
        self.assertTrue(openmm.__version__)
        self.assertEqual(openmm.Platform.getPlatformByName("CPU").getName(), "CPU")

    def test_decodes_amber_topology_and_coordinates(self):
        topology = b"%FLAG TITLE\nMARKOS TEST\n"
        coordinates = b"TITLE\nMARKOS TEST\n"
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


if __name__ == "__main__":
    unittest.main()
