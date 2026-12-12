# Integrated scientific workflow delivery plan

## Shared workflow foundation

Phase 6 introduces a persistent scientific execution ledger, prioritised candidate records, research artefact registry and explicit artefact relationships. These are organisation-scoped, programme-linked and governed by row-level security. They preserve input snapshots, engine versions, output manifests, warnings and researcher decisions.

### Engine job lifecycle
`queued → submitted → running → succeeded → review_required`, with `failed` and `cancelled` terminal alternatives. A job is only marked succeeded after the external engine reports success and its output manifest is persisted. A web request timeout is not a job failure and must not trigger blind resubmission.

### Connected outputs
Every output should become a programme-linked research artefact with checksum, MIME type, storage reference, engine job and candidate reference. Explicit links describe whether one artefact was derived from, supports, contradicts, validates, supersedes or was compared with another. Existing evidence relationships remain available for broader research records.

## Phase 1 — Immunoinformatics results and review
- Paginated full results and configurable percentile-rank shortlist are implemented in the immunoinformatics workspace.
- Full raw prediction payload remains available.
- Candidate review records are being standardised in `scientific_candidates`.
- Ranking is explicitly a screening heuristic, not immunogenicity proof.
- MHC-I and MHC-II expose selectable IEDB Next-Generation predictor methods, with full result tables and researcher-reviewed candidate hand-off.
- Queued IEDB B-cell analysis supports BepiPred 2.0 and scale-based linear methods, preserving per-residue scores and contiguous candidate regions.
- Queued IEDB MHC-I processing and MHC-NP adapters use documented IEDB REST endpoints and preserve complete result tables.
- Population coverage estimation is available using researcher-supplied HLA frequencies and an explicitly labelled Hardy-Weinberg, independent-locus approximation; it is not the official IEDB calculation.
- Structure-based conformational B-cell methods (ElliPro/DiscoTope) and validated MHC-I immunogenicity prediction remain outstanding.

## Phase 2 — Protein structure
- Existing structure parser remains a data-integrity inspector, not a structure-quality validator.
- New authenticated AlphaFold DB retrieval by UniProt accession is available through `/structure-prediction`; retrieval jobs are recorded with accession, source and model version.
- ESMFold sequence-to-structure prediction is now implemented through the public ESM Atlas inference API, with a 400-residue request limit, PDB output, sequence SHA-256, mean pLDDT summary and private biological-record persistence. A worker adapter also stores PDB outputs as checksummed research artefacts. This is genuine de novo prediction, but it relies on a public external inference endpoint rather than a MARKOS BIO GPU deployment; rate limits, request timeouts and monomer-model limitations remain.
- Structure-file ingestion into private storage, visualisation, chain selection, biological assembly and confidence-aware review remain required for full end-to-end structure management.

## Phase 2b — Additional immunoinformatics engines
- IEDB MHC-I and MHC-II methods are selectable through the Next-Generation Tools API integration.
- A queued BepiPred adapter returns per-residue scores and contiguous linear B-cell epitope regions.
- Population coverage can be estimated from researcher-supplied HLA allele frequencies using a transparent Hardy-Weinberg, independent-locus approximation.
- The local population coverage estimate is not the official IEDB implementation: it does not model haplotype linkage disequilibrium or PC90. The supplied frequency source/version and its population representativeness must be reviewed.
- Structure-based conformational B-cell prediction (ElliPro/DiscoTope) and validated antigen-processing/immunogenicity adapters remain outstanding.

## Phase 3 — Docking
- The Railway production environment has a separately provisioned `vina-docking-engine` service exposing the authenticated AutoDock Vina execution endpoint at `/v1/dock`, accepting prepared PDBQT receptor and ligand inputs. The `rdkit-cheminformatics` service remains separate for molecular informatics and ligand preparation.
- The current web proxy is synchronous and has a short request timeout; it is suitable only for short development runs.
- Full docking requires validated receptor preparation, ligand protonation/tautomer/stereochemistry handling, conformer generation, PDBQT conversion, binding-site inspection, durable background execution, private output storage and pose review.
- Open Babel/Meeko/AutoDockTools-compatible preparation should be integrated only with documented preparation decisions and tested reference structures. No automatic preparation should silently choose protonation, missing residues, cofactors or water treatment.

## Phase 4 — Molecular dynamics
- An OpenMM or GROMACS worker is an external scientific compute service, not a Vercel route.
- The workflow must begin with a prepared and parameterised complex, explicit force field, water/ion model, constraints, temperature/pressure, timestep, equilibration and production settings.
- Outputs include topology, trajectory, checkpoints, logs and analysis metrics. Large files belong in private object storage with checksums.
- Docking poses do not automatically constitute valid MD starting systems. Ligand parameterisation and system validation require specialist methods.
- The OpenMM CPU adapter is implemented and connected to the `molecular_dynamics` job key in the shared ledger. A real public Amber alanine-dipeptide CPU smoke test passes in CI and verifies minimisation, equilibration, production, DCD trajectory, final PDB and thermodynamic CSV output. This validates the simulation software path, not a therapeutic protein-ligand system.
- The Railway production environment currently has live `scientific-worker`, `vina-docking-engine` and `rdkit-cheminformatics` services. The latest deployment for each service reports `SUCCESS`; the worker is configured against the Supabase queue and the Vina/RDKit endpoints. A successful deployment is not, by itself, proof that every engine adapter or scientific use case is operational.
- Job input metadata is limited to 512 KB. Larger inputs must be stored as private research artefacts and referenced by ID. Automated system preparation, ligand parameterisation, reference-complex regression runs and end-to-end authenticated acceptance testing remain outstanding.

## Phase 5 — Experimental validation
- Existing experiments and assay_results tables already hold protocols, controls, replicate metadata, observations and quality flags.
- Migration 0032 adds sample manifest, instrument metadata, quality-control metadata, ethics/biosafety references and independent reviewer status to experiment records.
- Experimental work must be conducted by appropriately qualified laboratories under applicable ethics, biosafety and quality systems. MARKOS BIO records and analyses results; it does not perform wet-lab work.
- Patient-identifiable information must not be entered into this development workspace. Sample manifests should use coded identifiers.

## Phase 6 — Connected research outputs
- New research artefacts and explicit artifact-to-artifact relationships provide the common output graph for structures, docking poses, MD trajectories, epitope shortlists and experimental datasets.
- Candidate records preserve source analysis, rank, method, explanation, evidence class and independent researcher disposition.
- The final integrated dossier should show the path from programme → biological input → computational job → candidate → structure/docking/MD outputs → experiment/assay evidence → reviewer decision, while retaining negative and inconclusive findings.

## External prerequisites and deployment boundary

The following cannot be truthfully marked complete from repository code alone:
1. A GPU-backed structure prediction worker and its model/data licensing.
2. A complete receptor/ligand preparation pipeline and validated docking reference set.
3. Fully validated OpenMM/GROMACS production protocols, force-field coverage and reference-complex regression fixtures. The shared queue, worker service and private object storage infrastructure are deployed, but each scientific engine still requires its own validated execution fixtures.
4. Instrument/vendor integrations, laboratory partnerships, ethics and biosafety approvals.
5. Authenticated end-to-end acceptance testing of all jobs and artefact downloads.

The codebase can provide the shared contracts, data model, interfaces and integration points. Production operation requires those external services and credentials to be provisioned and tested.


## Workflow-job orchestration contract (December 2026)

Workflow-linked scientific jobs now use a single database transaction to validate organisation, project, workflow-step ownership, engine allowlisting, prerequisites, required facts and idempotency; insert the immutable input snapshot and SHA-256 digest; and set both `scientific_engine_jobs.workflow_step_id` and `scientific_workflow_steps.engine_job_id` while moving the step to `queued`. Direct authenticated inserts are limited to standalone jobs so workflow-linked jobs cannot bypass this transaction.

The worker lifecycle is mirrored back to the linked workflow step:
- `queued → running` when a worker claims the job.
- Retryable execution failures return the job to `queued` while the workflow step remains `running`; the job attempt counter and backoff remain authoritative.
- `succeeded` and `review_required` jobs move the step to `review_required`, attach a job-result reference and current-attempt artifact references, and trigger downstream readiness recomputation.
- A terminal `failed` job moves the step to `failed` with a recorded failure rationale.
- A computational success never automatically marks a scientific review or decision as completed.

Worker artifact paths include the attempt number. Artifact rows use a unique job/storage-path key and an upsert, preventing duplicate rows on replay while retaining outputs from distinct attempts. Only artefacts from the terminal successful/review-required attempt are attached to the workflow output list.

The worker uses a narrowly scoped service-role transition path. Workflow identity and job links remain immutable; the service path can only synchronize the exact linked job and append its outputs. Authenticated users retain the existing role-based review, decision and waiver controls. The ratified-dossier checksum verifier now runs as SECURITY INVOKER under caller RLS rather than elevating privileges.

The corresponding Supabase migrations are:
- `20261212224109_atomic_scientific_workflow_job_orchestration`
- `20261212224233_fix_workflow_review_required_job_outcomes`
- `20261212224504_worker_workflow_readiness_recalculation`
- `20261212224557_idempotent_attempt_scoped_worker_artifacts`
- `20261212224649_invoker_safe_ratified_dossier_verification`
- `20261212224745_make_worker_artifact_upsert_index_inferable`
- `20261212225007_freeze_scientific_job_identity_for_workers`

The live Supabase schema has these migrations applied. At the time of the first post-migration integrity query, there were no workflow-linked job rows in the database, so the transaction and lifecycle path still requires a real authenticated end-to-end acceptance run against a newly created research workflow.
