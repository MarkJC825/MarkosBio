import unittest

from app import main


class BatchStandardisationTests(unittest.TestCase):
    def setUp(self):
        self.previous_token = main.TOKEN
        main.TOKEN = "unit-test-token"

    def tearDown(self):
        main.TOKEN = self.previous_token

    def run_batch(self, structures, existing=None):
        payload = main.BatchStandardiseRequest(
            structures=[main.BatchStructure(**item) for item in structures],
            existing=[main.ExistingIdentity(**item) for item in (existing or [])],
        )
        return main.batch_standardise(payload, authorization="Bearer unit-test-token")

    def test_valid_structure_gets_stable_identifiers_and_descriptors(self):
        result = self.run_batch([
            {"row_id": "1", "name": "Ethanol", "smiles": "CCO"}
        ])
        item = result["results"][0]
        self.assertEqual(item["status"], "valid")
        self.assertEqual(item["canonical_isomeric_smiles"], "CCO")
        self.assertTrue(item["inchikey"])
        self.assertEqual(item["formula"], "C2H6O")
        self.assertIn("molecular_weight_g_mol", item["descriptors"])

    def test_equivalent_smiles_in_same_batch_are_flagged(self):
        result = self.run_batch([
            {"row_id": "1", "name": "Ethanol A", "smiles": "CCO"},
            {"row_id": "2", "name": "Ethanol B", "smiles": "OCC"},
        ])
        self.assertEqual(result["results"][0]["status"], "valid")
        self.assertEqual(result["results"][1]["status"], "duplicate")
        self.assertEqual(result["results"][1]["duplicate_of_row_id"], "1")

    def test_existing_registry_identity_is_flagged(self):
        ethanol = main.Chem.MolFromSmiles("CCO")
        key = main.Chem.MolToInchiKey(ethanol)
        result = self.run_batch(
            [{"row_id": "1", "name": "Ethanol", "smiles": "OCC"}],
            existing=[{"inchikey": key}],
        )
        self.assertEqual(result["results"][0]["status"], "duplicate")
        self.assertEqual(result["results"][0]["duplicate_scope"], "existing_registry")

    def test_invalid_structure_is_reported_without_aborting_batch(self):
        result = self.run_batch([
            {"row_id": "1", "name": "Bad", "smiles": "not-a-smiles"},
            {"row_id": "2", "name": "Ethanol", "smiles": "CCO"},
        ])
        self.assertEqual(result["invalid_count"], 1)
        self.assertEqual(result["results"][0]["status"], "invalid")
        self.assertEqual(result["results"][1]["status"], "valid")

    def test_endpoint_requires_token(self):
        payload = main.BatchStandardiseRequest(
            structures=[main.BatchStructure(row_id="1", name="Ethanol", smiles="CCO")]
        )
        with self.assertRaises(main.HTTPException) as error:
            main.batch_standardise(payload, authorization="Bearer wrong")
        self.assertEqual(error.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main()
