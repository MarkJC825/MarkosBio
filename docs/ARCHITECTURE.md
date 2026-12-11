# MARKOS BIO platform architecture

## Product direction

MARKOS BIO is an African disease-preparedness and medical-countermeasure research and development platform. It connects disease investigations to biological research, countermeasure discovery, experimental evidence and product-translation planning.

The platform is a research and development layer. It does not replace national public-health institutes, Africa CDC, disease surveillance systems, clinical trial institutions, regulators, laboratories or GMP manufacturers. It does not claim to diagnose patients, issue outbreak alerts or establish clinical efficacy.

## Platform layers

1. **Disease intelligence** — structured disease and pathogen investigations, geographic and population context, research priorities, evidence sources and explicit uncertainty. This is a research evidence workspace, not live outbreak surveillance.
2. **Biological intelligence** — sequence and structure records, organism context, protein and gene evidence, target identification hypotheses and biological rationale.
3. **Countermeasure research tracks** — distinct scientific workflows for therapeutic discovery, vaccine research, diagnostic research and, as specialist capability is established, antibody or host-directed approaches. Each track retains its own methods, evidence types and decision criteria.
4. **Experimental research and validation** — protocols, study plans, samples and assay records, controls, replicates, quality checks, dose-response analysis, deviations and negative findings.
5. **Product development and translation** — candidate assessment, formulation and process development records, analytical and stability evidence, manufacturing capability mapping, technology transfer and regulatory planning.
6. **Research project and workflow orchestration** — project objectives, immutable versioned workflow templates, typed step dependencies, explicit prerequisite facts, conditional branches, state transitions and append-only workflow history.
7. **Research governance and collaboration** — programmes, institutional workspaces, roles, supervision, provenance, record versions, audit history, scientific review, stage gates and research dossiers.

## Architecture principles

- Shared programme, evidence, provenance, file, audit and governance infrastructure supports all research tracks.
- Scientific engines remain separate where their methods differ. Small-molecule cheminformatics must not be treated as a vaccine design or diagnostic assay engine.
- Computation, literature evidence and experimental observations are labelled distinctly.
- Every derived output should preserve inputs, source identifiers, software and version, parameters, operator, retrieval time and limitations where applicable.
- Negative findings and uncertainty remain visible. A prediction or docking score is not measured binding, efficacy, safety or validation.
- External data integrations must respect source terms, provenance and data governance.
- Patient-identifiable data is outside the initial product scope.

## Technical layers

- **Web application:** Next.js App Router and TypeScript.
- **Identity and tenancy:** Supabase Auth, organisation memberships and role-based authorisation.
- **System of record:** organisation-scoped PostgreSQL records with row-level security and tenant-aware relationships.
- **Object storage:** private storage for protocols, source documents, structures and experiment files; access through authorised signed URLs.
- **Scientific services:** isolated Python services for cheminformatics and other specialised analyses. Long-running workloads belong in durable background workers, not request/response serverless functions.
- **Operations:** Vercel for the web application; scientific compute deployed independently.

## Current implementation boundaries

The existing therapeutic-discovery foundation includes molecular informatics, sequence validation, structure inspection, target and compound registries, evidence records, screening workflow records, assay analysis and candidate governance. The maturity of individual functions varies: some are computational services, some are structured record workflows, and some remain prototype interfaces.

**Phase 2 disease and biological intelligence implementation:** disease investigations are stored in the dedicated MARKOS BIO Supabase database with organisation-scoped RLS. The biological-intelligence workbench validates and persists nucleotide sequences (IUPAC alphabet and composition checks), protein sequences (amino-acid alphabet and composition checks), and legacy PDB coordinate text (basic record parsing and chain summaries). Each persisted biological record carries a SHA-256 fingerprint, validation method, source metadata and a validation summary, with optional links to a disease investigation and biological target. A source-backed pathogen variant register records reference accession, genome assembly, coordinate system, variant identifier, position, reference and alternate alleles, evidence classification and source reference. Biological targets can be linked to disease investigations.

These checks establish input-format and record integrity only. They do not establish pathogen identity, genome completeness, variant pathogenicity, protein function, structural quality or experimental target validity. Variant records are curated evidence records, not a live genomic surveillance feed. Vaccine and diagnostic research require their own validated workflows and are not represented as complete merely because their future place in the architecture is defined.

The application must clearly distinguish:
- deployed and tested capabilities;
- implemented but not yet integrated capabilities;
- development-mode workflows;
- planned capabilities requiring specialist partners, datasets, facilities or funding.

## P1 scientific workflow foundation

The executable workflow foundation is persisted in Supabase. Research projects carry the objective and optional programme/disease-investigation context. Each workflow instance pins an immutable published template version and a complete definition snapshot. Typed `depends_on`, `required_facts` and `optional_when` fields drive step readiness. Unknown facts remain distinct from explicit negative findings. Readiness is recalculated deterministically; state transitions are guarded by database rules and create append-only events in the same transaction.

The first published templates cover biological target assessment, vaccine antigen and immunoinformatics assessment, therapeutic and molecular discovery, diagnostic assay development and experimental validation. These are workflow scaffolds, not evidence that the underlying analysis or experiment has been executed. See [Scientific Workflow Foundation](SCIENTIFIC_WORKFLOW_FOUNDATION.md) for the data model, transition rules and P1 acceptance criteria.

Workflow step input/output references are currently structured JSON references. P2 will connect them to typed scientific entities and artefacts; P3 will connect specialist steps to real scientific engines; P4 will validate complete pathways using representative inputs and independently reviewable outputs.

## Scientific engine integration roadmap

See [Scientific Engine Integration Plan](SCIENTIFIC_ENGINE_INTEGRATIONS.md) for the proposed structure-prediction, complete docking, molecular-dynamics and experimental-validation workflows, their deployment requirements and scientific boundaries. Existing docking code is an execution component, not yet a complete preparation-to-analysis pipeline.

## Security and operational baseline

- Deny by default; enforce tenant isolation in PostgreSQL RLS and server-side checks.
- Keep secrets in environment variables; never commit environment files.
- Use private storage, signed URLs, audit events and least-privilege roles.
- Validate external inputs and quarantine files before parsing.
- Establish backups, retention, export, deletion and incident-response procedures before confidential or regulated research data is onboarded.
- Do not describe the platform as production-ready until authentication, persistence, tenant isolation, deployment and recovery have been tested end to end.

## Delivery sequence

The implementation programme follows the natural scientific research process and is executed one phase at a time. Each phase must meet its acceptance criteria before the next begins.

1. **P0 – Database and integrity corrections:** reconcile migration history, tenant-aware relationships, indexes, RLS and persistence-mode boundaries.
2. **P1 – Scientific workflow foundation:** implement research projects, versioned templates, workflow instances, typed dependencies, explicit facts, guarded step states and event history.
3. **P2 – Shared scientific data model:** connect diseases, organisms, targets, sequences, structures, compounds, candidates, evidence, computational artefacts and experimental records across research disciplines.
4. **P3 – Specialist pathway completion:** complete the scientific processes for immunoinformatics, cheminformatics, structural bioinformatics, molecular modelling, diagnostics, therapeutic discovery, vaccine research and experimental research.
5. **P4 – Scientific acceptance testing:** prove each supported pathway with representative inputs, actual engine execution, persisted outputs, provenance, failure handling and independent scientific review.

A phase is complete only when its implementation, tests, persistence, security controls and deployment evidence meet the phase-specific definition of done. A schema, static screen or successful build alone is not phase completion.

## Explicit exclusions

No fabricated outbreak feeds, generated scientific results, automated patent conclusions, autonomous clinical recommendations, unvalidated vaccine designs, claims of GMP readiness or claims of clinical efficacy. Physical laboratory validation, clinical trials, regulatory approval and manufacturing require qualified institutions, facilities, funding and oversight.


## Pathogen-agnostic biological intelligence

The next biological-intelligence extension is specified in [Pathogen-Agnostic Biological Intelligence](PATHOGEN_AGNOSTIC_BIOLOGICAL_INTELLIGENCE.md). It extends the existing disease, biological-record, target, literature and evidence-graph foundations with canonical taxon identity, source adapters, explicit validation reports, organism-specific capability profiles and reproducible retrieval. The specification is an architecture and delivery plan; it does not imply that these new capabilities have already been implemented.
