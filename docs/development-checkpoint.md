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
- **RDKit regression suite: PASS.** GitHub Actions ran all 12 tests successfully on 2026-11-30, including seeded 3D conformer generation.
- Next.js production build: rerun in progress after two pre-existing type blockers were corrected (assay QC CSV referenced metrics on the wrong object; stage-gate version status omitted the valid `held` state). The first build retry exposed the second blocker; do not assume the full build passes until the latest workflow is green.
- Application contract review: the workbench's expected standardisation response fields remain present; all four chemistry proxy paths target endpoints in the canonical service.
- Deployment is not configured yet: the linked Vercel project currently reports no environment variables, so `CHEMINFORMATICS_SERVICE_URL` and `CHEMINFORMATICS_SERVICE_TOKEN` are absent. No external container host/service URL has been identified. The last Vercel deployment failed and commit status reports the Vercel build-rate-limit link. Do not claim the RDKit service is live.
- Remaining: green frontend build, deploy the canonical RDKit container to a suitable compute host, configure matching service/proxy token values and URL, then verify `/health` plus authenticated analysis through the Next.js proxy.

Only after all gates pass may stage 2 begin.

## Latest implementation commits
- `31514f7` — consolidated RDKit API implementation.
- `89b4e10` — pinned service dependencies.
- `2750622` — documented unified API.
- `9710068` — added regression tests.
- `51c6144` — switched CI to canonical service tests.
- `0323220` — corrected registry similarity valid-candidate count.
- `3366f44` — retired duplicate service implementation (latest deletion commit).
- `860eb63` — corrected the assay QC CSV to read calculated metrics from its QC result object.
- `abfc0d9` — aligned record-version status typing with the stage-gate `held` decision.

The current GitHub Actions run for `abfc0d9` has passed the RDKit test job (12/12); the Next.js production-build job was still running when this checkpoint was written.

## Continuation instruction
Resume stage 1 only. Check the current GitHub Actions run and deployment status first. Fix any remaining build failures, deploy the canonical RDKit service to a suitable container host, configure the missing server-side URL/token values, and verify the end-to-end workbench path. Update this checkpoint with evidence. Do not start target intelligence until the stage 1 completion gate is satisfied.
