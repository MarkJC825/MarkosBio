# SCD Research Programme — Dataset Feasibility and Refined Priorities

**Evidence cut-off:** 13 December 2026  
**Status:** Public-source feasibility audit; no dataset accessed or analysed.

## 1. Decision summary

A patient-level computational model cannot yet be run responsibly. Relevant datasets exist, but individual-level access is controlled. The Uganda SPARCo registry and multicountry SickleInAfrica network provide a potential route to locally relevant research through collaboration and governance.

The most actionable next scientific direction is a **renal phenotype progression study** within the broader SCD residual-risk programme. This is a prioritisation decision, not a discovery claim. African studies report renal tubular and glomerular abnormalities, but the studies identified here are mainly cross-sectional or hospital-based. Longitudinal validation is the key gap.

## 2. Dataset and cohort audit

| Resource | Publicly described content | Access and limitation | Decision |
|---|---|---|---|
| Uganda SPARCo registry | 5,655 participants at Mulago, Jinja, Mbale and Lira, enrolled June 2022–October 2023; harmonised demographic, clinical and laboratory registry | Public registry description is not open participant-level data. Engage Uganda site investigators; confirm follow-up, renal variables, genotype distribution, missingness and permissions. | Highest-priority African collaboration route. |
| SickleInAfrica / SPARCo | Multicountry registry and common data elements across African sites | Managed access through consortium governance/data access committee; do not assume direct download or independent commercial reuse. | Potential collaborative external validation resource. |
| SCD NHDR / BioLINCC | Longitudinal clinical data, comorbidities, medications, transfusions, laboratory measures, healthcare use and patient-reported pain, sleep, fatigue and quality-of-life domains. BioLINCC describes 1,220 previous SCDIC participants plus 450 new participants; eligibility at least 14 years. | Request/approval process required. Cohort is not African and eligibility/English-speaking criteria limit direct transportability. | Potential external comparison, not a substitute for African validation. |
| REACH trial | Prospective paediatric sickle cell anaemia cohort across four sub-Saharan African sites; extended follow-up reports 4,340 patient-years. | Individual participant data requests undergo formal review, de-identification and data-use agreement; confirm current eligibility and renal measures with coordinating centre. | Valuable if repeated renal measures and exposure variables exist. |
| Published African renal studies | Cross-sectional adult renal biomarker work in DRC and Ghana; prospective hospital-based paediatric AKI study in Uganda. | Aggregate data only unless authors share data; endpoints/settings differ. | Evidence map and assay feasibility only; do not train a model on summary statistics. |

## 3. African evidence supporting renal research

**DRC: proximal tubular injury.** A 2026 multicentre cross-sectional study of 246 adults with stable SCD in Kinshasa reported proximal tubulopathy in 48% using urinary alpha-1 microglobulin/creatinine. Recent VOC, leg ulcers and albuminuria were independently associated with elevated A1M/Cr. Hydroxyurea use was associated with lower odds. In the albuminuria-adjusted model, haemolysis markers and measured GFR were not independently associated. This supports investigating tubular and glomerular injury together; it does not establish causation, treatment protection or prospective prediction.

**Ghana: sNGAL and albuminuria.** A multicentre case-control study reported 104 SCD participants and 80 controls. Serum NGAL was associated with microalbuminuria; reported AUC was 0.854 at a study-selected threshold. This is exploratory cross-sectional evidence, not external validation, a validated clinical cut-off or proof of incremental value over repeated UACR/eGFR.

**Uganda: acute kidney injury in hospitalised children.** A prospective study at Jinja Regional Referral Hospital enrolled 117 hospitalised children with SCD during January–June 2024 and reported AKI in 30 (25.6%). This acute hospital setting must not be generalised to all children with SCD or interpreted as chronic nephropathy prevalence.

**Uganda registry platform.** A 2024 registry implementation paper describes 5,655 people enrolled across Mulago, Jinja, Mbale and Lira from June 2022 to October 2023 using harmonised SPARCo data elements. This is an important platform for feasibility discussions, but does not establish that renal longitudinal outcomes or individual-level data are currently available to this programme.

## 4. Refined falsifiable hypothesis

**H5 — Multidomain renal trajectory hypothesis:** In people living with SCD, a genotype- and age-aware model combining repeated urine albumin-to-creatinine ratio (UACR), kidney function measures (eGFR and/or measured GFR where available), a tubular injury marker (for example A1M or NGAL), and clinical exposures (VOC burden, hydroxyurea, transfusions, blood pressure and nephrotoxic medication exposure) will predict subsequent renal decline or persistent renal abnormality more accurately than a single baseline filtration marker or UACR alone.

This is a proposed hypothesis, not a result.

### Falsification and validation conditions
- Define the primary endpoint prospectively: persistent albuminuria on repeated measurements, sustained eGFR decline, or a prespecified KDIGO-based renal progression endpoint. Do not mix AKI and CKD endpoints.
- Compare a simple clinical baseline model against progressively richer biomarker models.
- Use repeated measures and account for age-related hyperfiltration; one eGFR value may misclassify early renal physiology.
- Stratify or test interactions by genotype and age; do not pool HbSS and HbSC without justification.
- Adjust for treatment indication, adherence, transfusion, blood pressure, infection, dehydration, NSAID exposure and other relevant confounders.
- Evaluate missingness, calibration, discrimination, decision-curve utility and subgroup performance.
- Use temporal or site-based external validation. A random train/test split from one registry is insufficient evidence of transportability.
- If repeated A1M/NGAL measures are unavailable, revise the hypothesis rather than imputing unmeasured biomarkers.

## 5. Questions for a potential Uganda collaboration

1. Is there longitudinal follow-up beyond baseline enrolment, and what is the schedule?
2. Which genotypes are recorded and how are they confirmed?
3. Are UACR, urinalysis, creatinine, eGFR, measured GFR, blood pressure and renal diagnoses captured?
4. Are tubular injury biomarkers (A1M, NGAL or others) measured, or would prospective specimen collection be needed?
5. Are hydroxyurea dose/adherence, transfusion, VOC, infection and NSAID exposures recorded with dates?
6. How many participants have repeated renal measures, by site, age and genotype?
7. What are the data access, authorship, ethics, local investigator leadership, benefit-sharing and publication requirements?

No patient-level data should be requested informally or transferred into this development repository. A collaboration proposal should be co-developed with local investigators and approved under consortium and institutional governance.

## 6. Computational readiness

**Not ready for patient-level model training.** No individual-level dataset has been accessed; no data dictionary or permitted-use agreement has been reviewed; renal endpoint harmonisation, missingness audit, genotype-stratified event counts and an independent validation cohort are not available.

The next valid computational deliverable is a dataset dictionary and analysis plan after approved access, not a simulated clinical model. Synthetic data may be used only for software unit tests and must never be presented as biological or clinical evidence.

## 7. Data governance

SickleInAfrica describes managed access through a data access committee and prioritisation of collaboration with site investigators. The Uganda registry should be approached through responsible investigators and institutional channels. Agree data access, authorship, local capacity building, benefit-sharing, intellectual property and publication plans before analysis.

## 8. Sources

1. BioLINCC SCD NHDR: https://biolincc.nhlbi.nih.gov/studies/nhdr/
2. SCD NHDR Data Sharing: https://curesicklecell-nhdr.rti.org/data-sharing
3. SickleInAfrica Data Management: https://sickleinafrica.org/data-management
4. SickleInAfrica managed access and ethical considerations: https://www.frontiersin.org/journals/genetics/articles/10.3389/fgene.2019.00943/full
5. Uganda SPARCo registry implementation (2024): https://link.springer.com/article/10.1186/s12911-024-02618-9
6. REACH extended follow-up and data sharing: https://www.sciencedirect.com/science/article/pii/S2352302624000784
7. Proximal tubulopathy in adult SCD (2026): https://pubmed.ncbi.nlm.nih.gov/42685378/
8. NGAL and fibrinogen-to-albumin ratio in Ghanaian SCD (2025): https://pubmed.ncbi.nlm.nih.gov/40883664/
9. AKI in hospitalised children with SCD in Eastern Uganda: https://pubmed.ncbi.nlm.nih.gov/42032523/

## 9. Limitations

This audit uses public descriptions and published aggregate results, not direct inspection of dataset files or data dictionaries. Counts and access procedures may change. Study-level results require full-text appraisal and cohort linkage during the planned review. No patient-level analysis, pooled estimate, model training or laboratory validation was performed.
