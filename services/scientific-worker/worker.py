import hashlib
import json
import logging
import os
import signal
import time
import urllib.parse
import urllib.request
from uuid import uuid4

from openmm_md import run_openmm_md

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("markos-worker")
BASE = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
WORKER = os.getenv("SCIENTIFIC_WORKER_ID", "worker-" + str(uuid4()))
LEASE = min(3600, max(60, int(os.getenv("SCIENTIFIC_WORKER_LEASE_SECONDS", "600"))))
POLL = max(2, int(os.getenv("SCIENTIFIC_WORKER_POLL_SECONDS", "10")))
BUCKET = "scientific-artifacts"
ENGINES = ["alphafold_retrieval", "ligand_preparation", "autodock_vina", "molecular_dynamics"]
STOP = False

def request(url, method="GET", body=None, headers=None, timeout=90):
    data = (body if isinstance(body, bytes) else json.dumps(body).encode()) if body is not None else None
    h = {"Accept": "application/json"}
    if body is not None:
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        raw = res.read(50 * 1024 * 1024 + 1)
    if len(raw) > 50 * 1024 * 1024:
        raise RuntimeError("Response exceeds 50 MB artifact limit.")
    return raw

def headers(extra=None):
    h = {"apikey": KEY, "Authorization": "Bearer " + KEY}
    h.update(extra or {})
    return h

def rpc(name, body):
    raw = request(BASE + "/rest/v1/rpc/" + name, "POST", body,
                  headers({"Content-Type": "application/json"}), 30)
    return json.loads(raw) if raw else None

def store(job, filename, content, mime, artifact_type, label, provenance):
    if not content or len(content) > 50 * 1024 * 1024:
        raise RuntimeError("Artifact is empty or exceeds 50 MB.")
    org = job["organisation_id"]
    programme = job.get("programme_id") or "unassigned"
    path = "/".join([org, programme, job["id"], filename])
    encoded = urllib.parse.quote(path, safe="/")
    request(BASE + "/storage/v1/object/" + BUCKET + "/" + encoded, "POST", content,
            headers({"Content-Type": mime, "x-upsert": "false"}), 90)
    checksum = hashlib.sha256(content).hexdigest()
    row = {
        "organisation_id": org, "programme_id": job.get("programme_id"),
        "artifact_type": artifact_type, "label": label,
        "description": "Produced by MARKOS BIO scientific worker.",
        "source_engine_job_id": job["id"],
        "storage_path": path, "checksum_sha256": checksum, "mime_type": mime,
        "file_size_bytes": len(content), "provenance": provenance,
        "metadata": {"worker_id": WORKER, "bucket": BUCKET}
    }
    created = request(BASE + "/rest/v1/research_artifacts", "POST", row,
                      headers({"Content-Type": "application/json", "Prefer": "return=representation"}), 30)
    records = json.loads(created)
    if not records:
        raise RuntimeError("Artifact row was not returned after upload.")
    return {"artifact_id": records[0]["id"], "storage_path": path, "checksum_sha256": checksum,
            "mime_type": mime, "file_size_bytes": len(content), "label": label}

def heartbeat(job, progress, message):
    ok = rpc("heartbeat_scientific_engine_job", {
        "p_job_id": job["id"], "p_worker_id": WORKER, "p_lease_seconds": LEASE,
        "p_progress_percent": progress, "p_progress_message": message
    })
    if ok is not True:
        raise RuntimeError("Worker lease lost; results will not be written.")

def finish(job, outcome, metadata, files, warnings, reason=None):
    ok = rpc("finish_scientific_engine_job", {
        "p_job_id": job["id"], "p_worker_id": WORKER, "p_outcome": outcome,
        "p_output_metadata": metadata, "p_output_files": files,
        "p_warnings": warnings, "p_failure_reason": reason
    })
    if ok is not True:
        raise RuntimeError("Job completion rejected because lease is no longer valid.")

def execute(job):
    engine = job["engine_key"]
    snap = job.get("input_snapshot") or {}
    params = job.get("parameters") or {}
    files, warnings = [], []
    heartbeat(job, 5, "Worker accepted job")

    if engine == "alphafold_retrieval":
        accession = str(snap.get("accession", "")).strip().upper()
        if not accession:
            raise ValueError("input_snapshot.accession is required.")
        raw = request("https://alphafold.ebi.ac.uk/api/prediction/" + urllib.parse.quote(accession), timeout=45)
        models = json.loads(raw)
        if not isinstance(models, list) or not models:
            raise RuntimeError("No AlphaFold DB model found.")
        summaries = []
        for i, model in enumerate(models):
            heartbeat(job, min(90, 15 + i * 10), "Retrieving AlphaFold DB coordinates")
            pdb_url = model.get("pdbUrl")
            if not pdb_url:
                continue
            parsed_url = urllib.parse.urlparse(str(pdb_url))
            if parsed_url.scheme != "https" or parsed_url.hostname != "alphafold.ebi.ac.uk":
                raise RuntimeError("AlphaFold DB returned a coordinate URL outside the approved host.")
            pdb = request(str(pdb_url), timeout=90)
            entry = "".join(c for c in str(model.get("entryId") or accession) if c.isalnum() or c in "-_")
            files.append(store(job, entry + ".pdb", pdb, "chemical/x-pdb", "protein_structure",
                "AlphaFold DB model " + entry, {"source": "AlphaFold Protein Structure Database",
                "source_url": pdb_url, "accession": accession, "model_version": model.get("latestVersion"),
                "global_confidence_metric": model.get("globalMetricValue")}))
            summaries.append({"entry_id": model.get("entryId"), "model_version": model.get("latestVersion"),
                              "global_confidence_metric": model.get("globalMetricValue")})
        if not files:
            raise RuntimeError("AlphaFold DB returned no downloadable PDB models.")
        metadata = {"source": "AlphaFold Protein Structure Database", "accession": accession,
                    "models": summaries, "interpretation": ["Database retrieval, not de novo prediction.",
                    "Confidence metrics are estimates, not experimental validation."]}

    elif engine == "ligand_preparation":
        url = os.getenv("CHEMISTRY_SERVICE_URL", "").rstrip("/")
        token = os.getenv("CHEMISTRY_SERVICE_TOKEN", "")
        if not url or not token:
            raise RuntimeError("CHEMISTRY_SERVICE_URL and CHEMISTRY_SERVICE_TOKEN are required.")
        smiles = snap.get("smiles")
        if not isinstance(smiles, str) or not smiles.strip():
            raise ValueError("input_snapshot.smiles is required.")
        raw = request(url + "/v1/ligands/analyse", "POST",
                      {"smiles": smiles, "generate_3d": True, "include_2d": False, "random_seed": 2026},
                      {"Authorization": "Bearer " + token}, 120)
        result = json.loads(raw)
        conformer = result.get("three_dimensional_conformer") or {}
        mol = conformer.get("mol_block")
        if mol:
            files.append(store(job, "ligand-conformer.mol", mol.encode(), "chemical/x-mdl-molfile",
                "other", "RDKit 3D conformer", {"engine": "RDKit",
                "version": (result.get("software") or {}).get("version"),
                "input": result.get("input"), "random_seed": conformer.get("random_seed")}))
        warnings = list(result.get("limitations") or [])
        warnings.append("A MolBlock conformer is not PDBQT and is not docking-ready.")
        metadata = {"software": result.get("software"), "identifiers": result.get("identifiers"),
                    "descriptors": result.get("descriptors"),
                    "three_dimensional_conformer": {"generated": bool(mol),
                    "force_field": conformer.get("force_field"), "warning": conformer.get("warning")}}

    elif engine == "autodock_vina":
        # AutoDock Vina is hosted by the existing molecular-informatics service.
        # Reuse its established URL and bearer token; no separate docking service is required.
        url = os.getenv("CHEMISTRY_SERVICE_URL", "").rstrip("/")
        token = os.getenv("CHEMISTRY_SERVICE_TOKEN", "")
        if not url or not token:
            raise RuntimeError("CHEMISTRY_SERVICE_URL and CHEMISTRY_SERVICE_TOKEN are required.")
        payload = {"receptor_pdbqt": snap.get("receptor_pdbqt"), "ligand_pdbqt": snap.get("ligand_pdbqt"),
                   "center": params.get("center", snap.get("center")), "size": params.get("size", snap.get("size")),
                   "exhaustiveness": params.get("exhaustiveness", 8), "num_modes": params.get("num_modes", 9),
                   "energy_range": params.get("energy_range", 3), "seed": params.get("seed", 2026),
                   "scoring_function": "vina"}
        if not all(payload.get(k) is not None for k in ("receptor_pdbqt", "ligand_pdbqt", "center", "size")):
            raise ValueError("Prepared PDBQT receptor, ligand, center and size are required.")
        raw = request(url + "/v1/dock", "POST", payload,
                      {"Authorization": "Bearer " + token}, 270)
        result = json.loads(raw)
        poses = result.pop("poses_pdbqt", None)
        if poses:
            files.append(store(job, "docking-poses.pdbqt", poses.encode(), "chemical/x-pdbqt",
                "docking_pose", "AutoDock Vina poses", {"engine": result.get("engine"),
                "engine_version": result.get("engine_version"), "inputs": result.get("inputs"),
                "parameters": result.get("parameters")}))
        warnings = list(result.get("interpretation") or [])
        metadata = result


    elif engine == "molecular_dynamics":
        result = run_openmm_md(
            snap, params,
            lambda progress, message: heartbeat(job, progress, message),
        )
        metadata = result["metadata"]
        warnings = list(metadata.get("interpretation") or [])
        for artifact in result["artifacts"]:
            files.append(store(
                job, artifact["filename"], artifact["content"],
                artifact["mime_type"], artifact["artifact_type"],
                artifact["label"],
                {
                    "engine": "OpenMM",
                    "engine_version": metadata.get("engine_version"),
                    "input_sha256": metadata.get("input_sha256"),
                    "parameters": metadata.get("parameters"),
                },
            ))

    else:
        finish(job, "review_required", {"reason": "No adapter on this CPU worker.", "engine_key": engine},
               [], ["Not executed. A dedicated validated engine worker is required."])
        return

    finish(job, "succeeded", metadata, files, warnings)
    log.info("Job %s succeeded; stored %s artefact(s)", job["id"], len(files))

def process(job):
    try:
        execute(job)
    except Exception as exc:
        log.exception("Job %s failed", job.get("id"))
        try:
            finish(job, "failed", {"worker_id": WORKER}, [], [], (type(exc).__name__ + ": " + str(exc))[:1800])
        except Exception:
            log.exception("Could not persist failure; lease expiry recovery will handle it.")

def stop(_sig, _frame):
    global STOP
    STOP = True

def main():
    global STOP
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    log.info("Worker %s online for %s", WORKER, ", ".join(ENGINES))
    while not STOP:
        try:
            # Recover expired worker leases before claiming new work.
            rpc("requeue_expired_scientific_engine_jobs", {})
            jobs = rpc("claim_scientific_engine_jobs_for_engines", {
                "p_worker_id": WORKER, "p_engine_keys": ENGINES,
                "p_batch_size": 1, "p_lease_seconds": LEASE
            }) or []
            if jobs:
                for job in jobs:
                    process(job)
                    if STOP:
                        break
            else:
                time.sleep(POLL)
        except Exception:
            log.exception("Queue poll failed; retrying.")
            time.sleep(min(60, POLL * 3))
    log.info("Worker stopped.")

if __name__ == "__main__":
    main()
