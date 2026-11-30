# MARKOS BIO Cheminformatics Service

A separately deployable RDKit service for deterministic molecular representation and early-stage cheminformatics.

## Endpoints
- `GET /health`: service and RDKit version.
- `POST /v1/chemistry/standardise`: sanitise a SMILES and return canonical isomeric/non-isomeric SMILES, InChI, InChIKey, formula, descriptors and optional SVG depiction.
- `POST /v1/chemistry/descriptors`: molecular descriptors only.
- `POST /v1/chemistry/batch`: process up to 250 submitted SMILES, reporting invalid inputs individually.
- `POST /v1/chemistry/similarity`: Morgan fingerprint Tanimoto similarity against up to 250 reference structures.

## Authentication\n\nSet a high-entropy `CHEMISTRY_SERVICE_TOKEN` in the container environment. All chemistry endpoints except `/health` require `Authorization: Bearer <token>`. The Vercel proxy keeps this token server-side as `CHEMINFORMATICS_SERVICE_TOKEN`; never expose it as a `NEXT_PUBLIC_*` variable.\n\n## Run locally
```bash
docker build -t markos-cheminformatics .
docker run --rm -p 8080:8080 -e CHEMISTRY_SERVICE_TOKEN="replace-with-a-long-random-secret" markos-cheminformatics
```
Open `http://localhost:8080/docs` for the interactive API reference.

## Example
```bash
curl -X POST http://localhost:8080/v1/chemistry/standardise \
  -H 'Content-Type: application/json' \
  -d '{"smiles":"CCO","include_2d":true}'
```

## Scientific and operational limits
- The initial pipeline sanitises and serialises molecules. It does not perform salt stripping, tautomer canonicalisation, charge normalisation, stereochemical resolution or parent-compound selection.
- RDKit descriptors are calculated properties, not measured experimental values.
- Morgan/Tanimoto similarity is a structural comparison, not proof of shared pharmacology, target activity, safety, efficacy or patent novelty.
- No docking, pharmacophore modelling, molecular dynamics or biological prediction is performed here.
- The service does not persist submitted structures. The calling application must preserve source provenance and versioned outputs.
- Before production, add authentication/service-to-service credentials, request quotas, observability, pinned dependency lockfile, security scanning and integration tests.
