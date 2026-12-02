# Scientific workflow foundation (P1)

## Purpose

A research project represents the scientific objective and its organisational context. A workflow instance represents one execution of a published, versioned research pathway for that project. Workflow orchestration determines which work is ready, blocked, not applicable or awaiting review. It does not infer scientific facts, execute engines or establish scientific validity.

## Core records

- `research_projects`: organisation-scoped objective, research question, optional programme and disease-investigation links, status and metadata.
- `scientific_workflow_templates`: globally reusable, versioned and immutable workflow definitions. Published versions are checksum-protected.
- `scientific_workflow_instances`: one project execution pinned to an exact template ID, key, version and JSON definition snapshot.
- `scientific_workflow_steps`: materialised step records with immutable definition snapshots, typed dependency keys, current state, input/output references and optional engine-job link.
- `scientific_workflow_facts`: explicit organisation-scoped Boolean findings for prerequisite facts. A missing row means unknown; `false` means explicitly absent; `true` means explicitly established. Every update records a rationale, actor and evidence references.
- `scientific_workflow_events`: append-only transition and fact history. Client roles can read events but cannot directly insert, update or delete them.

## Dependency semantics

Each template step may define:

- `dependsOn`: other step keys that must be terminal before this step becomes available.
- `requires`: Boolean fact keys that must be explicitly true.
- `optionalWhen`: a Boolean fact key that controls an optional branch.

A dependency is satisfied only when its upstream step is `completed`, `waived` or `not_applicable`. A required fact that is unknown or false blocks the step. An optional branch is blocked while applicability is unknown, activated when true, and marked `not_applicable` when false.

The evaluator validates step keys, dependency references and acyclic structure, then evaluates in topological order. Results are returned in template-authored order so the user interface remains stable. Persisted `blocked` and `available` states are derived values and are recalculated from current facts and upstream states; they are not treated as durable progress.

## Step states

| State | Meaning |
|---|---|
| `blocked` | A required fact, applicability decision or upstream step is unresolved |
| `available` | All prerequisites are satisfied and the step may begin |
| `in_progress` | A researcher has begun the step |
| `queued` | Work has been accepted for execution or external processing |
| `running` | Work is executing |
| `review_required` | The work is ready for independent review |
| `completed` | The step has a recorded output reference |
| `failed` | Execution or research work failed and a failure rationale is recorded |
| `waived` | An authorised programme lead waived the step with a rationale |
| `not_applicable` | An optional branch was explicitly determined not to apply |

Calculated states cannot be set directly by clients. Step transitions are guarded by database triggers, checked against the transition graph, and written to the event ledger in the same transaction. Completion requires at least one output reference. Waivers require an owner, administrator or principal-investigator role and a documented rationale. Review steps require a reviewer or programme lead; decision steps require a programme lead.

## First published templates

The first template catalogue contains version 1 of:

1. Biological target assessment.
2. Vaccine antigen and immunoinformatics assessment.
3. Therapeutic and molecular discovery.
4. Diagnostic assay development.
5. Experimental validation.

These templates are reusable research scaffolds. Their prerequisite facts are explicit prompts for researchers to substantiate. A template does not claim that a target is valid, an epitope is immunogenic, a compound is active, a diagnostic is clinically valid or an experiment has been performed.

## Persistence and security

- Projects and workflow records are organisation-scoped and protected by RLS.
- Composite foreign keys enforce organisation ownership across projects, instances, steps, facts and engine-job references.
- Published template versions and instance definition snapshots are immutable.
- Direct client writes to workflow events are denied. Private-schema trigger functions append events as part of guarded database transitions.
- Workflow instances and steps cannot be deleted by ordinary authenticated users. Projects with workflow history must be archived rather than deleted.
- Workflow facts cannot be deleted; a changed finding is recorded as a new fact event with its previous value, rationale and evidence references.

## Current boundaries

- Fact evidence references and step input/output references are structured JSON references at this stage. P2 will connect them to typed evidence, biological, chemical, structural, candidate and experimental artefacts with relational provenance.
- Engine execution is not performed by the workflow evaluator. P3 will connect specialist pathway steps to durable engine jobs and their outputs.
- A step completion records a researcher-supplied output reference. It does not certify scientific correctness or independent validation.
- Template versioning is immutable. A changed pathway must be published as a new version; existing instances continue to use their pinned snapshots.

## P1 acceptance criteria

- A researcher can create an organisation-scoped project and link an existing programme or disease investigation.
- A researcher can instantiate a published workflow template; the database materialises the complete step set and pins the exact version.
- The evaluator accepts persisted derived states and recalculates them deterministically.
- Recording true, false or unknown facts has distinct and predictable effects on readiness.
- Independent branches can progress concurrently.
- Invalid transitions, premature completion, unauthorised review/decision actions and unsupported waivers are rejected by the database.
- Step transitions, outputs, failures, waivers, fact changes and workflow status changes create append-only event records.
- RLS and composite foreign keys preserve organisation boundaries.
- The user-facing workspace reads and writes workflow state through Supabase, not browser-local storage.
