# MARKOS BIO Discovery OS: scientific data model

## Scope
This document defines the first production-oriented relational model for programme management, target biology, small-molecule records, evidence provenance, computational screening, experimental work and candidate decisions. The accompanying SQL migration is a proposed schema and has **not** been applied to a live Supabase project.

## Core entities and relationships
- Organisation -> memberships -> users: all records belong to a tenant; roles are assigned per organisation.
- Programme -> targets, compounds, evidence links, screening jobs, experiments and candidate assessments.
- Target -> target-evidence links and screening jobs.
- Compound -> compound-evidence links, screening results, experiments and candidate assessments.
- Screening job -> immutable input provenance and per-compound results.
- Experiment -> assay results, controls, conditions, replicates, deviations and limitations.
- Candidate assessment -> a recorded decision, rationale, evidence summary, liabilities and unresolved questions.

## Scientific provenance rules
1. Preserve submitted molecular representation separately from standardised representations.
2. Store source references, accession identifiers, versions and checksums where possible.
3. Store software name/version and computational parameters with every screening job.
4. Distinguish a computational hypothesis from a literature-supported hypothesis, an experimental observation, an independently replicated observation, a validated lead and a preclinical candidate.
5. Store negative findings, assay exclusions, deviations and unresolved questions. Do not overwrite them with a positive summary.
6. Never infer experimental validation, efficacy, safety or novelty from a docking score or predicted property.
7. A screening result is interpretable only with its method, target structure/version, compound input, preparation steps, parameters and output provenance.

## Tenant and access model
All scientific records carry an organisation identifier. Row-level security is enabled in the proposed migration. Users should only read records for organisations in which they have a membership. Roles are owner, admin, principal investigator, researcher, reviewer and viewer. Audit events are append-only from the application perspective. Storage access must use organisation-scoped paths and short-lived signed URLs.

Before production use, add and test:
- composite tenant-aware foreign keys so a row cannot reference another organisation's programme, target or compound;
- a controlled organisation bootstrap function and invitation flow;
- role-specific permissions for every mutation;
- immutable audit-event insertion through server-side functions;
- storage bucket policies and malware/quarantine workflow;
- backups, retention, export and deletion procedures;
- schema migration tests against a disposable Supabase project.

## Application architecture
- Next.js App Router + TypeScript: web application and user-facing workflows.
- Supabase Auth/Postgres/Storage: identity, tenant-scoped persistence and protected research files, to be connected after the module workflows are designed.
- RDKit: a separate cheminformatics service for parsing, sanitisation, canonicalisation, stereochemistry, descriptors and structure depictions. Browser text fields are not a substitute for chemical validation.
- Scientific compute: isolated worker/container infrastructure for docking, molecular dynamics, descriptor pipelines and other compute-heavy workloads. Do not run these workloads in Vercel request handlers.
- Object storage: original files and computational artefacts, referenced by checksum and metadata in Postgres.

## Development-mode limitations
The current application stores prototype records in browser local storage. Export/import is provided for manual backup. This is a workflow prototype only: records are not shared, synchronised, encrypted by an application-managed key, backed up centrally or appropriate for confidential or regulated data. The SQL migration is not active until reviewed and applied.
