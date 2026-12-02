# Shared scientific data model and project integration (P2)

## Design

The platform uses a relational shared identity and relationship layer over distinct discipline-specific scientific registers. It does not collapse biology, chemistry, vaccine research, immunoinformatics, diagnostics, experiments and governance into a generic scientific-record table.

The research_project_record_links table is the canonical project-level link registry. Every row carries a typed record discriminator, original record UUID, display label, optional immutable record-version pin, optional workflow step, and exactly one typed foreign-key column. The typed foreign keys include the organisation key, so PostgreSQL rejects cross-tenant references independently of RLS. A workflow-step link is valid only when that step belongs to the same project. A version pin must match the linked record's exact entity type and ID.

The authoritative record remains in its existing register. A link is an association, not a copy or a scientific conclusion. Multiple pathways can reference the same record. Project-level uniqueness prevents accidental duplicate links while allowing the same record to participate in different projects.

## Connected execution and artefact provenance

Scientific engine jobs and their output artefacts now carry optional project_id and workflow_step_id. A job attached to a workflow step inherits that step's project. Output artefacts inherit the exact project and workflow context from the source job. One engine job can be attached to a workflow step at a time. Existing unscoped jobs remain intact; no project attribution is inferred from programme IDs.

## Supported linked records

Programme, disease investigation, target, compound, evidence source, biological sequence/structure record, pathogen variant, vaccine research record, immunoinformatics analysis, diagnostic research record, experiment, assay observation, screening job/result, candidate assessment, scientific candidate, engine job, research artefact, uploaded research file and molecular analysis.

## Evidence semantics

- Literature/source evidence is distinct from computational output and experimental observation.
- A derived result retains its source record and immutable version where one exists.
- A prediction is not converted into an experimental observation by linking it to an experiment.
- Negative, contradictory and unreviewed evidence remain first-class records.
- Project membership does not imply programme attribution or biological validity.

## Tenant and operational boundaries

- Composite foreign keys enforce organisation ownership for every typed record link.
- RLS restricts project link visibility and mutation by workspace role.
- Project and workflow associations are explicit. Historical records are not bulk-attributed by guessing from labels, programme names or timestamps.
- Existing record IDs, versions, evidence relationships, jobs and files are preserved.
- A project link is not an electronic signature, regulatory approval or independent scientific review.
