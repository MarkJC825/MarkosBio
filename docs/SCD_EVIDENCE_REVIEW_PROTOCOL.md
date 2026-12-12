# Sickle Cell Disease Research Programme — Evidence Review Protocol

**Version:** 1.0 | **Protocol date:** 13 December 2026 | **Status:** Prespecified, not registered  
**Review type:** Structured evidence map with a planned systematic search and narrative synthesis.

## 1. Objective and questions

Identify and critically appraise biological mechanisms, clinical modifiers, interventions and translational evidence that explain heterogeneous outcomes and residual risk in sickle cell disease (SCD), with deliberate attention to African populations and health-system contexts. The review identifies falsifiable research questions; it does not nominate a therapeutic candidate from mechanistic plausibility alone.

**Primary question:** Among people living with SCD, which biological, genetic, treatment-related and contextual factors explain variation in organ-specific complications and residual clinical risk, and which relationships are sufficiently supported and measurable to justify the next computational or experimental test?

Secondary questions: (1) How do findings differ across HbSS, HbSC, HbS/β0-thalassaemia and HbS/β+-thalassaemia? (2) What is known about HbF, haemolysis, red-cell rheology, endothelial activation, inflammation, thrombosis and organ injury as interacting processes? (3) What do African cohorts and trials establish, and where are sample size, follow-up, phenotype definitions or representativeness insufficient? (4) What are the benefits, failures and translational lessons of current and withdrawn interventions? (5) Which datasets could support reproducible secondary analysis?

## 2. Eligibility

**Population:** People of any age with confirmed SCD. Extract genotype explicitly. Sickle cell trait-only studies are excluded unless SCD results are separately extractable.

**Evidence:** Randomised/non-randomised trials; prospective/retrospective cohorts and registries; case-control and cross-sectional studies; human mechanistic and ex-vivo studies; systematic reviews and guidelines for context and citation chasing; relevant preclinical studies only when they directly test an SCD mechanism. Keep human clinical, human mechanistic, ex-vivo, animal and computational evidence separate.

**Outcomes:** VOC/pain, acute chest syndrome, stroke/silent cerebral infarction, kidney disease, retinopathy, pulmonary hypertension, cardiac complications, leg ulcers, infection, hospitalisation, mortality, function and quality of life. Intermediate measures include HbF, haemoglobin, reticulocytes, bilirubin, LDH, cell-free haemoglobin, red-cell deformability/viscosity/adhesion, endothelial, inflammatory and coagulation markers, renal biomarkers and imaging measures.

**Exclude:** Sickle trait-only data; editorials/opinion; studies without extractable SCD data; duplicate reports (link companion publications); unverified commercial claims; and studies presenting animal or in-vitro findings as direct clinical evidence. No language restriction at search stage. Record inaccessible full texts transparently.

## 3. Information sources and search log

Initial search date: **13 December 2026**. Update before submission or public claims. Search PubMed/MEDLINE, Embase (if accessible), Cochrane CENTRAL/Reviews, African Index Medicus / WHO Global Index Medicus, Scopus or Web of Science (if accessible), ClinicalTrials.gov, WHO ICTRP, PACTR, CTIS where relevant, and WHO/ASH/national guideline repositories. Perform backward and forward citation searching.

Record each source as searched or not searched, exact executed query, filters, date, result count and export file. Do not describe the search as exhaustive when a database was inaccessible or not queried.

## 4. Reproducible search strings

**PubMed core query:**

    ("Anemia, Sickle Cell"[Mesh] OR "sickle cell disease"[tiab] OR
    "sickle cell anemia"[tiab] OR "sickle-cell disease"[tiab] OR
    drepanocytosis[tiab] OR HbSS[tiab] OR HbSC[tiab] OR
    "HbS beta thalassemia"[tiab] OR "HbS/β-thalassaemia"[tiab])

**Mechanism and phenotype query:**

    (("Anemia, Sickle Cell"[Mesh] OR "sickle cell disease"[tiab] OR
    "sickle cell anemia"[tiab] OR HbSS[tiab] OR HbSC[tiab]) AND
    (polymerization OR hemolysis OR haemolysis OR rheology OR deformability OR
    adhesion OR endothelial OR inflammation OR thromboinflammation OR
    vaso-occlusion OR pain OR nephropathy OR kidney OR renal OR stroke OR
    cerebrovascular OR retinopathy OR pulmonary OR cardiac OR infection OR
    biomarker OR phenotype OR modifier OR genotype OR HbF OR fetal hemoglobin))

**Africa-focused query:**

    (("Anemia, Sickle Cell"[Mesh] OR "sickle cell disease"[tiab] OR
    "sickle cell anemia"[tiab] OR HbSS[tiab] OR HbSC[tiab]) AND
    (Africa OR African OR Uganda OR Kenya OR Tanzania OR Ghana OR Nigeria OR
    Angola OR Congo OR Cameroon OR Malawi OR Zambia OR Zimbabwe OR Senegal OR
    Mali OR Benin OR Togo OR "Burkina Faso" OR Mozambique OR Ethiopia OR Sudan))

**Intervention and safety query:**

    (("Anemia, Sickle Cell"[Mesh] OR "sickle cell disease"[tiab]) AND
    (hydroxyurea OR hydroxycarbamide OR transfusion OR voxelotor OR crizanlizumab OR
    L-glutamine OR gene therapy OR gene editing OR exagamglogene OR lovotibeglogene OR
    stem cell transplantation OR clinical trial OR withdrawal OR safety))

Adapt syntax for each database and preserve the exact query actually executed. Search trial registries by condition and intervention separately; record registry status as of the search date.

## 5. Screening

Export citations and deduplicate by DOI, PMID, registry ID and title/author/year. Screen titles/abstracts, retrieve full texts, and record one primary exclusion reason. For a formal systematic review, use two independent reviewers and resolve disagreements. A single-reviewer evidence map must be labelled as such and independently checked before publication. Maintain actual PRISMA-style counts only; never estimate or back-fill them. Link multiple publications from the same cohort/trial to avoid double-counting participants.

## 6. Data extraction fields

One row per report, with linked cohort/trial identifiers:
- Identity: study ID, DOI, PMID, registry ID, title, year, journal, URL.
- Design: design, country, sites, recruitment dates, funding, conflicts.
- Population: enrolled/analysed N, age, sex as reported, genotype, diagnostic method, inclusion criteria.
- Context: care setting, malaria/infection context where relevant, access and socioeconomic variables.
- Exposure: intervention/exposure, dose, duration, comparator, adherence, transfusion and co-treatment.
- Biology: HbF, haemoglobin, reticulocytes, LDH, bilirubin, haemolysis, rheology, endothelial, inflammatory and coagulation measures.
- Outcomes: organ system, endpoint definition, method, event count/rate, effect estimate, confidence interval, follow-up.
- Analysis: covariates, missing data, multiplicity, subgroup plan, model validation.
- Appraisal: design-appropriate risk-of-bias judgements, precision, consistency, directness, limitations.
- Interpretation: supports/contradicts/uncertain, genotype applicability, African applicability, authors' conclusion.
- Provenance: extractor, date, page/table/figure, notes and version.

Do not infer missing values. Use NR (not reported), NA (not applicable) and unclear distinctly.

## 7. Risk of bias and certainty

Use RoB 2 for randomised trials; ROBINS-I for non-randomised interventions; an appropriate JBI checklist or Newcastle–Ottawa Scale for observational studies; AMSTAR 2 for systematic reviews. Record domain-level judgements and rationale; do not create a single quality score. Assess certainty by outcome using GRADE principles where appropriate. Mechanistic evidence is appraised separately and is not clinical efficacy evidence.

## 8. Synthesis

Build genotype-stratified evidence matrices first. Group outcomes by organ system and predefine endpoints. Meta-analyse only when genotype, population, endpoint, follow-up and effect measures are sufficiently comparable; otherwise use structured narrative synthesis. Do not combine hazard ratios, risk ratios, incidence-rate ratios and odds ratios without a justified method. Report absolute rates as well as relative estimates when available. Treat African evidence as a distinct stratum without treating African populations as homogeneous. Preserve null, contradictory and harmful findings.

## 9. Dataset feasibility and access

The Sickle Cell Disease Natural History Data Resource (SCD NHDR) describes longitudinal clinical complications, medications, transfusions, laboratory measures, healthcare utilisation and patient-reported domains. Individual-level access is controlled and requires an application/approval process and data-use obligations. Public catalogue visibility is not permission to analyse data.

SickleInAfrica / SPARCo is relevant to African representation and harmonised data elements. Public descriptions do not establish that individual-level data are openly downloadable. Any request requires engagement with the responsible consortium and governance approval.

Before analysis, document dataset owner, access route, eligibility, approvals, data dictionary, genotype distribution, missingness, endpoint definitions, repeated-measure structure, permitted use, compute requirements and reproducibility conditions. No patient-level data are stored in this repository.

## 10. Ethics and integrity

This review uses published and publicly described material. Future patient-level or specimen-based work requires institutional ethics review, consent/waiver as applicable, data-use agreements, local governance, privacy protections and biosafety. Do not upload identifiable patient data to the development environment.

Computational predictions are not observations. Association is not causation. A biomarker is not a validated surrogate endpoint by default. A model is not clinically useful without external validation, calibration, subgroup performance and a credible impact pathway.

## 11. Decision gate and reporting

The final report must contain actual search/PRISMA counts, included-study and cohort-linkage tables, genotype/geography-aware evidence matrices, risk-of-bias and certainty judgements, contradictory evidence, a dataset access audit, and three to five prioritised falsifiable questions with measurable predictions and feasible tests. State clearly what was not done.

Advance a hypothesis only when population, exposure/mechanism, comparator, measurable endpoint, confounder plan, feasible dataset/assay, safety considerations and independent review pathway are defined.

## 12. Status limitation

This is a prespecified protocol, **not** a PROSPERO registration, completed systematic review, ethics approval, data-use approval or experimental validation. The preliminary evidence map is a separate document and must not be represented as the completed review.
