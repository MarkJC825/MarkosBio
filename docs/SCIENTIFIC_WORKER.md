# Scientific execution worker and artifact contract

## What is implemented

Migrations 0033–0036 add:
- bounded retry counters, priority, availability time, worker lease owner/expiry, heartbeat and progress fields to scientific_engine_jobs;
- append-only organisation-scoped job lifecycle events;
- atomic queue claiming using PostgreSQL row locks and SKIP LOCKED;
- lease expiry recovery with bounded exponential backoff;
- service-role-only PostgREST RPCs for claiming, heartbeat and completion;
- an engine allow-list claim function so a CPU worker cannot claim GPU/MD jobs it does not support;
- a private scientific-artifacts Storage bucket with organisation-scoped object policies.

The SQL lifecycle was exercised against the connected Supabase project with a temporary job: claim, heartbeat, completion, event history, lease expiry recovery and worker-only RPC privileges passed. Test rows were deleted after the check.

## CPU worker adapters

The worker container at services/scientific-worker supports:
1. AlphaFold DB retrieval by UniProt accession, including downloading PDB coordinate files and registering them as private research artifacts.
2. RDKit ligand graph analysis and 3D MolBlock conformer generation through the existing RDKit service.
3. AutoDock Vina execution for already prepared receptor and ligand PDBQT inputs, with pose-file persistence.

It does not perform de novo structure prediction, MHC/epitope prediction, full ligand/receptor PDBQT preparation or molecular dynamics. The IEDB workflow remains a separate external prediction submission. These unsupported job types are deliberately not claimed by the CPU worker.

## Required worker deployment configuration

A separate worker process requires:
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- SCIENTIFIC_WORKER_ID

Optional:
- CHEMISTRY_SERVICE_URL and CHEMISTRY_SERVICE_TOKEN
- DOCKING_SERVICE_URL and DOCKING_SERVICE_TOKEN

The service-role key must only exist in the worker's server-side secret store. Never add it to NEXT_PUBLIC variables, source control, client code or logs.

The worker has not been deployed. The current Railway project contains the RDKit service only. A continuously polling worker can consume compute, so it has not been provisioned without a verified no-cost allowance. The worker code and Dockerfile are ready for deployment once the current plan and resource impact are confirmed.

## Artifact storage

The private bucket is scientific-artifacts. Object paths are:
organisation UUID / programme UUID or unassigned / job UUID / filename.

The database artifact registry stores the source job, programme, checksum, MIME type, size and provenance. Authenticated access is scoped by the organisation UUID in the object path. The worker uploads files and then creates their research_artifacts row.

## Operational boundaries

- A queued job is not evidence that an engine has run.
- A job can only be marked succeeded after an adapter returns successfully and output metadata/artifacts are persisted.
- Worker lease loss prevents stale workers from writing a completion result.
- Expired leases are recoverable; the worker must not blindly resubmit a timed-out upstream call.
- AlphaFold DB retrieval is not de novo prediction.
- RDKit conformers are not docking-ready PDBQT.
- Vina requires prepared PDBQT inputs and a reviewed binding-site box.
- Docking scores are approximate computational estimates, not measured affinities or proof of efficacy.
- MD and wet-lab experiments require separate specialist engines, facilities, personnel, approvals and validated methods.
