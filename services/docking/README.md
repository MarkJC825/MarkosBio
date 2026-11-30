# MARKOS BIO Docking Engine

A separately hosted AutoDock Vina execution service. It is not deployed to Vercel.

## Runtime

- Python 3.11
- FastAPI
- AutoDock Vina Python bindings
- One CPU worker per request

## Required environment

- `MARKOS_DOCKING_TOKEN`: long random bearer token. The service refuses docking requests if unset.

## Run locally

```bash
docker build -t markos-docking .
docker run --rm -p 8080:8080 -e MARKOS_DOCKING_TOKEN='replace-with-a-long-random-secret' markos-docking
```

Health check: `GET /health`.

## Execute

POST `/v1/dock` with a bearer token and JSON body:

- `receptor_pdbqt`: prepared receptor PDBQT text
- `ligand_pdbqt`: prepared ligand PDBQT text
- `center`: [x,y,z] in angstroms
- `size`: [x,y,z] box dimensions in angstroms (each <= 40)
- `exhaustiveness`, `num_modes`, `energy_range`, `seed`

The endpoint validates file shape and bounds, runs Vina in a temporary directory, and returns poses, scores, parameter provenance and SHA-256 fingerprints of the exact inputs.

## Scientific and operational limits

- Inputs must already be prepared PDBQT. This service does not add hydrogens, assign protonation states, repair missing residues, prepare cofactors, or convert ligand formats.
- The API is synchronous and intended only for controlled low-volume development. Production use needs a durable job queue, persistent object storage, per-tenant quotas, worker isolation, monitoring, and request timeouts enforced by the hosting platform.
- Do not expose this service publicly without TLS, strong secret management, rate limiting and network restrictions.
- Vina scores are approximate computational estimates, not experimental affinities or evidence of biological activity.
