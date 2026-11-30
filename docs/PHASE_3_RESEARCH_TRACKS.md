# Phase 3: Countermeasure research tracks

Phase 3 adds three separate research workspaces. They share organisation-scoped disease investigations, biological records, research programmes, evidence provenance, immutable record versions and audit history. Their scientific data models remain separate.

## Vaccine research

**Purpose:** organise antigen and vaccine-candidate hypotheses.

**Inputs:** antigen name and class, organism, sequence accession, linked protein/sequence record, disease investigation, research programme, construct rationale, source references and limitations.

**Outputs:** an antigen/candidate research record with candidate status, evidence classification, construct platform, expression system, proposed delivery route, adjuvant rationale and optional SHA-256 antigen-sequence fingerprint.

**Not implemented as automated science:** no proprietary antigenicity predictor, epitope predictor, construct generator, expression predictor, immunogenicity model, vaccine formulation engine or preclinical validation engine is claimed.

## Immunoinformatics

**Purpose:** organise immune-epitope and MHC evidence with explicit tool provenance.

### Connected external execution

The MHC prediction panel submits saved protein sequences to the IEDB Next-Generation Tools API:

- MHC class I: NetMHCpan EL
- MHC class II: NetMHCIIpan EL
- User-supplied HLA allele list and peptide-length range
- Asynchronous result retrieval by IEDB result identifier
- Explicit user review before saving the returned JSON and provenance into the immunoinformatics register

IEDB API workflow documentation: https://nextgen-tools.iedb.org/docs/api/endpoints/

**External data warning:** IEDB states that submitted input datasets, parameters and results are stored indefinitely. Anyone holding a pipeline ID can access its input data and results. Do not submit confidential, restricted, patient-derived or otherwise sensitive sequences unless the responsible institution authorises that external disclosure. IEDB privacy notice: https://nextgen-tools.iedb.org/docs/privacy/

### Captured but not directly executed by MARKOS BIO

The register can store results from B-cell epitope tools, other T-cell analyses, conservation and population-coverage tools. The user records the external tool/database name, version, sequence/peptide, HLA allele, numerical outputs, structured result, sources and limitations. No direct adapter for BepiPred, NetMHCpan standalone, NetMHCIIpan standalone, or a population-coverage engine is claimed beyond the IEDB MHC class I/II pipeline above.

**Persisted provenance:** the record stores IEDB pipeline and result identifiers, tool name/version, parameters (alleles and peptide-length range), input sequence SHA-256 and retrieval timestamp. The external result is saved only after the researcher reviews it.\n\n**Interpretation:** computational binding predictions are hypotheses. They do not establish antigen processing, immunogenicity, protective immunity, clinical efficacy or vaccine suitability.

## Diagnostic research

**Purpose:** organise biomarker and assay development evidence.

**Inputs:** biomarker name and class, organism, specimen, assay format, linked disease investigation, linked biological target, programme, analytical sensitivity/specificity, analytical study design and sample count, comparator/reference method, confidence interval, limit of detection, separate clinical sensitivity/specificity/sample count and validation reference, source references and limitations.

**Outputs:** a diagnostic research record with a separate clinical-validation status.

**Not implemented as automated science:** no diagnostic biomarker discovery model, primer/probe design engine, assay simulator, diagnostic classifier, clinical performance estimator or clinical validation workflow is claimed.

**Interpretation:** analytical sensitivity and specificity must be tied to the analytical method and study design. These values are not interchangeable with clinical diagnostic sensitivity and specificity. A record marked analytically validated is not thereby clinically validated.

## Shared persistence and controls

The three tables are:

- `public.vaccine_research_records`
- `public.immunoinformatics_analyses`
- `public.diagnostic_research_records`

Each table has organisation-scoped foreign keys to relevant shared records, RLS policies for workspace membership and research roles, and audit/version triggers. The evidence relationship registry accepts vaccine candidate, immunoinformatics analysis and diagnostic research relationship types.

## Validation status

The application supports create, list, search and delete workflows for each track. It validates required fields, percentage ranges, non-negative integer sample counts, SHA-256 fingerprints, external result states and JSON result objects before insertion. Database constraints enforce allowed scientific status values and tenant-safe relationships.

This implementation is a research-record and external-tool integration layer. It is not a replacement for physical laboratories, validated clinical workflows, regulatory review, public-health surveillance, or institutional data governance.
