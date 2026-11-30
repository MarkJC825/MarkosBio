# Phase 6: Institutional engagement and pilot execution plan

## 1. Purpose

Convert the MARKOS BIO flagship demonstration into a small, evidence-generating institutional pilot. The objective is to validate research workflows and institutional fit before pursuing broad deployment.

## 2. Partner segmentation

| Partner segment | Primary engagement proposition | Requested counterpart |
|---|---|---|
| Universities | Connected research workflows for postgraduate, faculty and multidisciplinary programmes | PI, dean/department head, research office |
| Public-health research institutes | Traceable disease and biological evidence workflows that complement existing surveillance and laboratory systems | Scientific programme lead, bioinformatics/public-health lead |
| Biotechnology organisations | Better organisation of discovery evidence, computational records, experimental hand-offs and translation planning | R&D lead, scientific founder, product development lead |
| Funding programmes | Evidence-led pilot of African research infrastructure with measurable institutional adoption and workflow outcomes | Programme officer, innovation/health research lead |

## 3. Initial partner profile

Prioritise an institution that has:
- an active infectious-disease, biotechnology, pharmaceutical or diagnostic research programme;
- a principal investigator willing to sponsor a bounded pilot;
- a small research team available for structured feedback;
- an IT/security contact able to review the proposed deployment;
- a research-governance contact able to define permitted data;
- a research question that can initially be addressed with synthetic and public non-sensitive data.

Do not prioritise institutional prestige over a named champion, available researchers and a realistic research question.

## 4. Recommended first-pilot configuration

**One host institution, one organisation workspace, one research programme, one principal research question, and a small cohort.**

This is intentionally narrower than a multi-institution shared deployment. Current architecture notes identify single-active-organisation limitations in parts of the application. Cross-organisation collaboration and organisation switching must not be assumed to work until explicitly implemented and tested.

Suggested pilot cohort: 5–10 users including a scientific lead, research users and an institutional IT/governance contact. Final size is agreed with the host.

## 5. Engagement sequence

### Gate A — Product readiness
- Verify the Phase 5 demonstration on the deployed application.
- Execute the nucleotide and protein validation paths.
- Verify RDKit service connectivity and actual returned descriptors.
- Verify IEDB submission and result retrieval using synthetic input.
- Verify disease/biological/countermeasure record persistence and reporting.
- Record deployment and external-service failures transparently.

### Gate B — Institutional discovery
- Identify a named scientific champion.
- Conduct a 45–60 minute workflow discovery meeting.
- Document the institution's current tools, hand-offs, pain points and data restrictions.
- Select one pilot research question.
- Confirm whether the platform's current capabilities are relevant to that question.

### Gate C — Pilot agreement
- Finalise pilot charter, scope, duration, roles and measures.
- Confirm permitted data categories and external-service disclosures.
- Agree support, cost, intellectual-property, publication and exit terms.
- Obtain institutional approvals and execute the necessary agreements.

### Gate D — Technical and governance onboarding
- Create the host organisation workspace and named accounts.
- Verify role permissions and organisation isolation.
- Verify server-side authorisation and row-level security.
- Verify private storage access and audit history.
- Confirm backups, retention, export and deletion arrangements.
- Test account suspension and offboarding.
- Confirm incident contacts and escalation procedure.

### Gate E — Pilot execution
- Run the 12-week agreed programme.
- Hold weekly or fortnightly check-ins.
- Record workflow completion, errors, user feedback and feature requests.
- Review provenance and scientific interpretation with the institutional lead.
- Do not expand data sensitivity or research scope without a documented approval gate.

### Gate F — Evaluation and continuation
- Produce a pilot evaluation report.
- Review agreed measures and unsuccessful workflows.
- Agree platform changes and any remaining security requirements.
- Decide whether to extend, expand, pause or close the pilot.
- Obtain permission before naming the institution or publishing results.

## 6. Security gates without derailing product development

Security work should be risk-based and tied to integration milestones.

| Integration point | Minimum verification |
|---|---|
| User onboarding | Authentication, account lifecycle, least-privilege role assignment |
| Research record persistence | RLS, organisation ownership, server-side authorisation |
| File upload and retrieval | Private bucket, file validation/quarantine where applicable, signed access |
| External scientific tools | Data classification, user authorisation, disclosure warning and provenance |
| Research review and stage gates | Reviewer permissions, submitter/reviewer separation, immutable version references |
| Pilot close-out | Export, retention/deletion, access revocation and audit review |

The pilot begins with synthetic and public non-sensitive data. Confidential, patient-identifiable or regulated data remains out of scope until specific controls and institutional approvals are verified.

## 7. Pilot scorecard

Capture a baseline and agree targets with the host before starting.

- Active and successfully onboarded users.
- Completion rate for selected research workflows.
- Proportion of sampled outputs with complete provenance fields.
- Proportion of in-scope records explicitly linked to the research programme.
- Successful report generation and review.
- User-reported task completion and friction.
- Technical reliability, latency and failure reasons.
- Permission and tenant-isolation test results.
- Number of unresolved critical issues at pilot close.

Do not use raw record counts as evidence of scientific quality or institutional impact.

## 8. Engagement materials to prepare

1. Institutional pilot proposal.
2. Two-page executive brief for senior leadership.
3. Technical architecture and capability-boundary note.
4. Pilot workflow demonstration using NOVA-26 synthetic data.
5. Security and data-governance questionnaire.
6. Pilot charter and roles/responsibilities matrix.
7. Budget and resourcing worksheet.
8. Memorandum of understanding / collaboration agreement draft for legal review.
9. Pilot evaluation template.

## 9. Immediate action list

1. Finish and verify Phase 5 deployed end-to-end demonstration.
2. Prepare a two-page institutional executive brief from the pilot proposal.
3. Prepare the technical/security due-diligence pack.
4. Build a shortlist of institutions with a named potential scientific champion.
5. Hold discovery meetings before customising the pilot.
6. Select one host institution and one bounded research programme.
7. Confirm funding route and budget after the pilot scope is agreed.

## 10. Claims discipline

Use the following descriptions consistently:
- "Research platform in development" or "pilot-ready for the agreed non-sensitive workflow" only after the relevant readiness gate.
- "Connected research records and computational workflows" rather than "end-to-end validated drug/vaccine discovery".
- "External IEDB MHC prediction integration" rather than claiming a proprietary immunogenicity engine.
- "RDKit molecular standardisation and descriptors" rather than claiming docking or antiviral screening.
- "Research governance and audit trail" rather than claiming regulated QMS or validated electronic signatures.
- "Complements institutional systems" rather than claiming to replace surveillance, laboratories, clinical trial systems or regulators.
