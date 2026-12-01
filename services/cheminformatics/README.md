# MARKOS BIO Molecular Informatics Service

The single authoritative RDKit service for MARKOS BIO Discovery OS. It consolidates the former cheminformatics and ligand-preparation capabilities behind one API, one authentication contract and one deployment.

## Deploy and configure

Build this directory as the service root. The container listens on port 8080.

```bash
docker build -t markos-bio-molecular-informatics .
docker run --rm -p 8080:8080 \
  -e CHEMISTRY_SERVICE_TOKEN='replace-with-a-long-random-secret' \
  markos-bio-molecular-informatics
```

Configure the Next.js application using server-only environment variables:

- `CHEMINFORMATICS_SERVICE_URL`: base URL of this service.
- `CHEMINFORMATICS_SERVICE_TOKEN`: same secret as the service's `CHEMISTRY_SERVICE_TOKEN`.

Do not use a `NEXT_PUBLIC_*` variable for the token. Deploy behind TLS, rate limiting and network-level access controls. `GET /health` is unauthenticated; every computational endpoint requires a bearer token.

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | Service, API and RDKit versions |
| `POST /v1/chemistry/standardise` | Sanitisation, canonical SMILES, InChI/InChIKey, descriptors and optional SVG |
| `POST /v1/chemistry/descriptors` | Molecular identifiers and descriptors |
| `POST /v1/chemistry/batch` | Per-row standardisation for up to 500 SMILES |
| `POST /v1/chemistry/similarity` | Configurable Morgan/Tanimoto similarity against up to 500 reference SMILES |
| `POST /v1/ligands/analyse` | Identifiers, descriptors, Morgan fingerprint and optional reproducible ETKDGv3 conformer |
| `POST /v1/ligands/similarity` | Similarity search against named registry candidates |
| `POST /v1/ligands/batch-standardise` | Batch structure standardisation and duplicate screening against registry identities |
| `POST /v1/dock` | CPU AutoDock Vina execution from receptor and ligand PDBQT, with ranked poses, scores and input checksums |

### Example requests

Standardise and depict a molecule:

```bash
curl -X POST http://localhost:8080/v1/chemistry/standardise \
  -H 'Authorization: Bearer replace-with-a-long-random-secret' \
  -H 'Content-Type: application/json' \
  -d '{"smiles":"CCO","include_2d":true}'
```

Run AutoDock Vina using receptor and ligand files already prepared as PDBQT. The API validates atom records and grid dimensions, runs one CPU thread, and returns ranked poses, scores, parameters and input hashes. The service does not silently convert SMILES or PDB files to PDBQT; ligand/receptor preparation must be explicit and reviewed.

```bash
curl -X POST http://localhost:8080/v1/dock \\
  -H 'Authorization: Bearer replace-with-a-long-random-secret' \\
  -H 'Content-Type: application/json' \\
  --data-binary @dock-request.json
```

Generate ligand analysis and a seeded 3D conformer:

```bash
curl -X POST http://localhost:8080/v1/ligands/analyse \
  -H 'Authorization: Bearer replace-with-a-long-random-secret' \
  -H 'Content-Type: application/json' \
  -d '{"smiles":"CCO","generate_3d":true,"random_seed":2026}'
```

## Reproducibility and interpretation

- The input SHA-256, RDKit version, standardisation pipeline identifier, fingerprint settings and (when generated) conformer random seed are returned with relevant outputs.
- The current standardisation policy is deliberately conservative: RDKit parsing, sanitisation and canonical serialisation only. It does not strip salts, enumerate tautomers, normalise protonation/charge, select parent compounds or infer stereochemistry.
- Morgan/Tanimoto scores are structural similarity measures, not evidence of shared pharmacology, target engagement, efficacy, safety or patent novelty.
- A generated ETKDGv3 conformer is not a docking-ready ligand and is not PDBQT. Dedicated ligand preparation, protonation/tautomer decisions and charge assignment are still required before submitting `/v1/dock`.
- AutoDock Vina runs on one CPU thread with bounded box dimensions, exhaustiveness, pose count and input sizes. Docking scores are approximate ranking outputs, not measured binding free energies or evidence of biological activity.
- Descriptors are computed properties, not experimental measurements or a drug-likeness verdict.
- The service is stateless. The application must retain source records, parameters and outputs. Persistence is intentionally handled by the application/database layer, not by this compute service.

## Verification

Run the standard-library test suite from this directory:

```bash
python -m unittest discover -s tests -v
```
