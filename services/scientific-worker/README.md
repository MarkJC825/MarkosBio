# MARKOS BIO Scientific Worker

A CPU-oriented consumer for the shared scientific engine job ledger.

## Supported adapters

- AlphaFold DB retrieval: fetches existing PDB models by UniProt accession, stores coordinates in the private scientific-artifacts bucket, and registers checksummed research artefacts.
- ESMFold de novo prediction: submits sequences up to 400 residues to the public ESM Atlas inference API and stores returned PDB coordinates with sequence hash and mean pLDDT metadata. This uses an external public GPU inference service, not a MARKOS BIO GPU deployment.
- IEDB linear B-cell epitope prediction: runs the documented IEDB Analysis Resource B-cell endpoint using BepiPred 2.0 or scale-based methods (Emini, Chou-Fasman, Karplus-Schulz, Kolaskar-Tongaonkar, Parker), and stores per-residue scores and contiguous predicted regions.
- IEDB MHC-I processing: calls the documented processing endpoint with method, HLA allele, peptide length and proteasome selection; preserves the full returned prediction table.
- IEDB MHC-NP: calls the documented naturally processed ligand endpoint for its supported allele/length combinations and preserves the full returned prediction table.
- Population coverage estimate: calculates an explicitly labelled Hardy-Weinberg, independent-locus approximation from researcher-supplied HLA allele frequencies and epitope restrictions. This is not the official IEDB Population Coverage algorithm.
- RDKit ligand analysis: calls the existing RDKit service to calculate identifiers/descriptors and generate a 3D MolBlock conformer. This is not PDBQT and is not docking-ready.
- AutoDock Vina: submits already prepared receptor and ligand PDBQT inputs to the shared molecular-informatics service and stores returned poses.
- OpenMM molecular dynamics: executes bounded CPU simulations from already parameterised Amber prmtop/inpcrd systems and stores DCD trajectories, final-frame PDB and thermodynamic time series.

MHC-I/MHC-II binding prediction remains available in the dedicated IEDB workspace through the IEDB Next-Generation Tools API. The selectable methods are documented in the application. MHC-I processing and MHC-NP use the official documented legacy REST endpoints; MHC-NP has a restricted supported allele set. Conformational B-cell prediction (ElliPro/DiscoTope) remains unimplemented. The population coverage adapter is an independent-locus approximation and must not be represented as equivalent to IEDB outputs. The OpenMM adapter does not parameterise systems: receptor/ligand force-field assignment, protonation, solvent/ion preparation and Amber topology generation must be completed and reviewed upstream.

## Required environment

- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (server-side secret only; never expose to a browser)
- SCIENTIFIC_WORKER_ID (unique identifier per worker instance)

Optional:
- CHEMISTRY_SERVICE_URL and CHEMISTRY_SERVICE_TOKEN
- The Vina adapter reuses CHEMISTRY_SERVICE_URL and CHEMISTRY_SERVICE_TOKEN.
- SCIENTIFIC_WORKER_POLL_SECONDS (default 10)
- SCIENTIFIC_WORKER_LEASE_SECONDS (default 600; bounded 60–3600)
- LOG_LEVEL (default INFO)

## Queue and storage contract

The worker calls service-role-only PostgREST RPCs to claim only supported engine keys. Claims use row locks and leases. Heartbeats extend the current lease; completion is rejected if the worker no longer owns an unexpired lease. Expired leases can be requeued with bounded exponential backoff.

Artifacts are stored privately at:
organisation UUID / programme UUID or unassigned / job UUID / filename.

The database registers each artifact with SHA-256 checksum, MIME type, byte count, engine job, and provenance. Authenticated storage access is constrained by the organisation UUID in the first path segment.

## Run

Build from this directory:
- docker build -t markos-scientific-worker .
- docker run --rm --env-file .env markos-scientific-worker

## Production deployment and verification

The repository's production Railway environment currently runs this worker from `main` under `/services/scientific-worker`. The deployed service is configured with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SCIENTIFIC_WORKER_ID`, `SCIENTIFIC_WORKER_POLL_SECONDS`, `SCIENTIFIC_WORKER_LEASE_SECONDS`, `CHEMISTRY_SERVICE_URL`, `CHEMISTRY_SERVICE_TOKEN` and `LOG_LEVEL`. Secret values are intentionally not documented here.

The worker polls the `scientific_engine_jobs` ledger and currently claims `alphafold_retrieval`, `ligand_preparation`, `autodock_vina`, `molecular_dynamics`, `protein_structure_prediction`, `iedb_bcell`, `iedb_processing`, `iedb_mhcnp` and `population_coverage`. MHC-I/MHC-II binding prediction is handled by the dedicated IEDB workspace integration, not this worker queue.

Infrastructure health and scientific execution are separate checks. A live Railway service and successful container deployment do not prove that a particular engine has completed a production job. At the latest audit, the production ledger contained no scientific jobs, lifecycle events or registered research artefacts. Do not claim end-to-end production execution until a representative job has been submitted, claimed, completed and its output retrieved from private storage and the research workspace.

The GitHub Actions workflow runs the Next.js production build, RDKit regression tests, scientific-worker compilation, OpenMM CPU tests and the scientific-worker Docker build on pushes to `main`. Run locally from the repository root with `python -m unittest discover -s services/scientific-worker/tests -v` after installing `openmm==8.2.0`.

## Scientific limits

- AlphaFold DB retrieval is not de novo structure prediction.
- ESMFold is a genuine sequence-to-structure prediction adapter, but uses a public external inference endpoint with rate limits and a 400-residue cap; long, disordered, multimeric and membrane proteins require additional evaluation.
- IEDB MHC-I/MHC-II binding, processing, MHC-NP and B-cell outputs are computational predictions, not evidence of immunogenicity, antibody binding or protective immunity. Scale-based B-cell methods estimate correlated physicochemical properties rather than epitope likelihood itself.
- Population coverage uses Hardy-Weinberg equilibrium and independent loci. It does not model haplotype linkage disequilibrium, PC90, or IEDB-specific calculations. Its validity depends on the completeness and representativeness of the supplied frequencies.
- An RDKit conformer is not a docking-ready PDBQT ligand.
- Vina requires prepared PDBQT inputs and a reviewed binding-site box.
- Docking scores are approximate scoring-function outputs, not measured binding free energies.
- OpenMM runs are capped CPU development simulations. They do not replace validated production protocols, replicate runs, convergence assessment or specialist interpretation.\n- Wet-lab experiments are not executed by this worker.
