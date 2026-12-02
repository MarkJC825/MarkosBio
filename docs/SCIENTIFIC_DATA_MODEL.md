# MARKOS BIO Discovery OS: scientific data model

## Current status

This document describes the live, production-oriented persistence model. The production Supabase database is the system of record for authenticated, organisation-scoped research workspaces. It is not accurate to describe the current platform globally as a browser-local-storage prototype or to say that its core migrations have not been applied.

The historical `0001_discovery_core` migration and early prototype documentation predate the persisted research workspaces. Do not edit already-applied migration files to correct historical comments. The Supabase migration ledger and live schema are authoritative for the deployed database state.

The production schema includes the therapeutic-discovery core, disease investigations, biological records, countermeasure research registers, evidence relationships, immutable record versions, research artefacts, scientific engine jobs, programme governance and the scientific workflow foundation. The workflow schema is persisted infrastructure; its existence alone does not mean all project/workflow user journeys or specialist scientific pathways are complete.

## System-of-record and persistence boundaries

- **Authenticated research records:** persisted in organisation-scoped PostgreSQL tables through server actions and Supabase clients. RLS and database constraints enforce access and referential integrity.
- **Research files and computational outputs:** stored in private object storage where the relevant workflow supports it. PostgreSQL stores metadata, ownership, checksums and references; authorised access uses signed URLs.
- **Scientific engine execution:** submitted to independently deployed compute services through the durable scientific job ledger. A queued job is not evidence that execution completed.
- **Workflow definitions and runs:** versioned templates, project/workflow instances, typed steps and append-only transition events are stored in PostgreSQL. Published template versions are immutable and instances pin their definition snapshot.
- **Legacy routes:** `/programme-governance` and `/stage-gates` redirect to the persisted `/research-governance` workspace. The candidate dossier is loaded through authenticated server actions and exports a client-generated JSON snapshot; it is not a separate local-storage database.
- **Local prototype data:** the legacy DemoProvider still persists explicitly local-mode prototype records in browser localStorage and supports JSON import/export. These records are browser-local, not shared, not the production system of record and must not be used for confidential, patient-identifiable or regulated research data. Persisted programme and registry modules explicitly use Supabase mode; local-mode modules must remain visibly labelled as such.
- **Transient browser state:** filters, open panels and unsaved form values are interface state, not authoritative research records.

Do not use the development workspace for confidential, patient-identifiable or regulated research data until institutional security, backup/restore, retention, access review and operational controls have been completed.

## Core entities and relationships

- **Organisation and membership:** tenant identity, users and organisation-specific roles.
- **Programme:** institutional or discovery programme context, scientific question, rationale and stage.
- **Disease investigation:** disease/pathogen research question, geographic and population context, sourced evidence and uncertainty.
- **Biological records and targets:** organism, gene/protein/sequence/structure context, validation metadata and links to disease investigations.
- **Countermeasure research records:** distinct vaccine, immunoinformatics and diagnostic registers; each retains discipline-specific evidence and limitations.
- **Therapeutic discovery:** targets, compounds, screening jobs/results, experiments, assay observations and candidate assessments.
- **Evidence:** source records, target/compound evidence and typed relationships between versioned research records.
- **Research artefacts:** files and computational outputs with provenance, checksums, ownership and typed links.
- **Scientific execution:** engine jobs, lifecycle events, worker leases and private output artefacts.
- **Governance:** programme charters, milestones, reviews, stage-gate decisions, record versions and audit events.
- **Scientific workflow foundation:** research projects, immutable versioned workflow templates, workflow instances, typed steps, dependency snapshots and append-only workflow events.

All tenant-owned records carry `organisation_id`. Relationships between tenant-owned records must include the organisation key in the foreign key, not merely rely on globally unique UUIDs or row-level security. Generic polymorphic references require an explicit registry/validation strategy and must not be treated as equivalent to a relational foreign key.

## Scientific provenance rules

1. Preserve submitted molecular or sequence representations separately from normalised or derived representations.
2. Store source references, accession identifiers, versions and checksums where possible.
3. Store software name/version and computational parameters with every computational job.
4. Distinguish computational hypotheses, literature-supported hypotheses, experimental observations, independently replicated observations, validated leads and preclinical candidates.
5. Preserve negative findings, assay exclusions, deviations and unresolved questions.
6. Never infer experimental validation, efficacy, safety or novelty from a docking score or predicted property.
7. A computational result is interpretable only with its method, input version, preparation steps, parameters and output provenance.
8. A workflow step is complete only when its defined completion and review requirements are satisfied; job submission alone is not completion.

## Tenant and access model

- Row-level security is enabled on public application tables.
- Membership and role checks are performed through private schema helper functions.
- Tenant-aware composite foreign keys prevent cross-organisation references between relational records.
- Workflow event writes are restricted to trusted server-side execution; authenticated members have read access.
- Immutable record versions and append-only audit histories preserve provenance.
- Private storage paths and signed URLs must be organisation-scoped and authorised.

RLS and tenant-aware foreign keys serve different purposes. RLS controls visibility and permitted operations. Composite foreign keys prevent invalid cross-tenant relationships even when a caller knows another record's UUID. Both are required.

## Application architecture

- **Next.js App Router + TypeScript:** web application and authenticated user-facing workflows.
- **Supabase Auth/Postgres/Storage:** identity, tenant-scoped persistence and protected research files.
- **RDKit and scientific services:** separate scientific execution services for chemistry and other specialist analyses.
- **Scientific compute:** isolated workers for long-running or resource-intensive workloads; do not run these in Vercel request handlers.
- **Object storage:** original files and computational artefacts, referenced by checksums and metadata in PostgreSQL.

## Remaining controls and limitations

Production database persistence does not by itself establish production-grade research governance or regulated-data readiness. Continue to verify:
- role-specific permissions for every mutation and trusted service operation;
- storage bucket policies, upload validation, malware scanning and quarantine;
- backup and restore, retention, export and deletion procedures;
- multi-organisation RLS and cross-tenant negative tests;
- migration reproducibility from an empty supported environment;
- scientific review, engine provenance and independent acceptance for every specialist pathway.

The application distinguishes deployed and tested capabilities, implemented but incompletely integrated capabilities, development-mode workflows and planned capabilities requiring specialist partners, datasets, facilities or funding. See `docs/ARCHITECTURE.md`, `docs/SCIENTIFIC_WORKER.md` and the specialist integration plans for capability-specific limits.
