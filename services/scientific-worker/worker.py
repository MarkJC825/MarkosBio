import csv
import datetime
import hashlib
import io
import json
import logging
import os
import signal
import time
import urllib.parse
import urllib.request
from uuid import uuid4

from openmm_md import run_openmm_md
from population_coverage import calculate_population_coverage

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("markos-worker")
BASE = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
WORKER = os.getenv("SCIENTIFIC_WORKER_ID", "worker-" + str(uuid4()))
LEASE = min(3600, max(60, int(os.getenv("SCIENTIFIC_WORKER_LEASE_SECONDS", "600"))))
POLL = max(2, int(os.getenv("SCIENTIFIC_WORKER_POLL_SECONDS", "10")))
BUCKET = "scientific-artifacts"
ENGINES = ["alphafold_retrieval", "ligand_preparation", "autodock_vina", "molecular_dynamics", "protein_structure_prediction", "iedb_bcell", "iedb_processing", "iedb_mhcnp", "population_coverage"]
STOP = False

def request(url, method="GET", body=None, headers=None, timeout=90):
    data = (body if isinstance(body, bytes) else json.dumps(body).encode()) if body is not None else None
    h = {"Accept": "application/json"}
    if body is not None:
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read(50 * 1024 * 1024 + 1)
    except urllib.error.HTTPError as exc:
        # Preserve upstream diagnostics (especially private artifact-storage errors)
        # without exposing request headers or bearer credentials in the job ledger.
        detail = exc.read(4096).decode("utf-8", errors="replace").strip()
        host = urllib.parse.urlparse(url).hostname or "upstream service"
        suffix = (": " + detail[:1200]) if detail else ""
        raise RuntimeError(f"HTTP {exc.code} from {host}{suffix}") from None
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
    attempt = max(1, int(job.get("attempt_count") or 1))
    path = "/".join([org, programme, job["id"], "attempt-" + str(attempt), filename])
    encoded = urllib.parse.quote(path, safe="/")
    request(BASE + "/storage/v1/object/" + BUCKET + "/" + encoded, "POST", content,
            headers({"Content-Type": mime, "x-upsert": "true"}), 90)
    checksum = hashlib.sha256(content).hexdigest()
    row = {
        "organisation_id": org, "programme_id": job.get("programme_id"),
        "project_id": job.get("project_id"), "workflow_step_id": job.get("workflow_step_id"),
        "artifact_type": artifact_type, "label": label,
        "description": "Produced by MARKOS BIO scientific worker.",
        "source_engine_job_id": job["id"],
        "storage_path": path, "checksum_sha256": checksum, "mime_type": mime,
        "file_size_bytes": len(content), "provenance": provenance,
        "metadata": {"worker_id": WORKER, "bucket": BUCKET, "attempt_count": attempt}
    }
    created = request(BASE + "/rest/v1/research_artifacts?on_conflict=source_engine_job_id,storage_path", "POST", row,
                      headers({"Content-Type": "application/json",
                               "Prefer": "resolution=merge-duplicates,return=representation"}), 30)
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

def load_approved_receptor(snapshot, organisation_id=None):
    """Load a receptor from the immutable private artifact, or support legacy snapshots."""
    receptor = snapshot.get("receptor_pdbqt")
    if isinstance(receptor, str) and receptor.strip():
        expected = str(snapshot.get("receptor_sha256") or "")
        actual = hashlib.sha256(receptor.encode("utf-8")).hexdigest()
        if expected and expected != actual:
            raise ValueError("Saved receptor PDBQT failed its SHA-256 integrity check.")
        return receptor
    storage_path = str(snapshot.get("receptor_storage_path") or "").strip()
    expected = str(snapshot.get("receptor_sha256") or "").strip()
    if not storage_path or not expected:
        raise ValueError("Approved batch has no receptor content or private storage reference.")
    if organisation_id and not storage_path.startswith(str(organisation_id) + "/"):
        raise ValueError("Private receptor storage path is outside the job organisation.")
    encoded = urllib.parse.quote(storage_path, safe="/")
    raw = request(BASE + "/storage/v1/object/" + BUCKET + "/" + encoded,
                  headers=headers(), timeout=90)
    actual = hashlib.sha256(raw).hexdigest()
    if actual != expected:
        raise ValueError("Private receptor artifact failed its SHA-256 integrity check.")
    try:
        receptor = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise ValueError("Private receptor artifact is not valid UTF-8 PDBQT.") from None
    if not receptor.strip() or not any(line.startswith(("ATOM  ", "HETATM")) for line in receptor.splitlines()):
        raise ValueError("Private receptor artifact contains no PDBQT atom records.")
    return receptor


def enqueue_vina_after_ligand_preparation(job, ligand_pdbqt, preparation_metadata):
    """Create the durable Vina job only after Meeko has produced a valid PDBQT."""
    snap = job.get("input_snapshot") or {}
    batch_id = snap.get("screening_batch_id")
    item_id = snap.get("screening_batch_item_id")
    if not batch_id or not item_id:
        return None
    receptor = load_approved_receptor(snap, job.get("organisation_id"))
    centre = snap.get("center")
    size = snap.get("size")
    if not isinstance(ligand_pdbqt, str) or not ligand_pdbqt.strip():
        raise ValueError("Meeko did not produce a ligand PDBQT.")
    if not isinstance(centre, list) or len(centre) != 3 or not all(isinstance(v, (int, float)) for v in centre):
        raise ValueError("Approved docking centre is invalid.")
    if not isinstance(size, list) or len(size) != 3 or not all(isinstance(v, (int, float)) and 0 < v <= 40 for v in size):
        raise ValueError("Approved docking box dimensions are invalid.")

    organisation_id = job["organisation_id"]
    idempotency_key = "screening-batch:" + str(batch_id) + ":item:" + str(item_id) + ":autodock-vina"
    query = ("?organisation_id=eq." + urllib.parse.quote(str(organisation_id))
             + "&engine_key=eq.autodock_vina&idempotency_key=eq."
             + urllib.parse.quote(idempotency_key) + "&select=id&limit=1")
    existing = json.loads(request(BASE + "/rest/v1/scientific_engine_jobs" + query,
                                  headers=headers(), timeout=30))
    created_new = False
    if existing:
        vina_job_id = existing[0]["id"]
    else:
        params = job.get("parameters") or {}
        row = {
            "organisation_id": organisation_id,
            "programme_id": job.get("programme_id"),
            "project_id": job.get("project_id"),
            "workflow_step_id": job.get("workflow_step_id"),
            "engine_key": "autodock_vina",
            "status": "queued",
            "priority": 100,
            "idempotency_key": idempotency_key,
            "input_snapshot": {
                "receptor_storage_path": snap.get("receptor_storage_path"),
                "receptor_pdbqt": None if snap.get("receptor_storage_path") else receptor,
                "receptor_sha256": hashlib.sha256(receptor.encode("utf-8")).hexdigest(),
                "ligand_pdbqt": ligand_pdbqt,
                "center": centre,
                "size": size,
                "screening_batch_id": batch_id,
                "screening_batch_item_id": item_id,
                "compound_id": snap.get("compound_id"),
                "ligand_preparation": preparation_metadata,
            },
            "parameters": {
                "center": centre,
                "size": size,
                "exhaustiveness": params.get("exhaustiveness", 8),
                "num_modes": params.get("num_modes", 9),
                "energy_range": params.get("energy_range", 3),
                "seed": params.get("seed", 2026),
                "ligand_preparation": {
                    "engine": preparation_metadata.get("engine"),
                    "rdkit_version": preparation_metadata.get("rdkit_version"),
                    "force_field": preparation_metadata.get("force_field"),
                    "random_seed": preparation_metadata.get("random_seed"),
                    "ligand_pdbqt_sha256": preparation_metadata.get("ligand_pdbqt_sha256"),
                },
            },
            "created_by": job.get("created_by"),
            "submitted_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        created = json.loads(request(
            BASE + "/rest/v1/scientific_engine_jobs",
            "POST", row,
            headers({"Content-Type": "application/json", "Prefer": "return=representation"}),
            30,
        ))
        if not created:
            # A retry may race with a worker attempt that already inserted the
            # idempotent Vina job. Read it back rather than creating a duplicate.
            existing = json.loads(request(BASE + "/rest/v1/scientific_engine_jobs" + query,
                                          headers=headers(), timeout=30))
            if not existing:
                raise RuntimeError("Could not create or recover the durable AutoDock Vina job.")
            vina_job_id = existing[0]["id"]
        else:
            vina_job_id = created[0]["id"]
            created_new = True

    patch = {
        "scientific_engine_job_id": vina_job_id,
        "execution_status": "queued",
        "worker_error": None,
        "completed_at": None,
    }
    try:
        request(BASE + "/rest/v1/screening_batch_items?id=eq."
                + urllib.parse.quote(str(item_id))
                + "&organisation_id=eq." + urllib.parse.quote(str(organisation_id)),
                "PATCH", patch,
                headers({"Content-Type": "application/json", "Prefer": "return=minimal"}), 30)
    except Exception:
        if created_new:
            request(BASE + "/rest/v1/scientific_engine_jobs?id=eq."
                    + urllib.parse.quote(str(vina_job_id))
                    + "&organisation_id=eq." + urllib.parse.quote(str(organisation_id)),
                    "PATCH", {"status": "cancelled"},
                    headers({"Content-Type": "application/json", "Prefer": "return=minimal"}), 30)
        raise
    return vina_job_id


def execute(job):
    engine = job["engine_key"]
    snap = job.get("input_snapshot") or {}
    params = job.get("parameters") or {}
    files, warnings = [], []
    prepared_ligand_pdbqt = None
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
        heartbeat(job, 15, "Generating 3D conformers and preparing ligand with RDKit/Meeko")
        raw = request(url + "/v1/ligands/analyse", "POST",
                      {"smiles": smiles, "generate_3d": True, "include_2d": False, "random_seed": int(params.get("seed") or snap.get("random_seed") or 2026)},
                      {"Authorization": "Bearer " + token}, 120)
        result = json.loads(raw)
        conformer = result.get("three_dimensional_conformer") or {}
        mol = conformer.get("mol_block")
        if mol:
            files.append(store(job, "ligand-conformer.mol", mol.encode(), "chemical/x-mdl-molfile",
                "other", "RDKit 3D conformer", {"engine": "RDKit",
                "version": (result.get("software") or {}).get("version"),
                "input": result.get("input"), "random_seed": conformer.get("random_seed")}))
        docking = result.get("docking_preparation") or {}
        pdbqt = docking.get("pdbqt")
        prepared_ligand_pdbqt = pdbqt
        if pdbqt:
            pdbqt_lines = pdbqt.splitlines()
            atom_lines = [line for line in pdbqt_lines if line.startswith(("ATOM  ", "HETATM"))]
            if not atom_lines or "ROOT" not in pdbqt_lines or "ENDROOT" not in pdbqt_lines or not any(line.startswith("TORSDOF ") for line in pdbqt_lines):
                raise RuntimeError("Meeko returned an incomplete PDBQT: expected atom records, ROOT/ENDROOT and TORSDOF.")
            files.append(store(job, "ligand-prepared.pdbqt", pdbqt.encode(), "chemical/x-pdbqt",
                "ligand_pdbqt", "Meeko-prepared ligand PDBQT", {
                    "engine": "Meeko", "input": result.get("input"),
                    "random_seed": docking.get("random_seed"),
                    "preparation": "RDKit ETKDGv3 conformer plus Meeko atom typing and charge assignment"
                }))
        warnings = list(result.get("limitations") or [])
        if not pdbqt:
            diagnostic = docking.get("preparation_warning") or (conformer.get("warning") if conformer else None)
            raise RuntimeError(str(diagnostic or "Meeko did not produce a docking-ready ligand PDBQT.")[:1800])
        warnings.append("The receptor must still be independently prepared and reviewed; ligand PDBQT alone is not sufficient for docking.")
        metadata = {"software": result.get("software"), "identifiers": result.get("identifiers"),
                    "descriptors": result.get("descriptors"),
                    "three_dimensional_conformer": {"generated": bool(mol),
                    "force_field": conformer.get("force_field"), "warning": conformer.get("warning"),
                    "preparation": conformer.get("preparation")},
                    "docking_preparation": {"pdbqt_generated": bool(pdbqt),
                    "preparation_engine": docking.get("preparation_engine"),
                    "preparation_warning": docking.get("preparation_warning")}}

    elif engine == "autodock_vina":
        # AutoDock Vina runs on its dedicated service; RDKit is used for chemistry preparation.
        url = os.getenv("VINA_DOCKING_SERVICE_URL", "").rstrip("/")
        token = os.getenv("MARKOS_DOCKING_TOKEN", "")
        if not url or not token:
            raise RuntimeError("VINA_DOCKING_SERVICE_URL and MARKOS_DOCKING_TOKEN are required.")
        receptor = load_approved_receptor(snap, job.get("organisation_id"))
        payload = {"receptor_pdbqt": receptor, "ligand_pdbqt": snap.get("ligand_pdbqt"),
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


    elif engine == "protein_structure_prediction":
        sequence = str(snap.get("sequence", "")).replace(" ", "").replace("\n", "").replace("\r", "").upper()
        if not sequence or len(sequence) > 400 or any(aa not in "ACDEFGHIKLMNPQRSTVWYBXZJUO" for aa in sequence):
            raise ValueError("ESMFold requires a valid protein sequence of 1 to 400 amino acids.")
        heartbeat(job, 10, "Submitting sequence to public ESMFold inference")
        raw = request("https://api.esmatlas.com/foldSequence/v1/pdb/", "POST", sequence.encode(),
                      {"Content-Type": "text/plain", "Accept": "text/plain"}, 180)
        pdb = raw.decode("utf-8", errors="replace")
        atom_lines = [line for line in pdb.splitlines() if line.startswith("ATOM  ") and len(line) >= 66]
        if not atom_lines:
            raise RuntimeError("ESMFold did not return a PDB model with atom coordinates.")
        residue_confidence = {}
        for line in atom_lines:
            try: residue_confidence.setdefault(line[21:27], float(line[60:66].strip()))
            except ValueError: pass
        confidence = list(residue_confidence.values())
        mean_plddt = round(sum(confidence) / len(confidence), 2) if confidence else None
        sequence_hash = hashlib.sha256(sequence.encode()).hexdigest()
        files.append(store(job, "esmfold-predicted-model.pdb", pdb.encode(), "chemical/x-pdb",
                           "protein_structure", "ESMFold de novo predicted structure",
                           {"source": "ESM Atlas public inference API", "model": "ESMFold",
                            "sequence_sha256": sequence_hash, "sequence_length": len(sequence),
                            "mean_plddt": mean_plddt}))
        metadata = {"engine": "ESMFold", "source": "ESM Atlas public inference API",
                    "sequence_length": len(sequence), "atom_record_count": len(atom_lines),
                    "mean_plddt": mean_plddt, "sequence_sha256": sequence_hash,
                    "interpretation": "Predicted monomer structure. pLDDT is a local confidence estimate, not experimental validation or proof of correct oligomeric state."}
        warnings = ["The public ESMFold endpoint is rate-limited and is not a dedicated MARKOS BIO GPU deployment.",
                    "Prediction quality may be reduced for long, disordered, multi-domain or oligomeric proteins."]

    elif engine == "iedb_bcell":
        sequence = str(snap.get("sequence", "")).replace(" ", "").replace("\n", "").replace("\r", "").upper()
        if not sequence or len(sequence) > 100000 or any(aa not in "ACDEFGHIKLMNPQRSTVWYBXZJUO*" for aa in sequence):
            raise ValueError("A valid protein sequence of 1 to 100000 residues is required.")
        if engine == "iedb_bcell":
            method = str(params.get("method", "Bepipred-2.0"))
            allowed_methods = ("Bepipred", "Bepipred-2.0", "Emini", "Chou-Fasman", "Karplus-Schulz", "Kolaskar-Tongaonkar", "Parker")
            if method not in allowed_methods:
                raise ValueError("Unsupported IEDB B-cell predictor method.")
            form = urllib.parse.urlencode({"method": method, "sequence_text": sequence}).encode()
            heartbeat(job, 15, "Submitting IEDB linear B-cell epitope prediction")
            raw = request("https://tools-cluster-interface.iedb.org/tools_api/bcell/", "POST", form,
                          {"Content-Type": "application/x-www-form-urlencoded"}, 150)
            text_result = raw.decode("utf-8", errors="replace").strip()
            if not text_result or "\t" not in text_result.splitlines()[0]:
                raise RuntimeError("IEDB B-cell service returned a non-tabular response: " + text_result[:300])
            rows = list(csv.DictReader(io.StringIO(text_result), delimiter="\t"))
            residues = []
            for row in rows:
                try: score = float(row.get("Score", ""))
                except (ValueError, TypeError): score = None
                residues.append({"position": row.get("Position"), "residue": row.get("Residue"),
                                 "score": score, "epitope": row.get("Assignment") == "E"})
            regions, start = [], None
            for index, residue in enumerate(residues + [{"epitope": False}]):
                if residue["epitope"] and start is None: start = index
                elif not residue["epitope"] and start is not None:
                    segment = residues[start:index]
                    scores = [item["score"] for item in segment if item["score"] is not None]
                    regions.append({"start": segment[0]["position"], "end": segment[-1]["position"],
                                    "peptide": "".join(item["residue"] or "" for item in segment),
                                    "mean_score": round(sum(scores) / len(scores), 4) if scores else None})
                    start = None
            metadata = {"engine": "IEDB B-cell Analysis Resource", "method": method,
                        "sequence_length": len(sequence), "residue_count": len(residues),
                        "predicted_linear_epitope_regions": regions,
                        "interpretation": ("BepiPred methods estimate linear B-cell epitope propensity; scale-based methods estimate correlated properties such as accessibility, flexibility, hydrophilicity or beta-turn propensity. None establishes antibody binding or protective immunity.")}
            content = json.dumps({"metadata": metadata, "per_residue": residues}, separators=(",", ":")).encode()
            files.append(store(job, "iedb-bcell-results.json", content, "application/json", "other",
                               "IEDB B-cell per-residue scores and predicted regions",
                               {"source": "IEDB Analysis Resource", "method": method, "sequence_sha256": hashlib.sha256(sequence.encode()).hexdigest()}))
            warnings = ["Linear sequence-based B-cell predictions do not assess conformational epitopes on a folded antigen.",
                        "Predicted regions require structural, accessibility and experimental validation."]
        metadata["sequence_sha256"] = hashlib.sha256(sequence.encode()).hexdigest()
        metadata["source"] = "IEDB Analysis Resource"

    elif engine == "population_coverage":
        result = calculate_population_coverage(snap)
        metadata = {"engine": "MARKOS BIO population coverage estimator", **result}
        warnings = list(result.get("assumptions") or [])
        content = json.dumps(metadata, separators=(",", ":")).encode()
        files.append(store(job, "population-coverage-results.json", content, "application/json", "other",
                           "Population coverage estimate by supplied HLA frequency dataset",
                           {"engine": metadata["engine"], "method": result.get("method"),
                            "frequency_source": result.get("frequency_source")}))

    elif engine in ("iedb_processing", "iedb_mhcnp"):
        sequence = str(snap.get("sequence", "")).replace(" ", "").replace("\n", "").replace("\r", "").upper()
        if not sequence or len(sequence) > 100000 or any(aa not in "ACDEFGHIKLMNPQRSTVWY" for aa in sequence):
            raise ValueError("IEDB processing/MHC-NP requires an unambiguous protein sequence of 1 to 100000 amino acids.")
        allele = str(snap.get("allele", "")).strip()
        length = int(params.get("peptide_length", 9))
        if not allele.startswith(("HLA-", "H-2-")):
            raise ValueError("A supported HLA or H-2 allele is required.")
        if engine == "iedb_processing":
            method = str(params.get("method", "recommended"))
            allowed = ("recommended", "netmhcpan", "ann", "smmpmbec", "smm", "comblib_sidney2008", "netmhccons", "pickpocket")
            if method not in allowed or not 8 <= length <= 14:
                raise ValueError("IEDB processing supports the documented methods and peptide lengths 8–14.")
            endpoint = "processing"
            form_values = {"method": method, "sequence_text": sequence, "allele": allele, "length": str(length),
                           "proteasome": str(params.get("proteasome", "immuno"))}
            label = "IEDB MHC-I antigen processing predictions"
            interpretation = "IEDB MHC-I processing combines antigen-processing components such as proteasomal cleavage, TAP transport and MHC-I presentation. Scores are model outputs, not measured antigen presentation or immunogenicity."
        else:
            method = str(params.get("method", "mhcnp"))
            allowed_alleles = {"HLA-A*02:01", "HLA-B*07:02", "HLA-B*35:01", "HLA-B*44:03", "HLA-B*53:01", "HLA-B*57:01", "H-2-Db", "H-2-Kb"}
            if method not in ("mhcnp", "netmhcpan") or allele not in allowed_alleles or not 8 <= length <= 11:
                raise ValueError("IEDB MHC-NP supports a documented subset of alleles and peptide lengths 8–11.")
            endpoint = "mhcnp"
            form_values = {"method": method, "sequence_text": sequence, "allele": allele, "length": str(length)}
            label = "IEDB MHC-NP naturally processed peptide predictions"
            interpretation = "MHC-NP estimates naturally processed MHC-I ligands from eluted-ligand training data; this is not a direct experimental assay of the submitted sample."
        heartbeat(job, 15, "Submitting IEDB " + endpoint + " prediction")
        form = urllib.parse.urlencode(form_values).encode()
        raw = request("https://tools-cluster-interface.iedb.org/tools_api/" + endpoint + "/", "POST", form,
                      {"Content-Type": "application/x-www-form-urlencoded"}, 240)
        text_result = raw.decode("utf-8", errors="replace").strip()
        if not text_result or "\t" not in text_result.splitlines()[0]:
            raise RuntimeError("IEDB " + endpoint + " service returned a non-tabular response: " + text_result[:300])
        rows = list(csv.DictReader(io.StringIO(text_result), delimiter="\t"))
        if not rows:
            raise RuntimeError("IEDB " + endpoint + " returned no prediction rows.")
        metadata = {"engine": "IEDB " + endpoint, "method": method, "allele": allele,
                    "peptide_length": length, "prediction_count": len(rows),
                    "sequence_sha256": hashlib.sha256(sequence.encode()).hexdigest(),
                    "interpretation": interpretation}
        content = json.dumps({"metadata": metadata, "predictions": rows, "raw_tsv": text_result}, separators=(",", ":")).encode()
        files.append(store(job, endpoint + "-results.json", content, "application/json", "other", label,
                           {"source": "IEDB Analysis Resource Tools API", "endpoint": endpoint,
                            "method": method, "allele": allele, "peptide_length": length,
                            "sequence_sha256": metadata["sequence_sha256"]}))
        warnings = ["Results are retained as returned by IEDB; inspect the documented column definitions before comparing scores across methods.",
                    "Computational predictions do not establish T-cell activation, immunogenicity, clinical protection or vaccine efficacy."]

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

    if engine == "ligand_preparation" and snap.get("screening_batch_id"):
        if not prepared_ligand_pdbqt:
            raise RuntimeError("RDKit/Meeko did not produce a docking-ready ligand PDBQT; Vina was not queued.")
        preparation = {
            "engine": (metadata.get("docking_preparation") or {}).get("preparation_engine") or "Meeko",
            "rdkit_version": (metadata.get("software") or {}).get("version"),
            "force_field": (metadata.get("three_dimensional_conformer") or {}).get("force_field"),
            "random_seed": (metadata.get("docking_preparation") or {}).get("random_seed"),
            "ligand_pdbqt_sha256": hashlib.sha256(prepared_ligand_pdbqt.encode("utf-8")).hexdigest(),
            "conformer_generated": bool((metadata.get("three_dimensional_conformer") or {}).get("generated")),
        }
        vina_job_id = enqueue_vina_after_ligand_preparation(job, prepared_ligand_pdbqt, preparation)
        metadata["autodock_vina_job_id"] = vina_job_id
    finish(job, "succeeded", metadata, files, warnings)
    batch_id = snap.get("screening_batch_id")
    batch_item_id = snap.get("screening_batch_item_id")
    if engine == "autodock_vina" and batch_id and batch_item_id:
        energies = metadata.get("energies") or []
        best_affinity = None
        try:
            best_affinity = float(energies[0][0])
        except (TypeError, ValueError, IndexError, KeyError):
            warnings.append("Vina completed but did not return a parseable best-pose affinity.")
        patch = {"execution_status": "completed", "affinity_kcal": best_affinity,
                 "completed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                 "worker_error": None}
        request(BASE + "/rest/v1/screening_batch_items?id=eq." + urllib.parse.quote(str(batch_item_id))
                + "&organisation_id=eq." + urllib.parse.quote(str(job["organisation_id"])),
                "PATCH", patch, headers({"Content-Type": "application/json", "Prefer": "return=minimal"}), 30)
        refresh_batch_counts(str(batch_id), str(job["organisation_id"]))
    log.info("Job %s succeeded; stored %s artefact(s)", job["id"], len(files))

def refresh_batch_counts(batch_id, organisation_id):
    query = ("organisation_id=eq." + urllib.parse.quote(organisation_id)
             + "&batch_id=eq." + urllib.parse.quote(batch_id)
             + "&select=execution_status")
    raw = request(BASE + "/rest/v1/screening_batch_items?" + query, headers=headers(), timeout=30)
    rows = json.loads(raw)
    completed = sum(1 for row in rows if row.get("execution_status") == "completed")
    failed = sum(1 for row in rows if row.get("execution_status") == "failed")
    pending = sum(1 for row in rows if row.get("execution_status") in ("pending", "queued", "running"))
    status = "running" if pending else ("completed" if completed else "failed")
    patch = {"completed_ligands": completed, "failed_ligands": failed, "status": status,
             "completed_at": datetime.datetime.now(datetime.timezone.utc).isoformat() if not pending else None}
    request(BASE + "/rest/v1/screening_batches?id=eq." + urllib.parse.quote(batch_id)
            + "&organisation_id=eq." + urllib.parse.quote(organisation_id),
            "PATCH", patch, headers({"Content-Type": "application/json", "Prefer": "return=minimal"}), 30)

def process(job):
    snap = job.get("input_snapshot") or {}
    try:
        execute(job)
    except Exception as exc:
        log.exception("Job %s failed", job.get("id"))
        try:
            finish(job, "failed", {"worker_id": WORKER}, [], [], (type(exc).__name__ + ": " + str(exc))[:1800])
            if snap.get("screening_batch_id") and snap.get("screening_batch_item_id"):
                patch = {"execution_status": "failed", "worker_error": (type(exc).__name__ + ": " + str(exc))[:1000],
                         "completed_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}
                request(BASE + "/rest/v1/screening_batch_items?id=eq." + urllib.parse.quote(str(snap["screening_batch_item_id"]))
                        + "&organisation_id=eq." + urllib.parse.quote(str(job["organisation_id"])),
                        "PATCH", patch, headers({"Content-Type": "application/json", "Prefer": "return=minimal"}), 30)
                refresh_batch_counts(str(snap["screening_batch_id"]), str(job["organisation_id"]))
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
