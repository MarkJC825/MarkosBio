# SCD Human-Disease Research Track — Architecture Specification

**Status:** Design specification; not yet implemented in the application  
**Date:** 13 December 2026

## 1. Why SCD needs a distinct track

Sickle cell disease is an inherited human haemoglobinopathy, not an infectious organism. It must not be represented as a pathogen or forced through pathogen taxonomy, strain registration, pathogen conservation, antigen discovery or pathogen-target workflows.

The current Disease Intelligence record contains pathogen fields and a pathogen-type constraint. This is semantically inadequate as the canonical representation of a human genetic disease. The SCD programme can be documented and governed now, but production implementation requires a human-disease context model.

## 2. Recommended domain model

### Human disease investigation
- Investigation ID, organisation ID, programme ID.
- Condition name and condition class (for example, inherited haemoglobinopathy).
- Research question and intended outcome.
- Geographic scope, care setting and population context.
- Status, priority, creator and timestamps.

### Population and genotype context
- Population context ID and investigation ID.
- Genotype: HbSS, HbSC, HbS/β0-thalassaemia, HbS/β+-thalassaemia, other or unspecified.
- Age band; sex only where scientifically justified; population descriptors with careful governance.
- Diagnostic confirmation method.
- Treatment exposure and transfusion context.
- Cohort/site and recruitment period.
- Explicit unknown and not-reported states.

Do not use race as a biological proxy. Genetic ancestry should only be used when measured, justified and governed; distinguish it from geography, ethnicity, nationality and social determinants.

### Mechanism and phenotype records
Mechanisms may include HbS polymerisation, red-cell dehydration/deformability, haemolysis, adhesion, endothelial dysfunction, inflammation, coagulation/thromboinflammation and organ-specific injury.

Phenotypes may include VOC/pain, acute chest syndrome, stroke, kidney, retinal, pulmonary, cardiac, infection, function and quality of life.

For each record, capture evidence type (clinical, human mechanistic, ex-vivo, animal, computational or literature synthesis), measurement method, units, timing, specimen, source, uncertainty and whether evidence supports, contradicts or is uncertain for a hypothesis.

### Intervention exposure
Record hydroxyurea/hydroxycarbamide, transfusion, disease-modifying therapy, transplant/gene therapy and supportive care as exposures with dose, duration, adherence and indication where available. Do not infer treatment response from exposure alone.

## 3. Workflow

1. Frame the human disease question and population.
2. Define genotype and phenotype/outcome.
3. Link literature and registry evidence with provenance.
4. Map mechanism-to-phenotype relationships, including contradictory evidence.
5. Record treatment exposure and residual risk.
6. Assess dataset/assay feasibility and confounding.
7. Generate falsifiable hypotheses.
8. Run supported computational analyses only when valid data are available.
9. Design institutionally reviewed experiments or clinical studies.
10. Review, ratify and preserve a reproducible evidence dossier.

No step should depend on pathogen-only inputs. Target discovery is optional and must follow a defensible human-disease mechanism and therapeutic hypothesis; not every SCD project requires docking or small-molecule workflows.

## 4. Shared capabilities to reuse

Reuse research programmes, milestones, governance, evidence sources/relationships/provenance, scientific job ledger where a supported computation exists, assay-results engine for externally generated and properly controlled data, and dossier/reporting infrastructure after adapting its data model.

Do not reuse pathogen-specific fields merely because they exist. Do not create fake sequences, pathogen records or synthetic patient records to satisfy an existing form.

## 5. Migration and implementation requirements

1. Additive migration only; no destructive rewrite of existing investigations.
2. New human-disease tables with organisation-scoped foreign keys, RLS, role-aware writes, audit events and indexes.
3. Explicit relationships to programmes and evidence records.
4. Valid genotype vocabulary while retaining other and unspecified.
5. Clinical phenotype definitions and measurement metadata; no single unqualified severity score.
6. No patient-identifiable data in development database without an approved compliant environment and governance pathway.
7. Navigation must distinguish human disease, infectious disease and other research contexts before context-specific fields appear.
8. Preserve legacy pathogen records; never migrate them into the human-disease model by guess.
9. Test organisation isolation, role permissions, genotype validation, unknown/null handling, programme linkage and absence of accidental pathogen workflow invocation.
10. Implement UI only after schema and server-action contracts are reviewed against current main.

## 6. Acceptance criteria

- SCD registers without a pathogen or pathogen type.
- HbSS, HbSC and HbS/β-thalassaemia contexts are distinguishable.
- Population, age, treatment exposure and outcomes are explicit and not silently pooled.
- Mechanistic evidence links to organ-specific phenotypes and hypotheses.
- Literature evidence, predictions and experimental observations remain distinct.
- Records retain source/provenance and organisation-level access controls.
- Existing pathogen workflows pass regression tests.
- Initial literature programme requires no patient-identifiable data.

## 7. Implementation boundary

The current Disease Intelligence UI and disease-investigation migration are pathogen-oriented. The SCD charter and evidence map are research documents, not a production SCD data model. This specification records the required architecture; it does not claim that the UI, schema, RLS policies or tests have been implemented.
