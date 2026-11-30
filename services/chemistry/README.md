# Retired service path

This directory is retired. Its ligand-analysis, registry-similarity and batch-standardisation capabilities have been consolidated into the single authoritative service at `services/cheminformatics`.

Build and deploy only `services/cheminformatics`. Configure the service with `CHEMISTRY_SERVICE_TOKEN`; configure the Next.js server with `CHEMINFORMATICS_SERVICE_URL` and `CHEMINFORMATICS_SERVICE_TOKEN`.

Do not deploy this directory or restore a second RDKit service. The historical service implementation has been removed to prevent endpoint and authentication drift.
