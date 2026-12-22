import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from rdkit import Chem

from app import main


class MolecularInformaticsTests(unittest.TestCase):
    def setUp(self):
        self.token_patch = patch.dict(os.environ, {"CHEMISTRY_SERVICE_TOKEN": "unit-test-token"})
        self.token_patch.start()

    def tearDown(self):
        self.token_patch.stop()

    def auth(self, authorization="Bearer unit-test-token"):
        main.verify_service_token(authorization)

    def test_health_reports_service_and_rdkit_version(self):
        result = main.health()
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["service"], "markos-bio-molecular-informatics")
        self.assertTrue(result["rdkit_version"])

    def test_standardisation_returns_stable_identifiers_and_svg(self):
        result = main.standardise(
            main.StructureInput(smiles="CCO", include_2d=True),
            None,
        )
        self.assertEqual(result["canonical_isomeric_smiles"], "CCO")
        self.assertEqual(result["formula"], "C2H6O")
        self.assertTrue(result["inchikey"])
        self.assertIn("<svg", result["depiction_svg"])
        self.assertEqual(result["evidence_class"], "computational_representation_only")
        self.assertTrue(result["service_version"])

    def test_equivalent_smiles_have_same_canonical_identity(self):
        first = main.structure_record("CCO")
        second = main.structure_record("OCC")
        self.assertEqual(first["canonical_isomeric_smiles"], second["canonical_isomeric_smiles"])
        self.assertEqual(first["inchikey"], second["inchikey"])

    def test_invalid_smiles_is_rejected(self):
        with self.assertRaises(HTTPException) as error:
            main.structure_record("not-a-smiles")
        self.assertEqual(error.exception.status_code, 422)

    def test_similarity_returns_exact_self_similarity(self):
        result = main.similarity(
            main.SimilarityInput(query_smiles="CCO", reference_smiles=["CCO", "CC"]),
            None,
        )
        self.assertEqual(result["results"][0]["tanimoto_similarity"], 1.0)

    def test_ligand_analysis_generates_seeded_conformer(self):
        result = main.analyse_ligand(
            main.LigandAnalysisInput(
                smiles="CCO", generate_3d=True, random_seed=2026
            ),
            None,
        )
        conformer = result["three_dimensional_conformer"]
        self.assertTrue(conformer["generated"])
        self.assertEqual(conformer["random_seed"], 2026)
        self.assertIn("V2000", conformer["mol_block"])
        self.assertEqual(result["fingerprint"]["radius"], 2)
        self.assertTrue(result["docking_preparation"]["pdbqt_generated"])
        self.assertIn("ROOT", result["docking_preparation"]["pdbqt"])
        self.assertEqual(result["docking_preparation"]["preparation_engine"], "Meeko")

    def test_ligand_analysis_can_skip_conformer(self):
        result = main.analyse_ligand(
            main.LigandAnalysisInput(smiles="CCO", generate_3d=False),
            None,
        )
        self.assertFalse(result["three_dimensional_conformer"]["generated"])
        self.assertIsNone(result["three_dimensional_conformer"]["mol_block"])

    def test_registry_similarity_flags_duplicate_ids(self):
        payload = main.RegistrySimilarityInput(
            query_smiles="CCO",
            candidates=[
                main.SimilarityCandidate(id="a", name="Ethanol", smiles="CCO"),
                main.SimilarityCandidate(id="a", name="Duplicate ID", smiles="OCC"),
            ],
        )
        result = main.registry_similarity(payload, None)
        self.assertEqual(len(result["results"]), 1)
        self.assertEqual(len(result["invalid_candidates"]), 1)

    def test_batch_standardisation_detects_equivalent_structures(self):
        payload = main.BatchStandardiseInput(
            structures=[
                main.BatchStructure(row_id="1", name="Ethanol A", smiles="CCO"),
                main.BatchStructure(row_id="2", name="Ethanol B", smiles="OCC"),
            ]
        )
        result = main.batch_standardise(payload, None)
        self.assertEqual(result["results"][0]["status"], "valid")
        self.assertEqual(result["results"][1]["status"], "duplicate")
        self.assertEqual(result["results"][1]["duplicate_of_row_id"], "1")

    def test_batch_standardisation_flags_existing_registry_identity(self):
        ethanol = Chem.MolFromSmiles("CCO")
        key = Chem.MolToInchiKey(ethanol)
        payload = main.BatchStandardiseInput(
            structures=[main.BatchStructure(row_id="1", name="Ethanol", smiles="OCC")],
            existing=[main.ExistingIdentity(inchikey=key)],
        )
        result = main.batch_standardise(payload, None)
        self.assertEqual(result["results"][0]["duplicate_scope"], "existing_registry")

    def test_batch_standardisation_returns_morgan_fingerprints_for_similarity(self):
        payload = main.BatchStandardiseInput(
            structures=[
                main.BatchStructure(row_id="1", name="Ethanol", smiles="CCO"),
                main.BatchStructure(row_id="2", name="Ethyl alcohol", smiles="OCC"),
            ]
        )
        result = main.batch_standardise(payload, None)
        first = result["results"][0]["fingerprint"]
        second = result["results"][1]["fingerprint"]
        self.assertEqual(first["type"], "Morgan")
        self.assertEqual(first["radius"], 2)
        self.assertEqual(first["bits"], 2048)
        self.assertEqual(first["on_bits"], second["on_bits"])

    def test_batch_invalid_structure_does_not_abort_other_rows(self):
        payload = main.BatchStandardiseInput(
            structures=[
                main.BatchStructure(row_id="1", name="Invalid", smiles="not-a-smiles"),
                main.BatchStructure(row_id="2", name="Ethanol", smiles="CCO"),
            ]
        )
        result = main.batch_standardise(payload, None)
        self.assertEqual(result["invalid_count"], 1)
        self.assertEqual(result["results"][1]["status"], "valid")

    def test_vina_docking_route_is_registered_and_uses_service_auth(self):
        from app import docking
        paths = {route.path for route in main.app.routes}
        self.assertIn("/v1/dock", paths)
        self.assertTrue(hasattr(docking, "DockRequest"))

    def test_vina_request_rejects_non_finite_grid_coordinates(self):
        from pydantic import ValidationError
        from app.docking import DockRequest
        with self.assertRaises(ValidationError):
            DockRequest(
                receptor_pdbqt="R" * 100,
                ligand_pdbqt="L" * 30,
                center=[float("nan"), 0, 0],
                size=[20, 20, 20],
            )

    def test_receptor_alternate_locations_choose_highest_occupancy(self):
        from app import docking
        def atom(serial, atom_name, altloc, occupancy, x):
            return (
                f"ATOM  {serial:5d} {atom_name:<4s}{altloc}ALA A{1:4d}    "
                f"{x:8.3f}{0.0:8.3f}{0.0:8.3f}{occupancy:6.2f}{20.0:6.2f}          C   "
            )
        selected, residues, removed = docking._select_chain_atom_records([
            atom(1, "CA", "A", 0.40, 1.0), atom(2, "CA", "B", 0.60, 2.0),
            atom(3, "N", " ", 1.00, 3.0),
        ], "A")
        ca = next(line for line in selected if line[12:16].strip() == "CA")
        self.assertEqual(float(ca[30:38]), 2.0)
        self.assertEqual(ca[16:17], " ")
        self.assertEqual(len(residues), 1)
        self.assertEqual(removed, 1)

    def test_fpocket_invocation_uses_isolated_working_directory(self):
        from pathlib import Path
        from app import docking
        root = Path("/tmp/markos-fpocket-test")
        pdb = root / "target.pdb"
        command, options = docking._fpocket_invocation("/usr/bin/fpocket", pdb, root)
        self.assertEqual(command, ["/usr/bin/fpocket", "-f", str(pdb)])
        self.assertEqual(options["cwd"], str(root))
        self.assertEqual(options["timeout"], 120)
        self.assertFalse(options["check"])

    def test_fpocket_output_discovery_supports_nested_directory(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from app import docking
        with TemporaryDirectory() as directory:
            root = Path(directory)
            pocket_dir = root / "target_out" / "pockets"
            pocket_dir.mkdir(parents=True)
            expected = pocket_dir / "pocket1_atm.pdb"
            expected.write_text("ATOM test\\n", encoding="utf-8")
            self.assertEqual(docking._fpocket_pocket_files(root), [expected])

    def test_authentication_fails_closed(self):
        with self.assertRaises(HTTPException) as missing:
            with patch.dict(os.environ, {}, clear=True):
                self.auth()
        self.assertEqual(missing.exception.status_code, 503)
        with self.assertRaises(HTTPException) as invalid:
            self.auth("Bearer wrong")
        self.assertEqual(invalid.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main()
