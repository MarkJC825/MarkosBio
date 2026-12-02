# Scientific execution worker and artifact contract

## Implemented worker adapters

The dedicated worker process is implemented in `services/scientific-worker` and built from its Dockerfile. It polls the durable scientific job ledger, claims only its configured engine allow-list, renews worker leases, records lifecycle progress and persists output artifacts to the private `scientific-artifacts` bucket.

The current CPU worker code includes these adapters:

1. **AlphaFold DB retrieval** (`alphafold_retrieval`): retrieves an existing UniProt-linked model from AlphaFold Protein Structure Database. This is database retrieval, not de novo folding.
2. **Ligand preparation** (`ligand_preparation`): calls the configured RDKit chemistry service to analyse SMILES and request a 3D MolBlock conformer. The MolBlock is not docking-ready PDBQT.
3. **AutoDock Vina** (`autodock_vina`): calls the configured chemistry service for docking when prepared receptor and ligand PDBQT inputs and a reviewed binding-site box are supplied.
4. **ESMFold** (`protein_structure_prediction`): submits a validated protein sequence to the public ESM Atlas inference API and stores the returned PDB model. This is externally hosted inference, not a MARKOS BIO GPU deployment.
5. **IEDB B-cell analysis** (`iedb_bcell`): calls the IEDB Analysis Resource B-cell endpoint and stores per-residue scores and predicted linear regions.
6. **IEDB MHC processing and MHC-NP** (`iedb_processing`, `iedb_mhcnp`): calls the corresponding IEDB Tools API endpoints and stores returned prediction tables.
7. **Population coverage estimate** (`population_coverage`): runs MARKOS BIO's explicitly labelled Hardy-Weinberg independent-locus approximation using researcher-supplied HLA frequency data. This is not the official IEDB Population Coverage implementation.
8. **OpenMM molecular dynamics** (`molecular_dynamics`): runs bounded CPU MD for a supplied, already parameterised Amber prmtop/inpcrd system. It does not parameterise ligands, prepare systems, select force fields for the researcher or validate a production MD protocol.

The IEDB Next-Generation Tools MHC class I/II pipeline used by the interactive immunoinformatics workspace is a separate synchronous submit/retrieve integration. Saving its result creates a persistent immunoinformatics analysis record; the worker's IEDB adapters are separate job-ledger pathways.

## Worker deployment configuration

Required server-side environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SCIENTIFIC_WORKER_ID` (optional in code; a unique ID is generated when omitted, but an explicit stable service identity is recommended)

Optional variables:

- `SCIENTIFIC_WORKER_LEASE_SECONDS` (default 600; bounded 60–3600)
- `SCIENTIFIC_WORKER_POLL_SECONDS` (default 10; minimum 2)
- `LOG_LEVEL`
- `CHEMISTRY_SERVICE_URL`
- `CHEMISTRY_SERVICE_TOKEN`

The chemistry service URL and token are required for the ligand-preparation and Vina adapters. Ligand preparation uses RDKit ETKDGv3 plus Meeko atom typing/charge assignment to produce a PDBQT artifact when the submitted structure is supported. Vina uses the same chemistry service endpoint; there are no separate `DOCKING_SERVICE_URL` or `DOCKING_SERVICE_TOKEN` reads in the current worker implementation.

The Supabase service-role key must exist only in the worker's server-side secret store. Never add it to `NEXT_PUBLIC` variables, source control, client code or logs.

## Deployment status

The Docker worker is deployed as the `scientific-worker` service in the production Railway environment, alongside the `rdkit-cheminformatics` service. Both services track `MarkJC825/MarkosBio` on `main`; the worker uses `services/scientific-worker` as its root directory and has no public HTTP domain. The worker is configured with the Supabase service-role credential, chemistry service URL/token, lease and polling settings in Railway's server-side variable store. The service has one running replica. Monitor queue age, worker heartbeats, failure rates, resource consumption and upstream API availability before increasing throughput.

## Queue and artifact guarantees

Migrations 0033–0036 add bounded retries, priority, availability time, worker leases, heartbeat and progress fields; append-only organisation-scoped job lifecycle events; atomic queue claiming using PostgreSQL row locks and `SKIP LOCKED`; lease-expiry recovery; service-role-only worker RPCs; engine allow-list claiming; and a private organisation-scoped artifact bucket.

The worker stores artifacts under:

`organisation UUID / programme UUID or unassigned / job UUID / filename`

The artifact registry records source job, programme, project and workflow-step context, checksum, MIME type, size and provenance. Worker-generated artifacts inherit the source job's project/workflow identifiers. A job is marked successful only after its adapter returns and artifact persistence completes. A worker that loses its lease cannot successfully complete the job.

## Operational and scientific boundaries

- A queued job is not evidence that an engine has run.
- AlphaFold DB retrieval is not de novo prediction.
- ESMFold uses a public external inference endpoint and is subject to its availability and limits.
- RDKit conformers are not docking-ready PDBQT.
- Vina requires prepared PDBQT inputs and a reviewed binding-site box. Docking scores are approximate computational estimates, not measured affinities or proof of efficacy.
- IEDB predictions are hypotheses and do not establish antigen processing, immunogenicity, clinical protection or vaccine efficacy.
- Population coverage depends on supplied frequency data and modelling assumptions; it is not the official IEDB method.
- OpenMM requires a fully parameterised Amber system. A stable trajectory, RMSD or potential-energy value does not establish binding affinity, efficacy, safety or biological function.
- GPU-scale structure prediction, broad immunoinformatics workflows, full ligand/receptor preparation and wet-lab experiments require separate specialist engines, facilities, personnel, approvals and validated methods.
