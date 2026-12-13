# MARKOS BIO

**Africa's Disease Preparedness and Medical Countermeasure Research Platform**

MARKOS BIO is being developed as an integrated research and development environment connecting disease investigations, biological intelligence, countermeasure discovery, experimental evidence and product-translation planning.

The platform is designed to support African researchers and institutions. It complements public-health surveillance, national research systems, regulators, clinical trial institutions and manufacturers. It does not replace them.

## Research architecture

- **Disease intelligence:** structured disease and pathogen investigations, research questions, geographic and population context, sourced evidence and uncertainty.
- **Biological intelligence:** sequence and structure records, organism context, protein and gene evidence, and target hypotheses.
- **Countermeasure research:** distinct therapeutic discovery, vaccine research and diagnostic research tracks.
- **Experimental research:** protocols, assays, controls, replicates, quality checks, dose-response analysis and experimental evidence.
- **Translation:** candidate assessment, formulation and process development records, analytical evidence, manufacturing capability mapping and regulatory planning.
- **Governance:** programmes, institutional workspaces, permissions, supervision, provenance, audit history, stage gates and evidence dossiers.

## Scientific and product principles

- Computational predictions, literature findings and experimental observations remain clearly distinguished.
- Scientific outputs retain source, method, version, parameters and limitations where applicable.
- Separate scientific tracks use methods appropriate to their discipline.
- Negative findings and uncertainty are preserved.
- The platform does not claim clinical efficacy, regulatory approval, GMP readiness or live outbreak surveillance.

## Current development status

The repository contains an existing therapeutic-discovery foundation, including molecular informatics, sequence validation, structure inspection, target and compound registries, evidence records, assay analysis and candidate governance. Individual capabilities have different integration and validation status.

Disease investigations and biological records are backed by the MARKOS BIO Supabase project. Phase 3 adds three separate, organisation-scoped research registers:
- **Vaccine research:** antigen records, construct rationale, linked disease and biological records, candidate status and evidence classification.
- **Immunoinformatics:** B-cell / T-cell epitope and MHC analysis records, named external tool and version, peptide/HLA context, binding outputs, conservation and population-coverage fields.
- **Diagnostic research:** biomarker and assay records, specimen context, analytical-performance fields and a separate clinical-validation status.

These Phase 3 workspaces persist records in dedicated Supabase tables with organisation-scoped foreign keys, row-level security, immutable record versions and audit events. The immunoinformatics workspace includes a live IEDB Next-Generation Tools adapter for MHC class I (NetMHCpan EL) and class II (NetMHCIIpan EL) binding predictions. B-cell epitope, broader T-cell analyses, conservation and population-coverage outputs can be recorded with external tool provenance, but are not directly executed by MARKOS BIO yet. Vaccine constructs and diagnostic assays are research records, not generated or validated products.

Phase 4 connects the modules through shared programme references, evidence relationships, immutable record versions, audit history, consistent workspace navigation and the organisation-scoped [Research Portfolio Reporting](/research-reporting) workspace. Programme reports include linked disease and biological records where an explicit relationship exists, plus provenance completeness indicators for the three countermeasure tracks. The report counts records and metadata; it does not certify scientific validity.

The persisted [Research Governance workspace](/research-governance) stores programme charters, milestones, independent reviews and stage-gate decisions. The legacy `/programme-governance`, `/stage-gates` and `/stage-gate` routes hand off to this persisted workspace. The [Candidate Evidence Dossier](/candidate-dossier) assembles organisation-scoped research records; candidate-specific ratified snapshots are immutable, and the ratified PDF export verifies the stored SHA-256 checksum before export. A working, unratified dossier view is not itself a ratified decision. Use [Research Reporting](/research-reporting) for the organisation-scoped portfolio report. Some explicitly labelled local-mode prototype modules still use browser-local storage and import/export; this local store is not shared, is not the production system of record and must not contain confidential or regulated data. These controls are not validated electronic signatures or a regulated QMS. See [Phase 4 integration boundaries](docs/PHASE_4_INTEGRATION.md).

Do not use the development workspace for confidential, patient-identifiable or regulated research data.

## Technical foundation

- Next.js App Router and TypeScript
- Supabase Auth and PostgreSQL for organisation-scoped identity and persistence
- Python scientific services, including RDKit cheminformatics
- Vercel web deployment and independently deployed scientific compute

See [the platform architecture](docs/ARCHITECTURE.md), [scientific data model](docs/SCIENTIFIC_DATA_MODEL.md), [Phase 3 research tracks and scientific limits](docs/PHASE_3_RESEARCH_TRACKS.md), [Phase 4 integration](docs/PHASE_4_INTEGRATION.md) and [development guidance](docs/DEVELOPMENT.md).


## Phase 5 flagship demonstration

The [NOVA-26 outbreak demonstration](/outbreak-demo) is a clearly labelled fictional respiratory-outbreak scenario. Case counts, admissions and biological sequences are synthetic example data. The page calls the existing nucleotide and protein validators, the authenticated RDKit cheminformatics service, and the IEDB Next-Generation Tools MHC prediction adapter. Engine outputs are returned live by those services; they are not replaced by fabricated scientific results.

The demonstration supports researcher-controlled persistence of the synthetic disease investigation, validated protein input, reviewed IEDB output and RDKit analysis. It does not claim live outbreak surveillance, vaccine design, diagnostic prediction, laboratory validation, clinical efficacy or a deployable countermeasure. See [Phase 5 implementation boundaries](docs/PHASE_5_FLAGSHIP_DEMONSTRATION.md).


## Scientific execution control

The authenticated [Scientific Job Ledger](/scientific-jobs) records organisation-scoped engine jobs, lifecycle events, retries, worker leases, progress and secure output artefacts. Migrations 0033–0036 add the durable job lifecycle, service-role worker RPCs, supported-engine claiming and private organisation-scoped artefact storage. See [Scientific Worker Architecture](docs/SCIENTIFIC_WORKER.md).

The CPU scientific worker is deployed on Railway as `scientific-worker`, alongside separately deployed RDKit cheminformatics and AutoDock Vina services. Its implemented adapters include AlphaFold DB retrieval, RDKit/Meeko ligand preparation, Vina execution, ESMFold inference through the public ESM Atlas endpoint, IEDB B-cell and MHC-processing analyses, population-coverage estimation from supplied HLA frequencies, and bounded OpenMM execution for already parameterised systems. Deployment health confirms that services are running; it does not prove every engine has passed end-to-end scientific acceptance. GPU-scale local structure prediction and automatic system parameterisation remain outside the deployed capability.

The scientific job ledger is not a claim that every engine is operational. Jobs for unsupported engines remain queued until a worker explicitly supports them. Large outputs are registered as private storage artefacts with checksums and provenance. Wet-lab experiments remain institutionally executed and human-reviewed.


## Pathogen-agnostic biological intelligence

The planned extension for introducing previously unseen organisms, resolving taxonomy, retrieving source-backed biological records and validating evidence is documented in [Pathogen-Agnostic Biological Intelligence](docs/PATHOGEN_AGNOSTIC_BIOLOGICAL_INTELLIGENCE.md). This is a specification and phased implementation plan, not a claim that all listed adapters or validators are already operational.
