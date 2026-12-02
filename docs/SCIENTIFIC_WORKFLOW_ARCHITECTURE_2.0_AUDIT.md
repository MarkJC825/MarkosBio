# MARKOS BIO Discovery OS 2.0 — Architecture Audit

**Audit date:** 2 December 2026  
**Repository:** `MarkJC825/MarkosBio`  
**Branch:** `main`  
**Audited commit:** `a6a71a75310077c65815d26f2e1f7706ec387188`  
**Purpose:** Establish the verified current state, scientific gaps, architectural risks and implementation priorities before further feature development.

> This is an architecture and implementation audit, not a claim that the platform is scientifically validated or production-ready for regulated research. Findings are based on repository inspection, source/document review, production deployment metadata, Supabase schema/migration inspection, live database counts, scientific job history and CI status. Runtime coverage is incomplete for some paths and is explicitly identified below.

---

## 1. Executive assessment

MARKOS BIO has a substantial foundation: disease investigations, biological records, separate vaccine/immunoinformatics/diagnostic research registers, RDKit molecular informatics, structure retrieval/prediction integrations, a scientific job ledger, private artefact storage, experiments and assay records, evidence relationships, immutable record versions, audit history and persisted research governance.

The central architectural gap is not a lack of modules. It is the absence of a **persisted, dependency-aware scientific workflow layer** that coordinates those modules according to a project's research objective, available inputs, scientific prerequisites and evidence state.

The current workflow guide is a static set of pathway cards. It does not calculate prerequisites from saved records, persist a workflow instance, manage multiple branches, explain why a step is blocked, or distinguish a completed scientific step from an executed and reviewed engine job.

The second major gap is **uneven operational maturity**. Some engines are deployed and have successful production jobs; some are deployed but have not completed a verified job; some are implemented as code but not exposed as a complete end-to-end workflow; some disciplines are structured registers only.

The third major gap is **cross-workspace data integrity and truthfulness of interface state**. A number of screens use browser-local state while related records are stored in Supabase. Generic registry pages call the authenticated database but inherit a shell that defaults to a local-data label. Some cross-entity foreign keys do not include tenant identity.

### Overall assessment

| Area | Assessment | Priority |
|---|---|---|
| Shared persistence and tenancy | Strong foundation; cross-tenant relation gaps remain | Critical |
| Scientific workflow orchestration | Static guidance, not dependency-aware orchestration | Critical |
| Scientific execution | Durable queue and worker exist; engine coverage and output reliability vary | Critical |
| Evidence and provenance | Good foundations; incomplete artefact and candidate linking | High |
| Discipline-specific completeness | Strongest in selected molecular/immunoinformatics functions; uneven elsewhere | High |
| UI/data-mode consistency | Local and remote data paths are mixed | High |
| Research governance | Persisted charters/stage gates exist; track-specific criteria and dossier integration incomplete | High |
| Testing and deployment | CI and deployments are healthy; end-to-end scientific acceptance tests are insufficient | High |

**Recommendation:** Freeze feature expansion. First resolve the correctness and integrity gaps, reconcile database migration history, then implement the shared workflow foundation before broad discipline-specific expansion.

---

## 2. Audit scope and verified repository inventory

The inspected Git tree at the audited commit contains 291 paths, including 206 tracked files. It contains:

- 43 Next.js page routes.
- 11 API route handlers.
- 39 SQL migration files in the repository.
- 7 scientific/workflow architecture and integration documents, plus supporting governance and development documentation.
- A dedicated RDKit molecular-informatics service.
- A dedicated scientific worker.
- A separate docking service directory, alongside Vina functionality consolidated in the molecular-informatics service.
- Scientific worker tests, RDKit service tests, OpenMM fixtures and GitHub Actions CI.

### Production deployment snapshot

The current production Railway environment contains two live services:

| Service | Source/root | State |
|---|---|---|
| `scientific-worker` | `MarkJC825/MarkosBio`, `/services/scientific-worker` | Online, one replica |
| `rdkit-cheminformatics` | `MarkJC825/MarkosBio`, `/services/cheminformatics` | Online, one replica |

The Vercel deployment for the audited commit completed successfully. The GitHub Actions run for the audited commit completed successfully. The CI workflow covers the Next.js production build, RDKit regression tests, worker syntax checks, OpenMM CPU tests and worker Docker build.

These checks demonstrate successful deployment/build/test paths. They do not demonstrate that every scientific engine has completed a representative production job.

### Live Supabase snapshot

The connected MARKOS BIO Supabase project is active and healthy. It contains 33 public tables; all 33 inspected public tables have RLS enabled.

| Record type | Live row count |
|---|---:|
| Organisations | 1 |
| Organisation memberships | 1 |
| Programmes | 1 |
| Disease investigations | 2 |
| Biological records | 11 |
| Immunoinformatics analyses | 12 |
| Evidence relationships | 36 |
| Record versions | 65 |
| Audit events | 101 |
| Programme governance charters | 1 |
| Programme milestones | 1 |
| Programme reviews | 0 |
| Stage-gate decisions | 0 |
| Scientific engine jobs | 3 |
| Scientific engine job events | 49 |
| Scientific candidates | 0 |
| Research artefacts | 2 |
| Research artefact links | 0 |
| Targets | 0 |
| Compounds | 0 |
| Vaccine research records | 0 |
| Diagnostic research records | 0 |
| Experiments | 0 |
| Assay results | 0 |
| Screening jobs/results | 0 |

The database demonstrates that persistence and governance are not merely mockups. However, most discovery and experimental registers have not yet accumulated records. The current production data volume is a development/pilot footprint, not evidence of a mature research portfolio.

---

## 3. Discipline-by-discipline capability audit

Capability labels used in this audit:

- **Operational evidence:** deployed and a representative execution or persisted workflow is evidenced.
- **Integrated record workflow:** authenticated, organisation-scoped persistence exists, but the discipline is not a complete automated scientific pipeline.
- **Partial execution:** one or more engines work, but required upstream/downstream stages are incomplete.
- **Prototype/local:** user interface or local state exists without authoritative shared persistence/execution.
- **Not implemented:** no verified implementation found for the stated capability.

### 3.1 Disease Intelligence

**Existing foundation**
- Dedicated disease-investigation page and module.
- Supabase-backed disease-investigation records.
- Disease context, pathogen, geography, population, research question, evidence summary, source references, confidence, priority and status.
- Links to biological records and programme context.
- Disease-investigation records are included in reporting.

**Verified status:** Integrated record workflow. Two live investigation records exist.

**Gaps**
- Disease Intelligence is not a live surveillance feed or outbreak alerting system.
- Literature and surveillance evidence ingestion is not a fully automated, continuously updated evidence pipeline.
- Evidence assertions need structured support/contradict/qualify semantics and quality assessment rather than relying mainly on narrative summaries and references.
- The disease-investigation model is not yet a universal project/research-question model for every possible entry point.
- Projects starting from an existing compound, antigen, biomarker, structure or dataset need first-class entry without a forced disease-investigation sequence.

**Recommendation:** Preserve Disease Intelligence as the common entry point, but allow projects to begin from other scientifically valid entities. Introduce a shared research-project and research-question layer above discipline-specific tracks.

### 3.2 Biological Intelligence and target discovery

**Existing foundation**
- Nucleotide and protein sequence validation endpoints.
- Basic PDB coordinate-text inspection.
- SHA-256 fingerprints, source metadata and validation summaries.
- Biological records persisted in Supabase and linkable to disease investigations and targets.
- Pathogen variant register and target registry.
- AlphaFold DB retrieval by accession.
- ESMFold sequence-to-structure prediction via external ESM Atlas inference.

**Verified status:** Integrated record workflow plus partial external structure execution. Eleven biological records exist. No target records or pathogen-variant records exist in the live database.

**Gaps**
- Sequence alphabet/composition checks do not establish sequence identity, completeness, function or biological validity.
- Basic PDB parsing does not constitute structural quality assessment.
- No complete target assessment workflow was verified for essentiality, genetic/functional validation, host selectivity, conservation, resistance risk, tractability, localisation, assayability and liabilities.
- Target fields still include free-text sequence/structure references in addition to linked biological records.
- Structure retrieval/prediction is not yet a complete structure lifecycle with versioned structure artefacts, chain/assembly management, quality metrics and reviewer decisions.
- Variant records are curated records, not live genomic surveillance.

**Recommendation:** Make gene, protein, pathway, target, antigen and biomarker distinct typed biological entities. Make sequence and structure immutable, checksum-addressable artefacts with explicit accession/version and quality-review records. Build a target-evidence assessment rather than a simple target form.

### 3.3 Immunoinformatics

**Existing foundation**
- IEDB Next-Generation Tools integration for MHC class I and II binding predictions.
- Asynchronous submit/retrieve flow, result table presentation and researcher-controlled persistence.
- IEDB worker adapters for linear B-cell prediction, MHC-I processing and MHC-NP.
- Candidate shortlist and researcher review mechanisms.
- Population coverage estimator using researcher-supplied HLA frequency data.
- Tool, version, parameter and sequence fingerprint provenance fields.

**Verified status:** Partial execution with a live external MHC prediction integration and worker adapters. Twelve immunoinformatics analysis records exist. A production population-coverage smoke job succeeded. The live database has no candidate records.

**Gaps**
- Conformational B-cell prediction (e.g. structure-dependent methods) is not implemented.
- Population coverage uses a Hardy-Weinberg, independent-locus approximation. It does not model haplotype linkage disequilibrium, PC90 or the full IEDB population coverage calculation.
- Frequency source, population representativeness, allele resolution and completeness need first-class validation and review.
- MHC binding, processing, MHC-NP and B-cell scores are not equivalent evidence types and should not be collapsed into one unqualified score.
- The workflow must explicitly model antigen sequence provenance, epitope/processing methods, allele restrictions, population data, conservancy, antigenicity/allergenicity/toxicity and construct design as separate methods with separate prerequisites.
- Candidate selection should preserve complete tables, cut-offs, method versions, rejected candidates and researcher rationale.

**Recommendation:** Complete an explicit immunoinformatics dependency graph. Population coverage must be blocked until a reviewed epitope-to-HLA restriction set and a suitable population genotypic-frequency dataset are available. Expose the limitations of the local estimator directly in its results and never label it equivalent to IEDB.

### 3.4 Vaccine research

**Existing foundation**
- Dedicated vaccine research record table and workspace.
- Links to disease investigations, biological records and programmes.
- Antigen/construct rationale, candidate status and evidence classification.
- Shared evidence and reporting integration.

**Verified status:** Integrated record workflow only. No live vaccine research records exist.

**Gaps**
- No complete automated antigen-selection pipeline.
- No verified construct-design engine, expression prediction, formulation engine or immunogenicity model.
- No end-to-end construct sequence, structure and experimental validation lifecycle.
- The immunoinformatics workflow and vaccine research record are connected through shared records but do not yet form one dependency-aware research process.

**Recommendation:** Keep vaccine research distinct from therapeutic discovery. Use immunoinformatics as a connected specialist pathway, not as a mandatory sequence for every vaccine hypothesis. Add construct versioning, design rationale, structural assessment where appropriate, and experimental immunological validation planning.

### 3.5 Cheminformatics

**Existing foundation**
- Deployed authenticated RDKit service.
- SMILES parsing/sanitisation, canonicalisation, InChI/InChIKey, formula and descriptor calculations.
- Batch standardisation, Morgan/Tanimoto similarity and ETKDGv3 conformer generation.
- Input hashes, RDKit version and pipeline identifiers.
- Regression tests in CI.
- A production ligand-preparation job succeeded and stored a checksummed conformer artefact.

**Verified status:** Operational for the documented RDKit functions. One successful production ligand-preparation job exists.

**Gaps**
- Current standardisation is conservative; it does not perform salt stripping, parent selection, tautomer normalisation, charge normalisation or stereochemical resolution.
- These operations must not be added as silent transformations. They require explicit, versioned policies and preservation of submitted structure.
- RDKit-generated conformers are not docking-ready PDBQT.
- Compound registry and library workflows need stronger source, batch, stereochemistry, salt-form and provenance controls.
- No live compound or compound-library records exist.

**Recommendation:** Establish an immutable submitted chemical representation plus one or more versioned derived representations. Record each transformation decision, software version and warnings. Separate descriptors, similarity, filtering, conformer generation and docking preparation as different operations.

### 3.6 Structural bioinformatics

**Existing foundation**
- Basic PDB parser/inspector.
- AlphaFold DB retrieval.
- ESMFold external sequence-to-structure inference.
- Structure outputs and sequence fingerprints can be persisted through existing biological record and job pathways.

**Verified status:** Partial execution. The available structure pathways are real, but full structure management is incomplete.

**Gaps**
- No complete structure file ingestion, private artefact registry and visual review workflow was verified.
- No complete chain, biological assembly, alternate conformer, missing-residue, ligand/cofactor, membrane context or biological oligomer workflow.
- No comprehensive structure-quality review combining method-appropriate confidence metrics, coverage, stereochemistry/geometry and experimental evidence.
- Database retrieval and de novo prediction are not sufficiently unified under one structure record/version lifecycle.

**Recommendation:** Separate structure acquisition from structure prediction. A structure record should identify experimental/predicted/retrieved status, source accession, model/database version, exact input sequence, chain/assembly, quality metrics, limitations and reviewer assessment.

### 3.7 Molecular modelling

**Existing foundation**
- AutoDock Vina execution endpoint in the deployed molecular-informatics service.
- Authenticated web proxy.
- Scientific worker adapter for Vina.
- OpenMM CPU worker adapter and test fixtures.
- Durable scientific job ledger, leases, retries and private artefact storage.

**Verified status:** Partial execution. The Vina endpoint is deployed, but a successful end-to-end Vina worker job was not evidenced in the production job ledger. OpenMM worker code is deployed and a production MD job ran through simulation stages, but artefact registration failed.

**Important live execution finding**
- A production OpenMM job reached the output-writing stage.
- It failed when registering its trajectory because the deployed worker submitted the obsolete artefact type `molecular_dynamics_trajectory`, which violated the database check constraint.
- The current repository code now uses `md_trajectory`, and the latest worker deployment succeeded after that code change.
- A successful retry after the fix has not yet been verified. Therefore OpenMM production artefact persistence remains **unverified**, not operationally complete.

**Gaps**
- Receptor preparation is incomplete: chain selection, missing residues, hydrogens, protonation, cofactors, waters and biological assembly decisions.
- Ligand preparation is incomplete: protonation, tautomer, stereochemistry, charge assignment and PDBQT conversion.
- Binding-site definition requires coordinate provenance and visual/researcher review.
- The current web Vina proxy is synchronous and has a short request timeout. The durable worker route should be the standard path for computational execution.
- OpenMM accepts already parameterised Amber files. It does not prepare or parameterise a protein-ligand system.
- A CPU alanine-dipeptide CI fixture validates the OpenMM software path, not a therapeutic protein-ligand simulation.
- No validated analysis pipeline for RMSD/RMSF, radius of gyration, hydrogen-bond occupancy, interaction persistence, convergence and replicate comparison was verified.

**Recommendation:** Build a staged modelling pipeline: structure selection → receptor preparation → ligand preparation → binding-site definition → docking → pose review → optional MD system preparation → simulation → trajectory QC/analysis → researcher interpretation. Each stage must preserve exact inputs and explicit preparation decisions.

### 3.8 Diagnostics research

**Existing foundation**
- Dedicated diagnostic research register.
- Biomarker, organism, specimen, assay format, analytical performance and clinical-validation fields.
- Separate analytical and clinical validation statuses.
- Links to disease, biological target and programme records.

**Verified status:** Integrated record workflow only. No diagnostic research records exist.

**Gaps**
- No automated biomarker discovery engine.
- No primer/probe design engine, assay simulator or diagnostic classifier.
- No complete analytical validation study workflow or clinical performance workflow.
- No verified connection from assay raw data through QC, statistical analysis and clinical validation decisions.
- Diagnostic projects must not be routed through therapeutic target or vaccine epitope stages by default.

**Recommendation:** Introduce intended-use and target-population requirements, specimen and reference-method definitions, analytical validation design, clinical validation design, uncertainty and independent review. Keep analytical performance distinct from clinical performance.

### 3.9 Therapeutic discovery

**Existing foundation**
- Target and compound registries.
- RDKit molecular informatics.
- Similarity and library workflows.
- Screening records and Vina execution endpoint.
- Candidate assessment and dossier pages.
- Shared evidence, job and artefact infrastructure.

**Verified status:** Partial infrastructure, not a complete therapeutic discovery workflow. The live database currently has zero targets, compounds, screening jobs, experiments, assay observations and candidate assessments.

**Gaps**
- No target validation and mechanism-of-action workflow with evidence-based stage gates.
- No complete compound sourcing and chemical identity lifecycle.
- Screening UI includes local browser state and explicitly describes itself as a planning/provenance workspace rather than a live execution workflow.
- Docking is not yet an integrated end-to-end screen from compound library to reviewed poses.
- Hit confirmation, selectivity, orthogonal assays, ADME/PK, toxicity and lead optimisation are not complete.
- Candidate assessment fields support narrative decisions but do not yet provide a complete versioned criteria/rubric framework with uncertainty and sensitivity analysis.

**Recommendation:** Treat target validation, hit discovery, hit confirmation, hit-to-lead, lead optimisation and preclinical evaluation as separate stages with different evidence requirements. No universal drug-likeness or docking score should advance a candidate automatically.

### 3.10 Experimental research and evidence

**Existing foundation**
- Experiment records, protocol references, controls, conditions, replicate metadata and status.
- Assay result records with numerical values, units, replicate type, control role, sample code, raw-data reference and interpretation.
- Assay QC, analysis and dose-response workspaces.
- Experiment metadata for sample manifests, instrument information, QC, ethics/biosafety references and reviewer status.
- Evidence relationships and audit/version history.

**Verified status:** Integrated record and analysis infrastructure; no live experiment or assay observation records exist.

**Gaps**
- Software does not perform wet-lab experiments and must not imply it does.
- Raw instrument-data ingestion and validated instrument integrations are not established.
- Sample manifests must remain coded; patient-identifiable data is outside the development workspace scope.
- Negative results, failed runs, exclusions and deviations need consistent first-class representation.
- Analysis needs method/version, statistical assumptions, raw-data checksums and reviewer interpretation linked to the exact experiment and protocol version.
- Research governance and assay QC are not yet integrated into a complete track-specific validation pathway.

**Recommendation:** Preserve the distinction between protocol, experiment execution, raw observation, derived result, QC event, analysis and reviewer decision. Experimental evidence must not be inferred from computational jobs.

### 3.11 Evidence management, candidate prioritisation and governance

**Existing foundation**
- Evidence sources and polymorphic evidence relationships.
- Immutable record-version snapshots and audit triggers.
- Research artefact registry and artefact-to-artefact relationships.
- Scientific candidate table with source analysis/job, ranking method, explanation, evidence class and human review fields.
- Programme charters, milestones, reviews and persisted stage-gate decisions.
- Organisation-scoped reporting.

**Verified status:** Strong persistence/governance foundation, incomplete integration. Thirty-six evidence relationships, 65 record versions, 101 audit events and one governance charter exist. There are no scientific candidates, artefact links, programme reviews or stage-gate decisions.

**Gaps**
- The evidence graph is split between record-level evidence relationships and artefact-to-artefact relationships. They need a coherent navigation and query model.
- Candidate prioritisation does not yet have a complete cross-discipline, versioned rubric model.
- Missing evidence must remain unknown, not silently become a zero score.
- Track-specific stage-gate templates are not yet established across vaccine, diagnostic, therapeutic and structural research.
- Legacy local prototype governance pages and the persisted research governance workspace must remain clearly distinguished.
- Candidate dossier generation is not yet a complete version-locked, reproducible evidence dossier.
- Stage-gate decisions are not yet evidenced across live scientific programmes.

**Recommendation:** Keep candidate scores decomposable by criterion and rubric version. Preserve uncertainty, missingness, contradictory evidence and reviewer disposition. Governance templates must be specific to the research track.

---

## 4. Cross-cutting architecture findings

### Finding A — Static guidance is not workflow intelligence

The current `research-workflow-guide.tsx` contains hard-coded pathway arrays. It chooses a pathway from the active page name and renders numbered links.

It does not:
- inspect saved project records to calculate prerequisites;
- model typed input/output contracts;
- persist a workflow instance or template version;
- calculate blocked/available/completed/review-required states;
- support waivers and audited exceptions;
- support multiple parallel branches and loops;
- distinguish a form submission from a successful scientific execution;
- explain the actual missing inputs for a specific project.

This is the highest product-architecture gap.

### Finding B — Local and database-backed data paths are mixed

The `DemoProvider` persists a broad set of application records in browser `localStorage`. Other modules use Supabase server actions.

The generic registry component fetches and writes records through Supabase, but its `WorkspaceShell` call does not pass `dataMode="supabase"`. The shell therefore defaults to a local-data badge even while the page is reading/writing database records.

Other pages still use the local `DemoProvider`, including screening state. Overview and programme components also retain references to local data for some counts.

This is not merely a cosmetic inconsistency. It can cause users to misunderstand where records are stored and whether records are shared, backed up and organisation-scoped.

**Required correction:** Each workspace must declare its persistence adapter and mode explicitly. Remove implicit default modes. Do not merge local demo state with authoritative remote records without a clearly labelled migration/import process.

### Finding C — Cross-tenant foreign-key integrity is incomplete

The production database has organisation-scoped composite foreign keys for important relationships, including programme-to-organisation and job-event-to-job relationships.

However, inspection of the live schema found several cross-entity foreign keys that reference only the record ID, not the organisation ID:

- `scientific_candidates.source_analysis_id` → immunoinformatics analysis.
- `scientific_candidates.source_engine_job_id` → scientific engine job.
- `research_artifacts.source_engine_job_id` → scientific engine job.
- `research_artifacts.source_candidate_id` → scientific candidate.

This means the database does not itself enforce that these linked source records belong to the same organisation as the candidate or artefact. RLS limits row visibility, but it does not replace tenant-aware referential integrity.

**Priority:** Critical. Add composite unique constraints on referenced (id, organisation_id) pairs and composite foreign keys using (source_id, organisation_id). Backfill/validate existing rows before enforcing constraints. Test attempts to create cross-organisation links.

### Finding D — Migration history needs reconciliation

The repository contains 39 SQL migration files, while the connected production Supabase project reports 41 applied migrations. The applied migration names also differ from the corresponding repository file naming sequence (for example, the database reports `0004_security_hardening` while the repository contains `0004_assay_and_research_fields.sql`).

This may reflect migrations applied through more than one route or later renaming/reconciliation, but the current evidence is insufficient to assume that the repository migration directory is a clean replay of production history.

**Priority:** Critical before further schema work. Produce a migration reconciliation table containing:
- local file and checksum;
- production migration version/name;
- actual schema objects introduced;
- whether equivalent SQL exists in the repository;
- unapplied local files;
- production-only migrations;
- safe forward-only reconciliation plan.

Do not reset production or replay migrations blindly.

### Finding E — Job success must be tied to durable artefact persistence

The live job ledger proves that two production jobs succeeded:
- RDKit ligand preparation, which produced a 3D conformer artefact.
- MARKOS BIO population coverage estimation, using synthetic QA HLA frequencies and the documented Hardy-Weinberg independent-locus approximation.

The OpenMM job ran but failed during artefact registration because an older deployed worker used an artefact type that violated the database check constraint. The repository now contains the corrected `md_trajectory` value, and the latest worker deployment succeeded, but the failed job has not yet been successfully retried and verified.

**Priority:** High. Add a production acceptance test that submits a supported MD fixture, checks the final job state, retrieves every private artefact, verifies checksums and confirms the database provenance. A successful container deployment is not sufficient.

### Finding F — Single-active-organisation assumption

Several server actions reject users with more than one organisation membership. This is a deliberate current limitation, but it prevents full multi-organisation research collaboration.

Before broader institutional onboarding, add explicit active-workspace selection and propagate the selected organisation context through all server actions, queries, signed URLs and UI navigation. Do not infer the active organisation from the first membership.

### Finding G — Operational database advisories

Supabase's current issue report identifies:
- leaked-password protection disabled (security warning);
- 18 foreign keys without covering indexes (performance);
- 110 unused indexes (informational; likely influenced by the very small current data volume).

Enable leaked-password protection. Review missing FK indexes and add those justified by query paths. Do not drop unused indexes solely because the current development dataset has not exercised them.

---

## 5. Scientific workflow benchmarking

The target architecture should borrow proven principles, not imitate any single platform wholesale.

### Nextflow — workflow graph and execution separation

Nextflow models workflows as dataflow graphs of processes connected through channels. Tasks can run asynchronously as inputs become available, and execution is abstracted from the underlying compute environment. It also supports versioned configurations, containers and resumable execution.

**MARKOS BIO implication:** Represent scientific steps as typed process definitions with explicit inputs/outputs and dependencies. Separate workflow definition from execution infrastructure. Preserve intermediate outputs and support restart from the last valid step.

Reference: https://docs.seqera.io/nextflow/workflow and https://www.nextflow.io/

### Galaxy — analysis history and reproducibility

Galaxy preserves analysis histories, tools, datasets and reusable workflows. A completed analysis history can be converted into a repeatable workflow.

**MARKOS BIO implication:** Every project should have an inspectable execution history connecting exact inputs, tool versions, parameters, outputs and downstream analyses. A workflow invocation should be reproducible and exportable.

Reference: https://galaxyproject.org/learn/advanced-workflow/ and https://galaxyproject.org/

### FAIR data principles — data architecture

FAIR requires findability, accessibility, interoperability and reusability, including persistent identifiers, rich metadata, qualified references, formal vocabularies, provenance and usage licences.

**MARKOS BIO implication:** Use stable identifiers, typed entities, explicit relationships, searchable metadata, controlled vocabularies and provenance-rich records. Keep access controlled where required; FAIR does not mean unrestricted public access.

Reference: https://www.go-fair.org/fair-principles/

### IEDB — immunoinformatics method boundaries

IEDB provides distinct APIs and methods for MHC-I/MHC-II binding, MHC-I processing and MHC-NP. Its population-coverage methodology uses genotypic HLA frequencies, considers multi-locus linkage, and reports population coverage, average epitope hits and PC90.

**MARKOS BIO implication:** Keep binding, processing, MHC-NP, B-cell prediction and population coverage as distinct analyses. Clearly identify method and version. The local independent-locus approximation must remain labelled as an approximation and must not be presented as equivalent to IEDB.

References:
- https://tools.iedb.org/main/tools-api/
- https://nextgen-tools.iedb.org/docs/tools/population_coverage/

### AutoDock Vina — preparation and docking are separate scientific decisions

Vina requires appropriate receptor/ligand structures and search-space specification. Protonation and input preparation materially affect results; the scoring function and search are approximations.

**MARKOS BIO implication:** Do not silently convert an RDKit conformer into a docking ligand. Keep receptor preparation, ligand preparation, protonation, binding-site definition, docking, pose review and experimental follow-up as separate traceable stages.

References:
- https://autodock-vina.readthedocs.io/en/stable/
- https://autodock-vina.readthedocs.io/en/stable/faq.html

### OpenMM — simulation protocol and system preparation are first-class

OpenMM's application model requires explicit system, force field, small-molecule parameters, solvent, integrator, constraints, coupling, minimisation, equilibration and simulation output decisions.

**MARKOS BIO implication:** MD should be a separate workflow with a prepared and reviewed system, force-field and parameter provenance, reproducible simulation settings, checkpoints, trajectories, diagnostics and analysis. A short CPU smoke test validates execution infrastructure, not a biological hypothesis.

Reference: https://docs.openmm.org/latest/userguide/

---

## 6. Target architecture recommendation

The architecture should be organised into six layers.

### Layer 1 — Research context and project identity

Core records:
- Research project.
- Research question.
- Disease investigation (optional).
- Programme.
- Research objective.
- Organism, host, strain/isolate, population and biological system.
- Research constraints, intended use and uncertainty.

A project may start from a disease, target, compound, antigen, biomarker, structure, dataset or assay. Disease Intelligence remains a common entry point, not a mandatory prerequisite.

### Layer 2 — Scientific domain model

Typed, versioned entities:
- Organism, strain/isolate, host and disease.
- Gene, protein, pathway, biological target, antigen and biomarker.
- Nucleotide/protein sequence.
- Experimental/predicted/retrieved structure.
- Compound and chemical representation.
- Epitope and HLA restriction.
- Assay, protocol, sample/batch (coded identifiers only), experiment and observation.
- Candidate and candidate assessment.

Large sequence, structure and raw-data files should be stored as immutable artefacts with checksums. PostgreSQL remains the authoritative relational system of record. A graph database should not be introduced until real traversal/query requirements demonstrate that PostgreSQL relationships and recursive queries are insufficient.

### Layer 3 — Versioned workflow definitions

A workflow template contains:
- discipline and research objective;
- template version and status;
- typed stage definitions;
- prerequisite rules;
- accepted input and output schemas;
- validation rules;
- optional/conditional branches;
- engine requirements;
- review requirements;
- scientific limitations;
- stage-gate criteria.

A workflow instance contains:
- project and track;
- pinned template version;
- current state of each step;
- linked input/output record versions;
- prerequisite evaluation;
- waiver/exception rationale;
- execution/job references;
- reviewer and decision history.

Recommended step states:
`not_applicable`, `blocked`, `available`, `in_progress`, `queued`, `running`, `review_required`, `completed`, `failed`, `waived`.

A step must never become completed merely because a form was submitted or a job was queued.

### Layer 4 — Engine registry and execution orchestration

Each engine adapter must declare:
- engine key and scientific discipline;
- software/API and version;
- supported input/output schema versions;
- validation rules;
- execution location and deployment state;
- resource requirements and quotas;
- timeout/retry/idempotency semantics;
- output artefact types;
- known limitations;
- reference test fixtures and acceptance tests.

Keep durable jobs and workers separate from web requests. Preserve the current job ledger, but add workflow-step association, exact input artefact references, input hashes, workflow/template version, engine configuration hash and structured result manifest.

### Layer 5 — Evidence, candidate assessment and governance

Evidence must distinguish:
- source/literature evidence;
- external database evidence;
- computational prediction;
- imported external analysis;
- experimental observation;
- independently replicated observation;
- validated finding.

Evidence assertions should support, contradict, qualify, derive from, validate and supersede relationships. Each assertion should preserve source, date, method, quality, confidence, limitations and reviewer interpretation.

Candidate prioritisation must be discipline-specific and versioned. Keep criterion-level values, weights, missing-data treatment, uncertainty and sensitivity analysis. Do not silently convert missing evidence to zero. Human disposition remains mandatory for advancement.

### Layer 6 — Reporting and collaboration

Provide:
- project research map;
- workflow execution history;
- scientific evidence graph;
- candidate comparison and rationale;
- experiment and validation dossier;
- reproducibility export;
- reviewer/stage-gate history;
- organisation-level reporting.

Reports must distinguish persisted records from validated findings and indicate incomplete data or failed source queries.

---

## 7. Priority implementation backlog

### P0 — Integrity and truthfulness (do first)

1. Reconcile local migration files with the 41 applied production migration records. Produce a safe, forward-only migration plan.
2. Add tenant-aware composite foreign keys for candidate-to-analysis/job and artefact-to-candidate/job relationships.
3. Add database integration tests proving cross-organisation links are rejected.
4. Fix the persistence-mode mismatch in generic registry pages. Make every page explicitly local, Supabase-backed or unavailable.
5. Audit all remaining `DemoProvider`/localStorage usage. Identify which modules are intentionally local prototypes and which must become database-backed.
6. Retry the failed OpenMM production job only after confirming the current worker deployment and database artefact contract; verify stored output and checksums.
7. Enable leaked-password protection and review the 18 unindexed foreign keys.

### P1 — Workflow foundation

1. Define a shared typed workflow schema and versioned template registry.
2. Define workflow instances, track instances and step-state persistence.
3. Implement a deterministic prerequisite evaluator.
4. Support multiple independent branches, loops, waivers and audited exceptions.
5. Add a project-level research map and contextual next-step explanation.
6. Propagate project/programme/entity context into specialist workspaces.
7. Make engine status and scientific workflow status visibly distinct.

### P2 — Scientific domain and evidence integrity

1. Normalise sequence and structure identities and versioning.
2. Add explicit organism/strain, host, population and biological-context relationships.
3. Add typed evidence assertions and source-quality metadata.
4. Unify research artefact and evidence relationship navigation.
5. Add track-specific candidate assessment rubrics with uncertainty and missingness.
6. Replace raw UUID entry with searchable, permission-filtered entity selectors.
7. Add workflow/template/engine version pinning to candidate dossiers.

### P3 — Complete discipline pathways

1. Biological target evidence and prioritisation.
2. Immunoinformatics dependency graph and population coverage quality controls.
3. Vaccine antigen/construct lifecycle and experimental validation plan.
4. Cheminformatics identity, standardisation and compound-library provenance.
5. Structural bioinformatics quality review and structure lifecycle.
6. Receptor/ligand preparation and durable docking pipeline.
7. MD system preparation, analysis, diagnostics and review.
8. Diagnostic intended-use and analytical/clinical validation workflows.
9. Therapeutic hit confirmation, selectivity, lead optimisation and preclinical evidence.
10. Experimental raw-data, QC, deviation and reviewer workflow.

### P4 — End-to-end verification

For each track, maintain representative synthetic/reference fixtures and verify:
- valid input;
- invalid input;
- missing prerequisite;
- failed engine;
- retry/idempotency;
- cancellation;
- output artefact persistence;
- checksum verification;
- tenant isolation;
- review-required state;
- negative result;
- reproducibility/export.

At minimum, run one complete therapeutic, one vaccine/immunoinformatics and one diagnostic example. The examples must be clearly labelled as synthetic or reference validation where appropriate.

---

## 8. Non-negotiable acceptance criteria

The architecture review should not be considered implemented until:

1. A researcher can start from an appropriate scientific entity or research question.
2. A research objective activates only relevant discipline tracks.
3. Each workflow step declares typed prerequisites and explains missing inputs.
4. Independent branches can run in parallel and converge on shared evidence.
5. Workflow definitions are versioned and execution instances are persisted.
6. Every engine output references exact input artefacts, software/version, parameters and checksums.
7. A queued job is not shown as completed science.
8. Computational predictions, external results and experimental observations remain separate evidence classes.
9. Candidate ranking is transparent, discipline-specific and reviewable.
10. All cross-entity relationships enforce organisation ownership at database level.
11. Local and database persistence modes are unambiguous.
12. Every deployed engine has a verified representative execution and retrievable output before being labelled operational.
13. Negative, failed, inconclusive and superseded findings remain traceable.
14. Stage gates use discipline-specific criteria and human review.
15. Data export, backup/restore, role controls and tenant-isolation tests pass.

---

## 9. Audit conclusion

MARKOS BIO does not need another collection of disconnected scientific tools, another dashboard, or a new database technology introduced for its own sake.

It needs a shared scientific workflow layer that coordinates the substantial foundations already present.

The strongest existing assets to preserve are:
- Disease Intelligence and biological record persistence.
- IEDB and RDKit integrations.
- Scientific job ledger, worker leases and private artefact storage.
- Evidence relationships, immutable versions and audit history.
- Persisted research governance and organisation-scoped reporting.

The most important weaknesses to resolve are:
- no real dependency-aware workflow orchestration;
- local/remote persistence ambiguity;
- missing tenant-aware foreign keys on scientific provenance links;
- migration history reconciliation;
- incomplete preparation-to-execution pipelines in molecular modelling;
- limited end-to-end scientific acceptance testing;
- incomplete experimental, diagnostic, vaccine and therapeutic evidence portfolios.

**Final recommendation:** Treat this audit as the baseline for Markos Bio Discovery OS Scientific Workflow Architecture 2.0. Do not start broad feature development until P0 integrity issues are resolved and the shared workflow schema is approved. Preserve existing work, make additive migrations, and require scientific execution evidence for every operational capability claim.
