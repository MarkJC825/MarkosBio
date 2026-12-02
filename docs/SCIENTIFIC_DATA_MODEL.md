# MARKOS BIO Discovery OS: scientific data model

## Current status

The production Supabase database is the system of record for authenticated, organisation-scoped research workspaces. It contains the therapeutic-discovery core, disease investigations, biological records, countermeasure research registers, evidence relationships, immutable record versions, research artefacts, scientific engine jobs, programme governance and the scientific workflow foundation. The workflow schema is persisted infrastructure; its existence alone does not mean all specialist scientific pathways are complete.

## Persistence boundaries

- Authenticated research records are persisted in organisation-scoped PostgreSQL tables through server actions and Supabase clients. RLS and database constraints enforce access and referential integrity.
- Research files and computational outputs use private object storage where supported. PostgreSQL stores metadata, ownership, checksums and references; authorised access uses signed URLs.
- Scientific engine execution uses the durable job ledger and separately deployed workers. A queued job is not evidence that execution completed.
- Workflow definitions and runs are versioned and persisted. Instances pin immutable template snapshots; steps and facts carry guarded state and event history.
- research_project_record_links connects projects and workflow steps to typed records without copying or replacing the authoritative discipline-specific record. Each linked record is protected by a tenant-aware composite foreign key.
- Legacy DemoProvider local mode remains a clearly labelled browser-local prototype. It is not the production system of record and must not be used for confidential, patient-identifiable or regulated research data.
- Filters, open panels and unsaved form values are transient browser state, not authoritative records.

## Scientific records and relationships

Existing authoritative registers remain separate: programmes, disease investigations, biological records, targets, pathogen variants, compounds, evidence sources, therapeutic screening, vaccine research, immunoinformatics, diagnostics, experiments, assay observations, candidate assessments, scientific candidates, engine jobs, research artefacts, uploaded files and molecular analyses.

research_project_record_links provides a typed project-level association for these records. It supports optional workflow-step association and immutable version pinning. It rejects cross-organisation links and mismatched record-version pins. Engine jobs and output artefacts can also be associated directly with the project and workflow step that produced them.

The evidence relationship graph remains the scientific assertion layer (supports, contradicts, derived_from, measured_in, etc.). Project links provide navigational/contextual identity and do not replace evidence relationships.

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
- Membership and role checks use private schema helper functions.
- Tenant-aware composite foreign keys prevent cross-organisation relationships between relational records.
- Workflow and engine event ledgers are append-only.
- Private storage paths and signed URLs are organisation-scoped and authorised.

RLS controls visibility and permitted operations. Composite foreign keys prevent invalid cross-tenant relationships even when a caller knows another record's UUID. Both are required.

## Application architecture

- Next.js App Router + TypeScript: web application and authenticated user-facing workflows.
- Supabase Auth/Postgres/Storage: identity, tenant-scoped persistence and protected research files.
- RDKit and specialist scientific services: isolated scientific execution services.
- Scientific compute: isolated workers for long-running or resource-intensive workloads; do not run these in short-lived web request handlers.
- Object storage: original files and computational artefacts, referenced by checksums and metadata in PostgreSQL.

## Remaining controls and limitations

Production persistence does not by itself establish production-grade research governance or regulated-data readiness. Continue to verify role-specific permissions, storage validation/quarantine, backup/restore, retention, export/deletion, multi-organisation RLS tests, migration reproducibility and independent scientific acceptance. Do not use the development workspace for confidential, patient-identifiable or regulated data until institutional security, backup/restore, retention and access controls have been completed.
