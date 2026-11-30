# MARKOS BIO Discovery OS architecture

## Product scope
The platform supports internal therapeutic discovery programmes first, then controlled external research workspaces and commercial scientific services. It is not a clinical decision system and does not claim to establish efficacy, safety, novelty, or clinical readiness.

## Application layers
- Web application: Next.js App Router, TypeScript, server-rendered routes and progressively enhanced client components.
- Identity and tenancy: Supabase Auth plus organisation memberships and role-based authorisation.
- System of record: PostgreSQL on Supabase. Scientific entities are organisation-scoped and carry provenance.
- Object storage: private buckets for protocols, source documents, structures and experiment files; signed URLs only after authorisation.
- Scientific services: separate Python services for RDKit standardisation, molecular descriptors and later docking/screening. Long-running jobs must not run inside request/response serverless functions.
- Search: begin with PostgreSQL full-text and indexed identifiers; introduce a dedicated search engine only when query volume and relevance needs justify it.
- Operations: Vercel for the web application; background job execution and scientific compute deployed independently.

## Core domain model
Organisation -> memberships -> programmes -> targets, compounds, evidence sources and experiment runs. All tenant-owned rows include organisation_id. Composite foreign keys prevent cross-organisation references. RLS is mandatory; server-side service credentials must never reach the browser.

## Scientific provenance
Every imported or calculated datum should preserve its source, accession/DOI, retrieval time, software and version, input identifiers, parameters, operator and limitations. Derived outputs must be reproducible from recorded inputs where practical. Never present docking scores or model predictions as measured binding, efficacy or validated hits.

## Security baseline
- Deny by default; enforce tenant isolation in PostgreSQL RLS and server-side checks.
- Keep secrets in environment variables; never commit environment files.
- Use private storage, signed URLs, audit events and least-privilege roles.
- Do not ingest identifiable patient data in the initial product.
- Validate all external input and file uploads; quarantine files before parsing.
- Add backups, retention rules, incident response and access reviews before production research data is onboarded.

## Delivery phases
1. Repository, design system, tenancy schema and application shell.
2. Supabase authentication, organisation provisioning, invitations and role checks.
3. CRUD for programmes, targets, compounds and evidence with audit history.
4. Private document storage and structured experiment records.
5. RDKit-backed compound registration and reproducible compute job orchestration.
6. Scientific workflow integrations, validation, monitoring and customer workspaces.

## Not in the initial MVP
Generative chemistry, automated patent conclusions, AI shelf-life predictions, autonomous CRO ordering, and claims of biological activity. These require validated data, specialist review and separate safety controls.
