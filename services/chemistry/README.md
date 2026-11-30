# MARKOS BIO RDKit ligand analysis service

## Local container
```bash
docker build -t markos-rdkit .
docker run --rm -p 8081:8081 -e MARKOS_CHEMISTRY_TOKEN='replace-with-a-long-random-secret' markos-rdkit
```

- `GET /health`
- `POST /v1/ligands/analyse` with bearer token and JSON `{"smiles":"CCO","generate_3d":true,"random_seed":2026}`

Returns canonical isomeric SMILES, InChI/InChIKey, molecular descriptors, Morgan fingerprint bits, optional ETKDGv3 conformer optimised with MMFF94, software version and submitted-input SHA-256.

This service does not infer protonation at physiological pH, enumerate tautomers, prepare PDBQT, or produce docking results. Its output is a reproducible cheminformatics analysis, not a biological activity prediction.

Configure the Next.js application with server-only environment variables:
- `CHEMINFORMATICS_SERVICE_URL`
- `CHEMINFORMATICS_SERVICE_TOKEN`

Do not expose the token to client-side code. Deploy behind TLS, rate limiting and appropriate access controls.
