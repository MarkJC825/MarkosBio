# MARKOS BIO Discovery OS — Scientific Workflow Architecture 2.0

## Purpose

Make the product follow defensible scientific practice across disciplines. The application should guide a researcher from a research question to appropriate evidence, analysis, review and decisions without forcing every project through one linear pipeline.

This is an architecture and delivery specification. It does not claim that every proposed workflow or engine is already implemented or operational.

## Product principles

1. Research-question first. Disease Intelligence remains a common entry point, but projects may also begin from a target, compound, antigen, biomarker, assay or existing dataset.
2. Branch by scientific objective. Vaccine, therapeutic, diagnostic, structural, computational and experimental tracks have distinct methods and acceptance criteria.
3. Dependency-aware, not menu-order-driven. A tool is offered when its required inputs and prerequisite decisions exist. Users may record a justified exception.
4. Evidence before advancement. Every important decision records supporting and contradicting evidence, uncertainty, limitations, reviewer and rationale.
5. Predictions are not observations. Literature evidence, computational predictions, experimental observations, independent replication and validated outcomes remain distinct.
6. Provenance is intrinsic. Preserve source identifiers, accession/version, sequence or structure checksum, software/engine version, parameters, input artefacts, execution timestamps, operator and output checksums.
7. No false completion. A queued job, UI record, imported result or successful HTTP response is not proof of a scientific computation. Success requires engine completion and persisted, inspectable outputs.
8. Human scientific judgement remains explicit. Ranking is decision support, not autonomous target validation or candidate approval.
9. Tenant and data safety. Organisation isolation, role checks, private artefact storage and audit history apply across all tracks. No patient-identifiable data in development workspaces.
10. Preserve existing work. Migrations and workflow changes must be additive, tested, reversible where practical and compatible with existing records.

## Current-state observations from the repository

The repository already contains substantial foundations: disease investigations; biological records and target registry; separate therapeutic, vaccine, diagnostic and immunoinformatics records; molecular informatics endpoints; structure retrieval/prediction paths; scientific job ledger and worker adapters; experiments, assay results and QC; candidate dossiers; evidence relationships; programme governance and stage gates.

Existing documentation explicitly distinguishes implemented capabilities from outstanding work. Examples include:

- Sequence validators perform alphabet/composition and record-integrity checks; they do not establish biological identity, function or target validity.
- PDB parsing is not equivalent to full structural quality assessment.
- Immunoinformatics includes IEDB MHC prediction and selected B-cell/processing adapters, while other methods remain outstanding or externally supplied.
- Docking has an execution component, but complete receptor/ligand preparation and durable end-to-end review remain incomplete.
- An OpenMM CPU smoke test validates a simulation software path, not a therapeutic protein-ligand simulation; worker deployment and complete preparation remain outstanding.
- Assay records capture experimental evidence but do not perform wet-lab experiments.
- The product's development/local-data mode and database-backed mode must be made unambiguous in the UI.

These boundaries must be reflected in workflow status, tool descriptions and completion criteria.

## Target end-to-end architecture

### Shared research lifecycle

A project may use the following lifecycle, with optional branches:

1. Frame — research question, intended outcome, scope, organism/population/system, constraints and uncertainty.
2. Contextualise — disease/pathogen/host biology, literature and database evidence, existing interventions and knowledge gaps.
3. Generate hypotheses — targets, antigens, biomarkers, pathways, compounds or assay hypotheses as appropriate.
4. Prioritise — transparent criteria, evidence strength, feasibility, selectivity, safety liabilities, novelty claims only where properly supported, and unresolved questions.
5. Characterise inputs — sequence, structure, chemical identity, sample/dataset metadata and provenance.
6. Analyse — invoke only the relevant scientific tracks and computational engines.
7. Review — inspect outputs, warnings, controls, uncertainty, method limitations and independent review requirements.
8. Validate — plan/record experimental confirmation using suitable facilities, protocols, controls and quality systems.
9. Decide and translate — advance, hold, reject or request more evidence; retain rationale and link downstream development activities.
10. Report and learn — reproducible dossier, full provenance, negative findings and versioned conclusions.

The lifecycle is not a mandatory single sequence. A project can start from an existing compound or dataset, loop back after failed experiments, or run multiple tracks in parallel.

### Discipline-specific pathways

#### A. Biological intelligence and target discovery

Research question → organism/host biology → pathway and molecular hypothesis → candidate target registry → evidence collection → target assessment → sequence retrieval/validation → structure retrieval/prediction/quality review → target decision.

Target assessment should consider, where relevant: biological role, essentiality evidence and life-stage context, genetic/functional validation, host homology and selectivity, conservation/variation, resistance risk, tractability/druggability, subcellular localisation, assay availability and known liabilities. Missing evidence is recorded as unknown, not scored as negative.

#### B. Immunoinformatics and vaccine research

Vaccine objective → antigen/strain/life-stage rationale → source sequence and accession → sequence quality and conservation → epitope/processing predictions → HLA restriction and population analysis → antigenicity/allergenicity/toxicity assessment using named methods → candidate/construct design → structural assessment where justified → experimental immunological validation plan.

Do not require docking or small-molecule workflows for every vaccine project. MHC binding, antigenicity and predicted epitope scores are not proof of immunogenicity, protection or clinical efficacy. Population coverage must disclose frequency source, population representativeness, assumptions and method limitations.

#### C. Cheminformatics and therapeutic discovery

Therapeutic hypothesis → target and mechanism evidence → target tractability and assay context → compound sourcing/registration → chemical identity and structure standardisation → physicochemical/property analysis → library filtering and similarity/substructure analysis → screening → hit review → hit confirmation and selectivity → lead optimisation → experimental ADME/PK/toxicity and efficacy evidence → preclinical decision.

Keep submitted structures and standardised structures separately. Preserve stereochemistry, salt/tautomer/protonation decisions and software versions. Drug-likeness filters are heuristics, not proof of bioavailability or safety.

#### D. Structural bioinformatics and molecular modelling

Biological question and selected macromolecule → sequence/accession verification → experimental structure search → prediction only if justified → model/structure quality and confidence review → biological assembly, chain, ligand/cofactor and missing-region review → binding-site definition → receptor/ligand preparation with explicit decisions → docking or other modelling → pose/interaction review → molecular dynamics only when a justified, parameterised system exists → experimental follow-up.

A parser accepting a PDB file must not be labelled as validating structural quality. Docking scores are not binding free energies or proof of activity. MD trajectories require system preparation, force-field provenance, equilibration and analysis diagnostics.

#### E. Diagnostic research

Clinical/research use case → intended-use and target population → analyte/biomarker rationale → reference method and sample context → candidate selection → assay principle and design → analytical performance plan (accuracy, precision, analytical sensitivity/specificity, LoD/LoQ as applicable, interference, cross-reactivity, reproducibility) → clinical performance study plan → independent review and regulatory/quality pathway.

Do not route diagnostic candidates through therapeutic target scoring or vaccine epitope stages unless a scientific reason exists.

#### F. Experimental research and assay evidence

Hypothesis and protocol version → biosafety/ethics and sample governance → materials/instrument metadata → controls and replicates → raw observations → QC/deviation review → statistical analysis → independent review → interpretation and decision. Preserve failed runs, exclusions and negative findings. MARKOS BIO records and analyses supplied data; it does not conduct laboratory work.

#### G. Cross-cutting evidence, governance and translation

All tracks share evidence sources, artefacts, provenance, programmes, review, audit, stage gates and reporting. Governance should not impose identical scientific criteria across different disciplines; stage-gate templates must be track-specific and versioned.

## Shared domain model requirements

Use explicit, tenant-scoped relationships rather than free-text identifiers where entities already exist.

Core entities and relationships:

- Organisation, membership, role and workspace.
- Research project/investigation and one or more research questions.
- Programme and discipline-specific research track.
- Organism, strain/isolate, host, disease context and life stage.
- Biological entity: gene, protein, pathway, target, antigen or biomarker.
- Sequence record and structure record, each versioned and checksum-addressable.
- Compound and chemical representation (submitted and standardised).
- Evidence source and evidence assertion, including supports/contradicts/qualifies relationships.
- Analysis definition, engine/version, job, immutable input snapshot, parameters and output manifest.
- Research artefact and typed artefact-to-artefact relationship.
- Candidate, assessment, criteria set/version, score components, uncertainty and human disposition.
- Protocol, experiment, sample manifest (coded IDs only), assay result, control, replicate, QC event and deviation.
- Review, decision, stage gate, audit event and report.

Relationship rules:

- A target/antigen/compound/biomarker may be linked to multiple investigations and programmes through explicit join records.
- A sequence or structure is a versioned artefact linked to the biological entity it represents; do not overwrite prior versions.
- A prediction must reference exact input artefacts and exact engine configuration.
- Candidate scores must retain criterion-level values, weights, missing-data treatment and rubric version. Never silently treat missing evidence as zero.
- Every status transition records actor, timestamp, rationale and supporting evidence.
- Enforce tenant-aware foreign keys and RLS for every organisation-scoped relation.

## Workflow orchestration requirements

Implement a shared workflow layer with:

- Track templates and versioned stage definitions.
- Explicit prerequisites expressed as typed dependencies, not hard-coded menu order.
- available, blocked, in_progress, review_required, completed, waived and not_applicable states with explanations.
- Waiver/exception requiring a reason and audit event.
- Contextual next-step recommendations showing why a step is relevant and what inputs are missing.
- Multiple active branches and loops after new evidence or failed results.
- A clear distinction between a workflow step being completed and an external engine actually executing successfully.
- Deep links from each workflow step to the existing specialist workspace; retain specialist workbenches rather than replacing them with one monolithic form.

## User experience changes

1. Keep Disease Intelligence as a shared entry point, but add project creation from other starting points (target, compound, antigen, biomarker, dataset or assay).
2. Add a project-level research map showing completed, active, blocked and optional steps across branches.
3. Add an explicit “Why this step?” explanation and required-input checklist to each recommended operation.
4. Add contextual links that carry project/programme/entity IDs safely into specialist workspaces.
5. Replace raw UUID text entry with searchable, permission-filtered entity selectors wherever possible.
6. Show storage mode clearly: browser-local, Supabase/database-backed, or unavailable. Do not show a record-level Supabase badge that implies the entire workspace is database-backed when the global mode is local.
7. Label each capability as live execution, queued execution, external/imported result, structured record only, prototype or planned.
8. Display method limitations next to outputs, not only in documentation.
9. Keep full raw results and provenance accessible alongside interpreted summaries.
10. Make mobile layouts usable for navigation and review without hiding important scientific context.

## Delivery plan

### Workstream 0 — Baseline and safety

- Freeze scope for the architecture pass; no broad dependency upgrades.
- Inventory routes, components, server actions, migrations, workers, external engines and tests.
- Produce a capability matrix with evidence for each status: live, queued, imported/record-only, prototype, planned.
- Run current build, type checks, unit/integration tests and scientific regression tests.
- Confirm active branch, latest main and outstanding PRs before changes.

### Workstream 1 — Workflow foundation

- Define typed project/track/stage schemas and versioned workflow templates.
- Add a shared workflow service that computes prerequisites and status from persisted records.
- Add project research-map UI and contextual next-step panel.
- Add safe links/context propagation to existing workspaces.
- Do not migrate existing scientific records until compatibility and rollback are tested.

### Workstream 2 — Data relationships and evidence

- Replace free-text UUID fields with selectors and validated foreign keys.
- Add missing typed relationships for target, antigen, sequence, structure, compound, candidate, experiment and evidence.
- Add evidence assertions and criterion-level candidate assessments only where current schema does not already support them.
- Add tenant-aware FK and RLS tests.

### Workstream 3 — Discipline-specific pathways

- Implement and test target discovery/prioritisation.
- Complete immunoinformatics pathway dependencies and method transparency.
- Complete cheminformatics and therapeutic discovery pipeline.
- Complete structural bioinformatics and molecular modelling pipeline.
- Implement diagnostic workflow and analytical validation records.
- Connect experimental evidence and track-specific stage gates.

### Workstream 4 — Engine reliability

- Verify every engine against reference inputs and expected outputs.
- Ensure durable jobs, retries, cancellation, timeouts, idempotency and artifact persistence.
- Distinguish worker deployment state from code existence.
- Add scientific regression fixtures and engine-version provenance.
- Never promote a tool to “live” based on UI presence or a mocked response.

### Workstream 5 — Governance and release

- Test tenant isolation, role permissions, audit immutability, storage policies and data export.
- Run end-to-end workflows for at least one therapeutic, one vaccine/immunoinformatics and one diagnostic example.
- Confirm negative/failed/review-required paths.
- Deploy preview, inspect logs and smoke-test production before merging.

## Acceptance criteria

The architecture pass is complete only when:

- A user can create a project from an appropriate starting entity and select a research objective.
- The system recommends discipline-appropriate steps and explains dependencies.
- Different tracks can proceed independently and converge on shared evidence and governance.
- Existing records remain accessible and linked correctly.
- No unsupported scientific claim is created by automatic scoring or workflow state.
- Every displayed computational result is traceable to actual inputs, engine, version, parameters and persisted output.
- Local versus database persistence is explicit and consistent.
- Tenant isolation and role permissions pass automated tests.
- Each delivered capability has an auditable test result and deployment status.

## Non-goals

- Forcing all projects through every discipline.
- Replacing specialist scientific engines with a generic AI score.
- Claiming clinical efficacy, diagnostic performance, target validation or outbreak surveillance from computational outputs.
- Automatically advancing candidates without human review.
- Replacing existing workbenches before equivalent functionality is proven.
- Treating the architecture document itself as implementation completion.
