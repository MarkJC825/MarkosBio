# MARKOS BIO Discovery OS development checkpoint

Updated: 2026-11-30

## Fixed implementation sequence
Work only in this order. Complete and verify each stage before moving on:
1. Molecular informatics
2. Target intelligence
3. Computational screening
4. Experimental integration
5. Candidate decision intelligence
6. Supabase schema, persistence and authentication

Do not add unrelated modules or reorder stages. Build the scientific workflows first; defer full Supabase integration until stage 6.

## Current stage: 1 — Molecular informatics

Canonical service: `services/cheminformatics`.

- One RDKit FastAPI service now contains structure standardisation, descriptors, batch processing, configurable Morgan/Tanimoto comparison, named-registry similarity, ligand analysis and seeded ETKDGv3 conformer generation with MMFF94 optimisation when parameters are available.
- One service authentication contract: service reads `CHEMISTRY_SERVICE_TOKEN`; Next.js server-side proxy reads `CHEMINFORMATICS_SERVICE_URL` and `CHEMINFORMATICS_SERVICE_TOKEN`. The two token values must match.
- API routes under `src/app/api/chemistry` now target endpoints present in the canonical service.
- RDKit runtime dependencies are pinned in `services/cheminformatics/requirements.txt`.
- Regression tests are in `services/cheminformatics/tests/test_main.py`; CI workflow now runs them from that directory.
- Duplicate implementation under `services/chemistry` has been removed. Its README remains as a retirement notice. Do not recreate or deploy it.
- The service is stateless; application persistence remains browser-demo state until stage 6.
- A 3D conformer is not a docking-ready ligand or PDBQT. Similarity is not evidence of activity, safety or novelty. Current standardisation does not perform salt/tautomer/protonation/charge normalisation or stereochemical curation.

## Stage 1 completion gate (not yet passed)

Still required:
- Obtain a passing GitHub Actions result for the RDKit regression suite.
- Verify the Next.js production build / type check after the service consolidation.
- Inspect service/API contract compatibility end-to-end, including the workbench's expected response fields.
- Confirm actual service deployment configuration points to the canonical service. Do not claim it is live until health and authenticated endpoint checks pass.
- Document any remaining deployment limitation.

Only after all gates pass may stage 2 begin.

## Latest implementation commits
- `31514f7` — consolidated RDKit API implementation.
- `89b4e10` — pinned service dependencies.
- `2750622` — documented unified API.
- `9710068` — added regression tests.
- `51c6144` — switched CI to canonical service tests.
- `0323220` — corrected registry similarity valid-candidate count.
- `3366f44` — retired duplicate service implementation (latest deletion commit).

## Continuation instruction
Resume stage 1 only. Check CI and deployment status first, fix failures, verify the API contract and service deployment, then update this checkpoint with evidence. Do not start target intelligence until the stage 1 completion gate is satisfied.
