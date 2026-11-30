# Scientific governance and evidence policy

## Evidence levels
Keep the following states distinct: computational hypothesis, literature-supported hypothesis, experimentally observed result, independently replicated result, validated lead, and preclinical development candidate. A compound does not move between states automatically because of a docking score or a model prediction.

## Computational workflows
Each job records the target structure and preparation, ligand structure and standardisation version, software/container version, parameters, random seed where relevant, run timestamp, input checksums, output location and operator. Failures and exclusions remain visible in the audit trail.

## Compound identity
Store source identifiers and submitted structures separately from standardised structures. Record the toolkit/version and transformation rules used for canonicalisation, salt handling, tautomer handling, stereochemistry and protonation. Never silently overwrite the submitted structure.

## Experimental data
Record protocol version, biological system, controls, replicates, units, assay conditions, raw data location, analysis method and limitations. Preserve raw data as immutable source material; corrections should create a new version with an audit event.

## IP and confidentiality
Separate confidential programme data from public reference datasets and customer workspaces. Track data licences, attribution requirements, consent/permissions where applicable, material transfer terms and ownership before ingestion or external sharing. No patentability or freedom-to-operate conclusion is automated by this platform.

## Responsible use
Do not store direct patient identifiers in the initial release. Any later human-subject or clinical dataset integration requires an approved governance pathway, ethics review where applicable, access controls and data protection assessment.
