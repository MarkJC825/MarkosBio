# MARKOS BIO Discovery OS: Domain Model and Supabase Readiness

**Status:** Design baseline; not a live database migration.  
**Purpose:** Keep application modules aligned while the product is developed against the local demonstration store.

## Design principles

1. Scientific records are provenance-bearing records, not anonymous text fields.
2. Submitted values are immutable evidence of what a researcher entered. Derived values carry software and pipeline versions.
3. A computation is not an experimental result. Store evidence class and method with every result.
4. Programme and organisation ownership must be explicit before multi-user access is enabled.
5. Deletion and correction must preserve auditability for scientific records.
6. Private programme data must never enter shared or commercial datasets without explicit rights and consent.
7. No scientific prediction is presented as measured activity, efficacy, safety, novelty, or clinical evidence.

## Core entities

| Entity | Purpose | Key relationships |
|---|---|---|
| organisations | Tenant / institution boundary | memberships, programmes |
| memberships | User role within an organisation | user, organisation |
| programmes | Disease-area discovery programmes | targets, compounds, evidence, experiments |
| targets | Biological target records | programme, sequences, structures |
| target_sequences | Versioned amino-acid sequences and source accessions | target |
| target_structures | PDB / AlphaFold / partner structure references and versions | target |
| compounds | Registry identity and preferred record | programme, source records |
| compound_submissions | Original submitted structures, never overwritten | compound, submitter |
| molecular_analyses | RDKit-derived identifiers, descriptors and pipeline version | compound, submission |
| compound_libraries | Named compound collections | programme, organisation |
| compound_library_members | Membership and inclusion rationale | library, compound |
| screening_runs | Immutable computational run configuration | programme, target, library |
| screening_results | Per-ligand outputs and provenance | run, compound |
| experiments | Planned and performed assay records | programme, target, compound |
| experiment_results | Observations, units, replicates and controls | experiment, compound |
| evidence_sources | Publications, patents, databases, protocols | programme |
| candidate_assessments | Stage-gated decisions and rationale | programme, compound |
| files | Scientific documents and data assets with access metadata | parent entity |
| audit_events | Append-only security and scientific change history | actor, organisation, entity |

## Scientific record requirements

### Compounds
- Preserve submitted SMILES exactly as received, with whitespace-normalised copy recorded separately if needed.
- Store canonical isomeric SMILES as a derived field, never as a replacement for the submission.
- Store InChI and InChIKey when generation succeeds.
- Store formula and descriptors with RDKit version and pipeline identifier.
- Record salt, tautomer, protonation and stereochemistry policy explicitly. Current RDKit batch processing does not normalise these.
- Record source type, source reference, material/provider and batch identifier where applicable.

### Targets
- Store organism name and NCBI taxonomy ID.
- Store gene/protein identifiers and accession version.
- Preserve the sequence snapshot and retrieval date; accession alone is not a reproducible sequence record.
- Store structure source, accession, chain, resolution/confidence where known, model version and preparation history.
- Record target validation evidence separately from computational plausibility.

### Screening runs
- Capture method and software version, parameters, random seeds, input structure hashes, receptor/ligand preparation protocols, date and operator.
- A run cannot be marked reproducible if critical inputs or parameters are missing.
- Store raw outputs as immutable artefacts and parsed values as derived records.
- Similarity, docking score and model score must remain distinct metrics; none is direct evidence of biological activity.

### Experiments
- Require assay type, biological system, protocol/version, controls, concentrations/units, conditions, replicate structure, raw data location, analysis method and deviations.
- Store negative, failed and inconclusive outcomes. Do not only retain positive findings.
- Record biological and technical replicates separately.

## Access model to implement when Supabase is connected

- Organisation-scoped tenancy.
- Roles: organisation_owner, admin, researcher, reviewer, read_only.
- Programme-level access grants for external collaborators.
- Row Level Security on every tenant-owned table.
- Private object storage buckets; short-lived signed URLs for authorised file access.
- Service-role credentials only in server-side runtime; never in browser bundles.
- Audit events for membership changes, permission changes, exports, record edits and screening execution.
- Explicit consent and data-use terms before aggregating customer data into shared datasets.

## Migration sequence

1. Organisations, profiles and memberships.
2. Programmes and role / programme grants.
3. Targets, sequence snapshots and structure references.
4. Compounds, submissions and molecular analyses.
5. Libraries and versioned membership.
6. Screening runs and results.
7. Experiments and experiment results.
8. Evidence sources, candidate assessments and files.
9. Audit events, retention policies, exports and operational monitoring.

## Current implementation boundary

The present frontend uses a browser-local demonstration store. It is useful for interface development only. It is not multi-user, backed up, access-controlled or suitable for confidential research data. The RDKit microservice is separately token-protected; the Next.js API proxy must remain the only browser-facing route to it.

Supabase connection should begin only after the domain model, user flows, access rules, and migration tests have been reviewed together. The schema should be implemented through version-controlled SQL migrations, not manual dashboard-only table creation.
