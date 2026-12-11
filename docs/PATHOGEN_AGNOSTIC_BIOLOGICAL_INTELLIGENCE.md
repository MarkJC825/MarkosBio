# Pathogen-Agnostic Biological Intelligence Architecture

## Status and intent

This document defines the architecture for extending MARKOS BIO from its current organism-aware research records into a pathogen-agnostic, evidence-driven biological intelligence system.

The objective is not to make the platform claim that it knows every organism or biological fact. The objective is to let a researcher introduce an organism that has not previously been used in the workspace, resolve its identity, retrieve relevant public records, validate those records against explicit criteria, and proceed with only the evidence that is actually available. Missing, conflicting, predicted and experimentally supported information must remain distinguishable.

This is an additive architecture. Existing disease investigations, targets, biological records, genes, proteins, literature sources, evidence relationships, workflow runs and scientific job ledgers remain authoritative in their respective domains. New organism identity and source-record infrastructure should connect these records rather than create competing copies.

## 1. Audit of the current foundation

The repository already contains useful components:

- `disease_investigations` records include a free-text pathogen and a pathogen class.
- `biological_records` persist nucleotide sequences, protein sequences and protein structures with organism text, source metadata, retrieval time, SHA-256 and a validation summary.
- `pathogen_variants` stores curated, source-backed variant observations.
- Target discovery queries UniProt and returns protein annotations, sequences and linked PDB structures.
- Biological sequence validators check allowed alphabets, formatting and content hashes.
- Target evidence assessment retrieves UniProt annotations and optional Europe PMC literature.
- Genes, proteins, biological target hypotheses and literature sources have normalized organisation-scoped registers.
- Evidence relationships, immutable record versions, audit events and workflow infrastructure provide shared research provenance.

These foundations do not yet provide a canonical organism registry or a complete source-neutral retrieval and validation layer. The current pathogen discovery route accepts a free-text organism name, queries UniProt directly and ranks results using annotation keywords, review status and linked PDB availability. Its score is a triage heuristic, not a validated druggability score. Sequence format validation and hashing establish record integrity, not sequence identity or organism association. A free-text organism field cannot reliably distinguish species, strain, isolate, lineage, serotype or taxonomic synonyms.

The platform should preserve these existing limitations in its user-facing language until the corresponding controls are implemented.

## 2. Core architecture

Use six cooperating layers:

1. **Organism identity and taxonomy registry** — canonical taxon identity, synonyms, rank, parent relationships, strain/isolate/lineage context and source-backed resolution.
2. **External source adapter layer** — typed, independently testable connectors for taxonomy, nucleotide/protein sequence, protein annotation, structure, chemical and literature sources.
3. **Canonical evidence and source-record model** — normalized internal references to retrieved records, retaining original identifiers, source versions, retrieval metadata, checksums and licensing/attribution information.
4. **Validation and reconciliation engine** — deterministic checks for identity, sequence/structure integrity, organism compatibility, identifier consistency and conflicting assertions.
5. **Organism-specific capability profiles** — workflow requirements and supported methods that vary by viruses, bacteria, archaea, fungi, protozoa, helminths and other organism groups.
6. **Research workflow integration** — connect qualified records to existing targets, genes, proteins, compounds, evidence relationships, disease investigations and version-pinned workflows.

The layers must remain independently testable. Retrieval must not silently certify identity; identity checks must not imply biological function; and a workflow must not convert an unassessed record into a validated finding merely because a step completed.

## 3. Organism identity model

### 3.1 Canonical identity

Use NCBI Taxonomy identifiers as the initial canonical taxon cross-reference, while retaining source-neutral identity fields so another taxonomy provider can be added later. A taxon record should include:

- canonical scientific name and taxon identifier;
- taxonomic rank and parent taxon identifier;
- normalized organism group (virus, bacterium, archaeon, fungus, protozoan, helminth, other or unresolved);
- synonyms and previous names, each linked to its source;
- taxonomy source, source record/version, retrieved timestamp and source URL;
- record status (resolved, ambiguous, merged, deleted, unavailable or manually curated);
- last checked timestamp and content hash.

Taxon identity is not enough for many research questions. Keep strain, isolate, lineage, clade, serotype, genotype, host and specimen context as separate fields or linked typed records. Never infer a strain from a species-level result.

### 3.2 Resolution behaviour

The organism resolver should:

1. accept a scientific name, synonym, taxon ID or explicitly labelled strain/isolate identifier;
2. query the taxonomy adapter;
3. return ranked candidate matches with rank, lineage and exact match reason;
4. auto-select only an unambiguous exact identifier or exact canonical-name match under documented rules;
5. require researcher selection when multiple plausible taxa remain;
6. preserve the submitted string and the resolved identity separately;
7. record unresolved or conflicting results without inventing a taxon.

A resolver response must include the source, retrieval time, query and matching rationale. “No match found” means no match was returned by the checked source at that time; it does not prove the organism does not exist.

## 4. External source adapters

Define a common adapter contract with source-specific implementations. Each adapter must expose its supported record types, query parameters, rate limits, timeout, retry policy, attribution requirements and known limitations.

Initial adapters:

| Domain | Initial source | Intended use | Important boundary |
|---|---|---|---|
| Taxonomy | NCBI Taxonomy | Taxon resolution, lineage and synonyms | Taxonomy identity does not establish strain identity or biological function |
| Nucleotide records | NCBI Datasets / GenBank / RefSeq | Genome, gene and nucleotide accessions | Preserve accession.version, assembly and completeness metadata |
| Protein records | UniProtKB | Protein sequence, annotation and cross-references | Reviewed status is a curation attribute, not proof of every annotation |
| Structures | RCSB PDB | Experimental macromolecular structures and metadata | Check entity, chain, construct, organism, method and resolution separately |
| Compounds | PubChem and ChEMBL | Chemical identifiers, structures and bioactivity records | Separate chemical identity from assay interpretation and clinical status |
| Literature | Europe PMC / PubMed | Publication metadata and literature discovery | Search hits are not automatically evidence for a specific claim |

Adapters must not scrape arbitrary pages as a substitute for documented APIs. They must use bounded requests, explicit timeouts, rate limiting, retry with backoff for transient failures, request identifiers, structured errors and cache controls. A failure in one optional source must not erase valid results from another source.

The initial release should not claim comprehensive coverage of all biological databases. Additional adapters should be added through the same contract rather than pathogen-specific route code.

## 5. Canonical source-record and evidence model

A retrieved source record is a reference to an external record, not automatically a new scientific assertion. Store at least:

- internal record ID and organisation scope;
- record type and source adapter identifier;
- source record ID and accession.version where applicable;
- resolved taxon ID plus strain/isolate/lineage context where supplied;
- original source name, source URL and attribution;
- retrieval timestamp, source release/version and query parameters;
- raw response checksum and normalized content checksum;
- normalized metadata and pointer to the retained raw response where permitted;
- validation status, validation report and validator version;
- source freshness/last-checked timestamp;
- supersession or withdrawal state.

Keep source records separate from scientific claims. A claim such as “protein X is essential in organism Y” must link to one or more specific evidence records and identify whether the support is literature-derived, experimental, computational or curator-assessed. The existing evidence relationship graph should remain the assertion/linkage layer; do not overload it with raw external payloads.

Do not persist full external datasets or abstracts by default. Respect source terms, data licensing, copyright and retention requirements. Store identifiers, metadata, hashes and permitted excerpts; use private object storage only where retention is allowed and justified.

## 6. Validation and reconciliation

Validation must be modular and report each check independently. Do not collapse all checks into a single opaque confidence score.

### 6.1 Taxonomy validation

- confirm that the taxon identifier resolves;
- compare canonical name and rank with the submitted identity;
- verify parent lineage and expected organism group;
- identify merged, deleted or deprecated taxon records;
- flag species-level records when the research question requires a strain or isolate;
- retain conflicts between taxonomy and source-record organism annotations.

### 6.2 Sequence validation

- parse FASTA and accession metadata without losing the original submission;
- validate alphabet, length, ambiguity, gaps and record count according to sequence type;
- calculate content checksum and preserve the original sequence;
- retrieve accession.version metadata where possible;
- compare source-reported organism/taxon with the selected organism;
- distinguish exact identity, exact subsequence, close homology and unresolved relationship;
- report completeness and assembly context where relevant;
- never infer identity from a valid alphabet or checksum.

### 6.3 Protein and target validation

- check accession, protein name, gene cross-reference and source organism;
- compare stored sequence with the current source sequence and report version differences;
- separate functional annotation from experimentally demonstrated function;
- classify essentiality, expression, conservation, localization and druggability as distinct evidence dimensions;
- assess host similarity only when a defined, reproducible sequence comparison has actually run;
- distinguish target hypothesis, literature-supported target, computationally assessed target and experimentally observed target.

### 6.4 Structure validation

- verify PDB entry and polymer entity;
- identify the exact chain and construct;
- compare the structure sequence with the registered protein/target sequence;
- record experimental method, resolution or other quality metadata where applicable;
- report missing residues, engineered mutations, tags, ligands and unresolved regions when source metadata provides them;
- never equate a linked PDB ID with a compatible or high-quality docking structure.

### 6.5 Chemical identity validation

- retain submitted name, submitted SMILES and source identifiers;
- compare PubChem CID, ChEMBL ID, InChIKey and canonicalized structure where available;
- use RDKit for parseability, normalization and identifier recomputation;
- explicitly handle salts, mixtures, tautomers, stereochemistry and undefined stereocentres;
- do not accept a name lookup as a verified structure unless identity checks pass;
- preserve disagreements between source representations for review.

### 6.6 Literature validation

- resolve DOI/PMID and source metadata;
- preserve exact search query and retrieval timestamp;
- link a publication to a specific entity and claim only after the relationship is assessed;
- distinguish title/abstract keyword relevance from full-text support;
- retain contradictory and negative findings.

Validation output must include: check identifier, status, method/version, inputs, source references, result, warnings, timestamp and a human-readable limitation.

## 7. Status vocabulary

Use explicit, non-interchangeable statuses:

- **Retrieved** — a source returned a record.
- **Identity checked** — the record's identity fields were compared with the selected entity.
- **Identity verified** — the defined identity checks passed for the stated level of specificity.
- **Evidence linked** — one or more source records are linked to a stated claim.
- **Literature supported** — a claim is supported by assessed literature; this is not experimental validation.
- **Computationally assessed** — a named computational method ran with recorded inputs and parameters.
- **Experimentally observed** — a defined experimental observation is recorded with method and provenance.
- **Independently replicated** — independent replication evidence is recorded and reviewed.
- **Conflicted / unresolved / unavailable / not assessed** — explicit non-positive states.

Do not derive one status automatically from another. For example, retrieved does not mean identity verified; literature supported does not mean experimentally validated; computationally assessed does not mean biologically active.

## 8. Organism-specific capability profiles

A pathogen-agnostic platform must not force every organism through one biological workflow. Define versioned capability profiles that declare:

- applicable data types and required metadata;
- supported retrieval adapters;
- analysis methods and their prerequisites;
- methods that are not applicable;
- known limitations and expected evidence types;
- acceptance checks for each workflow step.

Examples:

- **Viruses:** genome/segment context, reference strain, gene/protein annotation, polyprotein processing and host-dependence context. Segmented and non-segmented genomes require different metadata.
- **Bacteria and archaea:** strain and assembly identity, replicons/plasmids, gene/protein annotation, orthology and essentiality evidence. Species-level results must not silently substitute for strain-specific evidence.
- **Protozoa and helminths:** life stage, host context, strain/isolate and stage-specific expression or essentiality context where available.
- **Fungi:** species/strain, ploidy and genome assembly context where relevant, protein annotation and antifungal target evidence.
- **Other organisms:** remain resolvable and registrable even if no specialist analysis profile exists yet. Unsupported methods should be marked not applicable or not supported, not silently run.

Profiles select and constrain methods; they do not assert that a method is scientifically valid merely because it is available.

## 9. Retrieval orchestration and data lifecycle

- Run independent source adapters concurrently where rate limits and dependencies allow.
- Use a durable job for long-running multi-source retrieval and validation; do not hold a serverless request open for the full research process.
- Give each job an idempotency key derived from the organism identity, requested record types, source versions and query configuration.
- Cache source responses with explicit freshness policies and preserve the retrieval timestamp.
- Use bounded retries and circuit-breaker behaviour for failing sources.
- Return partial results with per-source success/failure status.
- Never discard successful records because an optional source failed.
- Support refresh as a new retrieval event, not silent mutation of the prior snapshot.
- Preserve old source versions and validation reports so a researcher can reproduce the basis of a previous analysis.
- Keep researcher-submitted records available when external sources are unavailable, but label their provenance and validation status accurately.

## 10. Integration with existing MARKOS BIO records

- Disease investigations link to canonical organism/taxon identity, while preserving the originally entered pathogen description.
- Biological records link to source-record identity and a taxon/strain context; existing sequence and structure content remains the authoritative stored research input.
- Genes and proteins gain stable external cross-references without replacing existing organisation-scoped records.
- Targets link to the relevant gene/protein, organism identity and evidence records.
- Compound records link to source-verified chemical identities; target-compound activity remains a separately sourced assay relationship.
- Literature sources and evidence relationships connect claims to exact source records and versions.
- Workflow instances pin the organism identity, source-record versions, validation reports and capability-profile version used at execution time.
- Existing evidence graph and immutable versioning remain the shared provenance mechanisms.

All new organisation-owned tables must follow current tenant architecture: organisation-scoped foreign keys, row-level security, least-privilege grants, audit/versioning where appropriate, and indexes for foreign-key access. Never trust client-supplied organisation IDs without deriving and checking the active authenticated membership server-side.

## 11. User experience requirements

The researcher should be able to enter an organism not previously used by the platform and see a transparent process:

1. Resolve organism identity and show candidate taxa/lineage.
2. Confirm species and, where required, strain/isolate.
3. Select the data domains to retrieve.
4. Show source-by-source progress and partial failures.
5. Present records grouped by type with source, accession, organism annotation, version and retrieval date.
6. Show validation checks individually, including failed and not-assessed checks.
7. Allow the researcher to accept a source record into the workspace, reject it, or flag a conflict for review.
8. Connect accepted records to existing disease investigations and research projects.
9. Show which downstream methods are supported for this organism and which are unavailable or not applicable.

Do not present a single green “verified” badge for a multi-dimensional scientific record. The UI must show what was checked and what was not.

## 12. Delivery plan and acceptance criteria

### Phase A — Identity and evidence foundations

- Add canonical taxon and organism-context model.
- Add taxonomy source adapter and organism resolver.
- Add source-record registry and retrieval event model.
- Add typed validation report model.
- Add organisation-scoped RLS, tenant-safe relationships, indexes and audit controls.
- Add unit tests for exact names, synonyms, taxon IDs, ambiguous names, merged/deleted taxa, timeouts and source failures.

**Acceptance:** a new, previously unused organism can be resolved or explicitly left unresolved without a hardcoded organism allowlist. The original submitted string and the resolved taxon identity remain separately traceable.

### Phase B — Source adapters and validation

- Implement taxonomy, NCBI sequence, UniProt and RCSB adapters against the common contract.
- Implement taxonomy, sequence, protein and structure validation reports.
- Add rate limiting, timeout, retry, caching and idempotent retrieval jobs.
- Preserve partial results and per-source failures.

**Acceptance:** source records retain accession/version, taxon context, timestamps and checksums. Invalid or mismatched records are not promoted as identity-verified.

### Phase C — Research integration

- Connect validated source records to genes, proteins, targets and disease investigations.
- Connect assessed claims to the existing evidence relationship graph.
- Pin record versions and validation reports in workflow runs.
- Add researcher conflict review and source refresh history.

**Acceptance:** a target dossier can trace each biological assertion to exact source records and validation reports, and can reproduce the source versions used at the time.

### Phase D — Organism-specific workflows

- Add versioned capability profiles for viral, bacterial/archaeal, protozoan/helminth and fungal research.
- Define per-method prerequisites and not-applicable states.
- Add source-backed reference datasets and representative tests for each organism group.

**Acceptance:** a new organism can enter the platform without a developer adding one-off organism code. The system chooses only workflows whose prerequisites are met and exposes unsupported methods explicitly.

### Phase E — Chemical and literature reconciliation

- Integrate PubChem/ChEMBL and literature adapters with the same provenance model.
- Add RDKit-backed chemical identity reconciliation.
- Connect compound-target assay evidence without conflating in vitro activity, computational predictions and clinical evidence.

**Acceptance:** chemical structures are not accepted solely because a name resolved; identity discrepancies remain visible and auditable.

## 13. Validation benchmark

Use a held-out benchmark set not used to tune the resolver or validators. Include at minimum:

- HIV-1 with explicit strain/reference context;
- Mycobacterium tuberculosis with strain and assembly distinctions;
- Plasmodium falciparum with life-stage context;
- one additional protozoan organism;
- one fungal organism;
- one organism name with ambiguous synonyms or a taxonomic merge;
- one previously unseen organism introduced only at test time.

Measure:

- taxon resolution precision and ambiguity handling;
- strain/lineage leakage;
- source accession and version correctness;
- sequence checksum and organism-context consistency;
- structure chain/construct compatibility;
- chemical identifier and structure agreement;
- partial-failure handling;
- provenance completeness and reproducibility;
- false-positive identity verification rate.

A benchmark passes only when its expected outcomes are independently curated. A high aggregate score must not hide a dangerous failure in organism identity or cross-species attribution.

## 14. Non-goals and scientific safeguards

This architecture does not promise exhaustive knowledge, real-time outbreak surveillance, clinical decision support, experimental confirmation, or automatic discovery of every viable target. External databases can be incomplete, delayed, inconsistent or incorrectly annotated. Automated validation can establish only the properties that its methods explicitly test.

The system must never:
- invent a missing accession, sequence, structure, compound identity or citation;
- infer absence of a biological entity from an empty search result;
- silently substitute a related species, strain or isolate;
- equate database retrieval with scientific validation;
- equate keyword relevance or structure availability with druggability;
- equate computational prediction with experimental observation;
- hide contradictory evidence or failed source checks.

The governing product principle is: **retrieve broadly, validate explicitly, preserve provenance, expose uncertainty, and let the researcher decide what evidence is fit for the next scientific step.**
