# Scientific engine integration plan

## Purpose

This plan extends MARKOS BIO from a connected research-record environment into a reproducible scientific workflow platform. Each engine must be integrated as an independently versioned service, with shared programme context, input/output provenance, review states, access control and durable job tracking.

## Protein structure prediction

**Feasible to integrate:** yes, through an external or self-hosted structure-prediction engine.

Candidate integration options include:
- AlphaFold Protein Structure Database for retrieving existing predicted structures where a matching accession is available.
- ColabFold / AlphaFold2-compatible execution for sequence-to-structure prediction where compute, model weights, licensing and deployment terms permit.
- ESMFold-style inference where model availability and hardware requirements are suitable.

MARKOS BIO responsibilities:
1. Start from an approved, versioned protein sequence record.
2. Check whether a database structure already exists before launching a new prediction.
3. Submit a durable job to an isolated compute worker.
4. Persist engine, model/database version, input sequence SHA-256, parameters, job status, output structure file and confidence metadata.
5. Provide a structure viewer/inspector and researcher assessment.

**Boundary:** Structure prediction is not experimental structure determination. Confidence metrics are not proof that a structure is correct or biologically active. GPU availability, model weights, terms of use and compute cost must be resolved before selecting the production engine.

## Molecular docking

**Partially implemented already:** the repository contains an AutoDock Vina service, a Next.js proxy endpoint and a docking workbench. The Python service can execute Vina when separately deployed and configured with the required service URL and token.

Still required for a complete workflow:
- Protein/receptor preparation, including chain selection, missing-residue decisions, hydrogens, protonation, cofactors and water handling.
- Ligand preparation from a selected molecular representation, including reproducible RDKit conformer generation and Meeko PDBQT conversion; stereochemistry, tautomer/protonation decisions and parent-compound selection remain explicit researcher review decisions.
- Structure/ligand selection and binding-site definition with visual inspection.
- Durable asynchronous job queue, status polling, retries, tenant quotas and isolated workers.
- Persisted poses, scores, exact input fingerprints, software versions and researcher review.
- Clear warnings that docking scores are approximate and require experimental corroboration.

**Boundary:** Ligand PDBQT generation is now available through the RDKit/Meeko service and the durable worker. Receptor PDBQT preparation, chain/residue selection, protonation, missing atoms, cofactors/waters and binding-site box selection still require a documented, reviewed preparation step. Vina itself runs asynchronously through the durable scientific job ledger; its internal service call is bounded. This remains a partially automated docking workflow, not an end-to-end receptor-preparation pipeline.

## Molecular dynamics

**Feasible to integrate:** yes, through a separately hosted GROMACS or OpenMM execution service.

Proposed workflow:
1. Researcher selects a prepared protein, ligand and (where appropriate) docked complex.
2. A preparation stage records force-field choice, protonation, solvent model, ions, box geometry and parameterisation decisions.
3. A durable worker executes minimisation, equilibration and a defined production simulation.
4. Output trajectory, topology, logs and checkpoints are stored in private object storage.
5. Analysis jobs compute documented observables such as RMSD, RMSF, radius of gyration, hydrogen-bond occupancy and interaction persistence.
6. The researcher reviews quality checks, simulation duration, convergence limitations and interpretation.

**Boundary:** the current adapter uses one CPU thread and caps production at 200,000 steps (at most 400 ps at the default 2 fs timestep). MD requires validated system preparation and careful scientific interpretation. A stable trajectory or low RMSD does not prove binding affinity, efficacy or biological function. It must not be represented as a simple extension of docking.

## Experimental validation

**Partially supported by the existing platform:** MARKOS BIO already has research records for protocols, experiments, assay results, quality control, dose-response analysis, candidate assessments, governance and evidence dossiers.

What can be completed in software:
- Protocol and study-plan authoring/versioning.
- Sample and batch registries with coded identifiers.
- Controls, replicates, endpoints, raw-data attachments and metadata.
- Assay result ingestion, QC flags, dose-response analysis and statistical summaries.
- Deviations, negative results, reviewer sign-off and links to the computational candidate that motivated the experiment.
- Audit trail and exportable evidence dossiers.

What software cannot replace:
- Wet-lab execution, equipment, qualified personnel, validated methods, biosafety approvals, ethics review, clinical studies or regulatory assessment.
- Direct instrument integrations require instrument-specific APIs/export formats and partner access.
- Clinical or patient-level workflows require additional governance and security validation before onboarding identifiable data.

## Shared integration contract

Every scientific engine should use a common job envelope:
- organisation, programme, investigation and linked biological/candidate records;
- immutable input references and SHA-256 fingerprints;
- engine name, version, model/database version and parameters;
- submitted, queued, running, succeeded, failed, cancelled and review-required states;
- structured result metadata plus private file/object references;
- warnings, limitations, runtime and resource usage;
- researcher review decision, reviewer, timestamp and rationale.

Large and long-running computations must execute in durable background workers, not in a short-lived web request. All results remain attributable to the exact inputs and software versions used.

## Delivery order

1. Complete scalable IEDB result presentation, transparent ranking and human review.
2. Resolve IEDB persistence/status consistency and verify refresh/re-entry behaviour.
3. Complete structure retrieval/prediction adapter and structure visualisation.
4. Finish receptor and ligand preparation around the existing Vina engine; move docking to durable jobs.
5. Add GROMACS or OpenMM molecular-dynamics execution and analysis.
6. Strengthen experimental validation records, sample/file handling, QC and reviewer sign-off.
7. Validate each workflow end-to-end with research collaborators and representative datasets.

No capability should be labelled production-ready until the engine is deployed, access-controlled, tested with known reference cases, and its output provenance and failure modes are verified.
