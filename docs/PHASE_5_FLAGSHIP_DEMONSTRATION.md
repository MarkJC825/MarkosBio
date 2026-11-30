# Phase 5: Flagship outbreak demonstration

## Purpose

Provide an end-to-end demonstration of the MARKOS BIO research environment using a COVID-19-like hypothetical respiratory outbreak. The scenario is fictional and is not a live outbreak, surveillance feed, clinical dataset or pathogen reference.

The current demonstration scenario is named **NOVA-26**. All case counts, admissions, organism identifiers and sequence inputs are synthetic. The synthetic sequence inputs are intentionally artificial and must not be interpreted as real pathogen or antigen sequences.

## Functional engine integrations

The demonstration invokes existing deployed capabilities rather than substituting hard-coded scientific outputs:

1. **Nucleotide validator** — `POST /api/biology/nucleotide/validate`; performs IUPAC alphabet, single-record FASTA and composition checks.
2. **Protein sequence validator** — `POST /api/biology/sequence/validate`; performs amino-acid alphabet, FASTA formatting and composition checks.
3. **IEDB MHC prediction adapter** — the existing server actions submit the saved synthetic protein record to IEDB Next-Generation Tools (NetMHCpan EL or NetMHCIIpan EL), retrieve the asynchronous result and allow the researcher to save the reviewed payload with pipeline, result, tool-version, parameter and input-fingerprint provenance.
4. **RDKit molecular standardisation** — `POST /api/chemistry/standardise`; invokes the configured authenticated cheminformatics service and returns the actual service output and calculated descriptors. The default ethanol input is a reference-engine check only, not an outbreak countermeasure.

## Persistence and interactions

- Saving the simulated investigation creates an explicitly labelled disease-intelligence record in the organisation-scoped MARKOS BIO database.
- Saving the validated synthetic protein creates a biological record with a SHA-256 fingerprint and a link to the saved investigation when available.
- IEDB output is persisted only after it is retrieved and the researcher chooses to save it.
- RDKit output can be saved using the existing molecular analysis action.
- The simulated epidemic curve and scenario JSON export are illustrative static example data, not surveillance estimates or model predictions.

## Research track boundaries

- Vaccine research is a structured antigen/construct hypothesis register; no vaccine-design or immunogenicity engine is claimed.
- Diagnostic research is a structured biomarker/assay evidence register; no diagnostic prediction or clinical-performance engine is claimed.
- Experimental workflows organise protocols and observations; this demonstration does not generate laboratory observations or claim experimental validation.
- Therapeutic screening records do not imply docking or virtual-screening execution. The RDKit step is molecular structure standardisation and descriptor calculation only.

## Interpretation and safety

Computational validation confirms input-format properties only. IEDB predictions are external computational hypotheses. RDKit descriptors are calculated molecular properties. None of these outputs establishes pathogen identity, target validity, immunogenicity, clinical performance, safety, efficacy, protection, regulatory approval or manufacturing readiness.

IEDB input disclosure is subject to IEDB service terms and privacy notice. Use only synthetic or institutionally authorised sequences.

## Completion criteria

- [x] Clearly labelled fictional outbreak scenario and synthetic data.
- [x] Interactive scenario window and downloadable scenario JSON.
- [x] Calls to deployed nucleotide and protein validation endpoints.
- [x] Save validated synthetic protein into organisation-scoped biological records.
- [x] Live IEDB submission, retrieval and researcher-controlled persistence.
- [x] Calls to configured RDKit cheminformatics service and researcher-controlled persistence.
- [x] Links to vaccine, immunoinformatics, diagnostic, experimental, governance and reporting workspaces.
- [ ] Verify production deployment configuration and execute each engine from the deployed web URL.
- [ ] Complete end-to-end review with a research partner.

The application code can demonstrate the configured integration paths, but production engine availability still depends on the deployment environment and external service credentials.
