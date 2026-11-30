# Phase 4: Connect the entire research experience

Phase 4 establishes a shared operating layer across the scientific modules while preserving their distinct scientific data models.

## Shared research programmes

Therapeutic discovery, vaccine research, immunoinformatics and diagnostic research can reference the same organisation-scoped programme. Where a record has no programme association, it remains unassigned rather than being attributed by inference. Disease investigations and biological records can be linked through explicit foreign keys and are included in programme reporting only when a traceable relationship exists.

## Evidence and provenance

The evidence relationship register supports the three Phase 3 research record types alongside targets, compounds, source documents, experiments, assay observations, screening jobs and candidate assessments. Relationships can be pinned to exact record versions. Programme scope and organisation ownership are checked before links are saved.

The record-version register displays immutable database snapshots. Audit events record changes and actor identity where available. These controls improve traceability; they are not a validated electronic-signature system or a regulated QMS.

## Governance boundaries

The authenticated database and row-level security enforce organisation membership for persisted records. The governance, programme charter, milestone and stage-gate planning screens include local prototype elements. Those planning screens must not be interpreted as server-enforced approvals or electronic sign-offs. Programme governance records require a dedicated persisted workflow before they can be used as controlled approvals.

## Integrated reporting

The Research Portfolio Reporting workspace queries organisation-scoped data from disease intelligence, biological intelligence, therapeutic discovery, vaccine research, immunoinformatics, diagnostic research, evidence relationships, experiments, assays, screening and candidate decisions. It reports programme-linked record counts, recent audit events, recent record versions and selected provenance completeness indicators.

The report:
- distinguishes missing links from evidence of absence;
- counts persisted records, not validated findings;
- uses explicit foreign-key relationships rather than inferred programme attribution;
- warns when a source query fails or a result set reaches the report limit;
- exports the generated snapshot as JSON with its generation timestamp and scope.

## Navigation and user experience

The global workspace navigation includes the scientific modules and their shared controls. Standalone evidence and governance pages are linked from the reporting workspace. Each Phase 3 workspace identifies its Supabase-backed persistence mode; local prototype screens retain an explicit local-data boundary.

## Operational limitations

- A single active organisation is required by current server actions. Multi-organisation switching is not yet implemented.
- Report queries are capped at 1,000 rows per dataset and audit/version views use bounded recent-event windows.
- External IEDB processing is performed by IEDB, not by a MARKOS BIO-hosted prediction model.
- Authentication, RLS and auditability do not by themselves establish regulatory compliance, clinical validation, GLP/GMP status or institutional ethics approval.
- Programme governance plans, milestones and stage-gate decisions remain local prototypes until migrated to dedicated organisation-scoped tables and server-enforced reviewer workflows.

Phase 4 integration is therefore a connected research and reporting experience, not a claim that every prototype subsystem has become a controlled production workflow.
