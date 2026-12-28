import base64
import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "ci-only-placeholder")
os.environ.setdefault("CHEMISTRY_SERVICE_URL", "https://chemistry.example.invalid")
os.environ.setdefault("CHEMISTRY_SERVICE_TOKEN", "ci-only-placeholder")

import worker


class ScientificWorkerExecutionTests(unittest.TestCase):
    def setUp(self):
        self.job = {
            "id": "00000000-0000-4000-8000-000000000001",
            "organisation_id": "00000000-0000-4000-8000-000000000002",
            "programme_id": "00000000-0000-4000-8000-000000000003",
            "project_id": "00000000-0000-4000-8000-000000000004",
            "workflow_step_id": "00000000-0000-4000-8000-000000000005",
            "engine_key": "molecular_dynamics",
            "input_snapshot": {},
            "parameters": {"production_steps": 20, "equilibration_steps": 10, "report_interval": 5, "minimization_iterations": 25, "random_seed": 2026},
        }

    def test_openmm_job_runs_and_emits_provenance_linked_artifacts(self):
        fixture = Path(__file__).parent / "fixtures"
        topology = (fixture / "alanine-dipeptide-implicit.prmtop").read_bytes()
        coordinates = (fixture / "alanine-dipeptide-implicit.inpcrd").read_bytes()
        self.job["input_snapshot"] = {
            "amber_prmtop_base64": base64.b64encode(topology).decode(),
            "amber_inpcrd_base64": base64.b64encode(coordinates).decode(),
        }
        stored, completed = [], []

        def capture_store(job, filename, content, mime, artifact_type, label, provenance):
            stored.append({"project_id": job.get("project_id"), "workflow_step_id": job.get("workflow_step_id"), "filename": filename, "content": content, "artifact_type": artifact_type, "label": label, "provenance": provenance})
            return {"artifact_id": filename, "checksum_sha256": "test"}

        with patch.object(worker, "heartbeat"), patch.object(worker, "store", side_effect=capture_store), patch.object(worker, "finish", side_effect=lambda *args: completed.append(args)):
            worker.execute(self.job)

        self.assertEqual(len(completed), 1)
        self.assertEqual(completed[0][1], "succeeded")
        metadata = completed[0][2]
        self.assertEqual(metadata["engine"], "OpenMM")
        self.assertEqual(metadata["execution"]["production_steps"], 20)
        self.assertEqual(len(metadata["input_sha256"]["amber_prmtop"]), 64)
        self.assertEqual({item["filename"] for item in stored}, {"trajectory.dcd", "final-frame.pdb", "state-data.csv"})
        self.assertTrue(all(item["project_id"] == self.job["project_id"] for item in stored))
        self.assertTrue(all(item["workflow_step_id"] == self.job["workflow_step_id"] for item in stored))
        self.assertTrue(all(item["provenance"]["engine"] == "OpenMM" for item in stored))
        self.assertTrue(any("not establish binding affinity" in warning for warning in completed[0][4]))

    def test_ligand_preparation_persists_meeko_pdbqt_as_separate_artifact(self):
        self.job["engine_key"] = "ligand_preparation"
        self.job["input_snapshot"] = {"smiles": "CCO"}
        self.job["parameters"] = {}
        pdbqt = "ROOT\nATOM      1 C1   UNL     1       0.000   0.000   0.000  1.00  0.00    0.000 C\nENDROOT\nTORSDOF 0\n"
        response = {
            "software": {"name": "RDKit", "version": "test"}, "input": {"sha256": "a" * 64},
            "identifiers": {"inchikey": "TEST"}, "descriptors": {"molecular_weight_g_mol": 46.07},
            "three_dimensional_conformer": {"generated": True, "mol_block": "mol", "force_field": "MMFF94"},
            "docking_preparation": {"pdbqt": pdbqt, "pdbqt_generated": True, "preparation_engine": "Meeko", "random_seed": 2026},
            "limitations": ["Computational representation only."],
        }
        stored, completed = [], []

        def capture_store(job, filename, content, mime, artifact_type, label, provenance):
            stored.append((filename, content, mime, artifact_type, provenance, job.get("project_id")))
            return {"artifact_id": filename, "checksum_sha256": "test"}

        with patch.object(worker, "heartbeat"), patch.object(worker, "request", return_value=json.dumps(response).encode()), patch.object(worker, "store", side_effect=capture_store), patch.object(worker, "finish", side_effect=lambda *args: completed.append(args)):
            worker.execute(self.job)

        pdbqt_artifact = next(item for item in stored if item[0] == "ligand-prepared.pdbqt")
        self.assertEqual(pdbqt_artifact[2], "chemical/x-pdbqt")
        self.assertEqual(pdbqt_artifact[3], "ligand_pdbqt")
        self.assertEqual(pdbqt_artifact[4]["engine"], "Meeko")
        self.assertEqual(pdbqt_artifact[5], self.job["project_id"])
        self.assertEqual(completed[0][1], "succeeded")
        self.assertTrue(completed[0][2]["docking_preparation"]["pdbqt_generated"])



    def test_prepared_ligand_creates_one_idempotent_vina_job_and_links_batch_item(self):
        self.job["engine_key"] = "ligand_preparation"
        self.job["input_snapshot"] = {
            "screening_batch_id": "00000000-0000-4000-8000-000000000006",
            "screening_batch_item_id": "00000000-0000-4000-8000-000000000007",
            "compound_id": "00000000-0000-4000-8000-000000000008",
            "receptor_pdbqt": "ATOM receptor coordinates",
            "receptor_sha256": __import__("hashlib").sha256(b"ATOM receptor coordinates").hexdigest(),
            "center": [1.0, 2.0, 3.0],
            "size": [20.0, 20.0, 20.0],
        }
        self.job["parameters"] = {"exhaustiveness": 12, "num_modes": 5, "energy_range": 3, "seed": 2026}
        calls = []
        def fake_request(url, method="GET", body=None, headers=None, timeout=90):
            calls.append({"url": url, "method": method, "body": body, "headers": headers or {}})
            if method == "GET":
                return b"[]"
            if method == "POST":
                return json.dumps([{"id": "00000000-0000-4000-8000-000000000009"}]).encode()
            return b""
        with patch.object(worker, "request", side_effect=fake_request):
            job_id = worker.enqueue_vina_after_ligand_preparation(
                self.job,
                "ROOT\\nATOM ligand\\nENDROOT\\nTORSDOF 0\\n",
                {"engine": "Meeko", "rdkit_version": "test", "ligand_pdbqt_sha256": "b" * 64},
            )
        self.assertEqual(job_id, "00000000-0000-4000-8000-000000000009")
        insert = next(call for call in calls if call["method"] == "POST")
        row = insert["body"]
        self.assertEqual(row["engine_key"], "autodock_vina")
        self.assertEqual(row["status"], "queued")
        self.assertEqual(row["input_snapshot"]["screening_batch_item_id"], self.job["input_snapshot"]["screening_batch_item_id"])
        self.assertEqual(row["input_snapshot"]["ligand_pdbqt"], "ROOT\\nATOM ligand\\nENDROOT\\nTORSDOF 0\\n")
        self.assertEqual(row["input_snapshot"]["receptor_sha256"], self.job["input_snapshot"]["receptor_sha256"])
        self.assertIn("autodock-vina", row["idempotency_key"])
        patch_call = next(call for call in calls if call["method"] == "PATCH")
        self.assertEqual(patch_call["body"]["scientific_engine_job_id"], job_id)
        self.assertEqual(patch_call["body"]["execution_status"], "queued")

    def test_prepared_ligand_reuses_existing_vina_job_on_worker_retry(self):
        self.job["input_snapshot"] = {
            "screening_batch_id": "batch-1",
            "screening_batch_item_id": "item-1",
            "receptor_pdbqt": "ATOM receptor",
            "receptor_sha256": __import__("hashlib").sha256(b"ATOM receptor").hexdigest(),
            "center": [1, 2, 3],
            "size": [20, 20, 20],
        }
        calls = []
        def fake_request(url, method="GET", body=None, headers=None, timeout=90):
            calls.append(method)
            if method == "GET":
                return b'[{"id":"existing-vina-job"}]'
            return b""
        with patch.object(worker, "request", side_effect=fake_request):
            job_id = worker.enqueue_vina_after_ligand_preparation(
                self.job, "ROOT\\nATOM\\nTORSDOF 0\\n", {"engine": "Meeko"}
            )
        self.assertEqual(job_id, "existing-vina-job")
        self.assertNotIn("POST", calls)

    def test_receptor_is_loaded_from_private_storage_and_checksum_verified(self):
        import hashlib
        receptor = b"ATOM      1 C    ALA A   1       0.000   0.000   0.000  1.00  0.00           C\n"
        snapshot = {
            "receptor_storage_path": "00000000-0000-4000-8000-000000000002/programme/target/receptor.pdbqt",
            "receptor_sha256": hashlib.sha256(receptor).hexdigest(),
        }
        with patch.object(worker, "request", return_value=receptor) as fetch:
            text = worker.load_approved_receptor(snapshot, self.job["organisation_id"])
        self.assertIn("ATOM", text)
        self.assertIn("/storage/v1/object/scientific-artifacts/00000000-0000-4000-8000-000000000002/programme/target/receptor.pdbqt", fetch.call_args.args[0])
        with patch.object(worker, "request", return_value=receptor + b"tampered"):
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                worker.load_approved_receptor(snapshot, self.job["organisation_id"])

    def test_artifact_storage_is_idempotent_and_scoped_to_worker_attempt(self):
        self.job["attempt_count"] = 2
        calls = []

        def fake_request(url, method="GET", body=None, headers=None, timeout=90):
            calls.append({"url": url, "method": method, "body": body, "headers": headers or {}})
            if "/rest/v1/research_artifacts?" in url:
                return json.dumps([{"id": "artifact-row-2"}]).encode()
            return b""

        with patch.object(worker, "request", side_effect=fake_request):
            artifact = worker.store(
                self.job, "result.json", b'{"result":true}', "application/json",
                "other", "Attempt-scoped result", {"engine": "test"}
            )

        storage_call = next(call for call in calls if "/storage/v1/object/" in call["url"])
        row_call = next(call for call in calls if "/rest/v1/research_artifacts?" in call["url"])
        self.assertIn("/attempt-2/result.json", storage_call["url"])
        self.assertIn("on_conflict=source_engine_job_id,storage_path", row_call["url"])
        self.assertIn("resolution=merge-duplicates", row_call["headers"]["Prefer"])
        row = row_call["body"] if isinstance(row_call["body"], dict) else json.loads(row_call["body"])
        self.assertEqual(row["metadata"]["attempt_count"], 2)
        self.assertEqual(artifact["artifact_id"], "artifact-row-2")
        self.assertEqual(len(artifact["checksum_sha256"]), 64)


if __name__ == "__main__":
    unittest.main()
