# MARKOS BIO Discovery OS development checkpoint

Updated: 2026-11-30

## Project boundary
MARKOS BIO uses its own Supabase project, `markos-bio-discovery-os` (project ref `bgcbdxctlglaxaoettmi`, region `eu-west-1`). It is completely separate from ExcipiHub. Do not reuse ExcipiHub databases, tables, credentials, storage, auth users, or organisation records.

## Implementation order
Supabase connection and persistence were brought forward at the user's explicit request. The remaining scientific build order remains:
1. Molecular informatics
2. Target intelligence
3. Computational screening
4. Experimental integration
5. Candidate decision intelligence

Do not add unrelated modules or feature scope. Complete and verify each stage before moving on.

## Supabase connection status
- Dedicated project created and confirmed `ACTIVE_HEALTHY`; project creation cost quote was $0/month.
- Applied migrations in order: `0001_discovery_core`, `0002_tenant_integrity`, `0003_molecular_analysis_provenance`, and `0004_security_hardening`.
- The database now has the organisation/workspace, membership, programme, target, compound, evidence, screening, experiment, assay, candidate assessment, research file, audit, and molecular analysis structures.
- RLS is enabled on the research tables. Tenant-scoped policies and composite foreign keys prevent cross-organisation references.
- Security hardening moved membership/role helper functions into a non-exposed `private` schema, restricted execution to authenticated users, set the trigger function search path, and retained authenticated-only workspace creation.
- Security advisor now reports only the intentional authenticated `SECURITY DEFINER` `create_workspace` RPC. No anonymous security-definer access or mutable search-path finding remains.
- Generated database types are committed at `src/lib/supabase/database.types.ts`; server client and middleware use the typed schema.
- The linked Vercel project `markos-bio-os` now has `NEXT_PUBLIC_SUPABASE_URL` and the Supabase publishable key configured for Production, Preview and Development. No service-role key is exposed to the browser.
- Migrations and generated types are project-specific. No ExcipiHub project was modified.

## Authentication and onboarding boundary
- Existing magic-link login and auth callback remain in place and use the dedicated project's credentials.
- Corrected onboarding to call the actual `create_workspace(workspace_name, workspace_slug)` RPC with a deterministic user-scoped slug. The previous call to a non-existent `create_organisation_for_current_user` RPC caused the Next.js type-check failure and has been removed.
- `create_workspace(workspace_name, workspace_slug)` is the authenticated, atomic bootstrap path: it creates the workspace and first owner membership together.
- No organisation row or member has been seeded manually. The first authenticated onboarding flow must call this RPC; this avoids inventing a user identity.
- Supabase Auth redirect URLs and production magic-link delivery must still be verified against the deployed domain before claiming end-to-end authentication is live.

## Current stage: 1 — Molecular informatics
Canonical service: `services/cheminformatics`.

- One RDKit FastAPI service contains structure standardisation, descriptors, batch processing, configurable Morgan/Tanimoto comparison, named-registry similarity, ligand analysis and seeded ETKDGv3 conformer generation with MMFF94 optimisation when parameters are available.
- One service authentication contract: service reads `CHEMISTRY_SERVICE_TOKEN`; Next.js server-side proxy reads `CHEMINFORMATICS_SERVICE_URL` and `CHEMINFORMATICS_SERVICE_TOKEN`. The two token values must match.
- API routes under `src/app/api/chemistry` target endpoints present in the canonical service.
- Molecular save now runs in an authenticated server action. It sends only submitted SMILES to RDKit from the server, then persists the verified service response. Browser-supplied descriptors and identifiers are not trusted for the database record.
- The save action resolves organisation membership and role, reuses a compound by InChIKey where possible, and inserts the analysis into `molecular_analyses` with input hash, RDKit version, service version, pipeline, descriptors and warnings.
- Service responses now include the service version. The Docker container runs as a non-root UID.
- RDKit dependencies are pinned; regression tests and CI are present. The latest recorded RDKit run passed 12 tests.
- Duplicate implementation under `services/chemistry` is retired. Do not recreate it.
- Railway service `rdkit-cheminformatics` is deployed successfully in the dedicated MARKOS BIO Railway project. Successful deployment commit: `7700315b8572c40d8f3b28de0b8dd9ba52d1ed23`. Railway health-check logs show `GET /health` returned HTTP 200. Public service domain: `https://rdkit-cheminformatics-production.up.railway.app`.
- A 3D conformer is not a docking-ready ligand or PDBQT. Similarity is not evidence of activity, safety or novelty. Current standardisation does not perform salt/tautomer/protonation/charge normalisation or stereochemical curation.

## Stage 1 completion gate (not yet passed)
- Server-side RDKit URL and matching bearer token have been configured in the dedicated Railway service and Vercel project for Production, Preview and Development. The token is stored as a Vercel sensitive variable and is not exposed to browser code.
- Chemistry API routes now require a valid Supabase user session before proxying to RDKit. A shared guard lives at `src/lib/supabase/require-user.ts`. The updated routes are committed, but Vercel's deployment API has reached its free daily deployment quota; it returned HTTP 402 and a 24-hour retry window. Do not claim these route changes are live until a successful Vercel deployment.
- Verify authenticated molecular persistence end to end after a successful Vercel deployment, sign-in and workspace bootstrap.
- Verify workbench request/response contracts and run authenticated standardisation, similarity, batch and ligand-analysis smoke tests.
- Only then may target intelligence be considered complete enough to advance.

## Latest implementation commits
- `31514f7` — consolidated RDKit API implementation.
- `89b4e10` — pinned service dependencies.
- `2750622` — documented unified API.
- `9710068` — added regression tests.
- `51c6144` — canonical service CI.
- `0323220` — corrected registry similarity candidate count.
- `3366f44` — retired duplicate service implementation.
- `860eb63` — corrected assay QC CSV metric access.
- `abfc0d9` — aligned record-version status typing.
- `b751544` — added generated Supabase database types.
- `9855512` — typed the server-side Supabase client.
- `66ef4d4` — typed the Supabase session middleware.
- `eafeeb8` — recorded the dedicated database integration checkpoint.
- `edd3e02` — aligned workspace onboarding with the database bootstrap RPC.
- `6684162` — added persistent molecular analysis registration.
- `3490927` — added service-version provenance.
- `9200cd5` — connected the workbench to persistent saving.
- `4fa0e52` — hardened the RDKit container to run non-root.
- `59e2424` / `395e6dc` — made the server re-run RDKit and persist only server-verified molecular outputs.
- `1031a76` — added service-version regression assertion.
- `3277608` — updated molecular intelligence implementation and deployment documentation.

## Deployment and CI state
- Railway RDKit deployment `cddf0c71-8bf6-4b8f-b769-432935c27611` reports `SUCCESS`; its `/health` check returned HTTP 200.
- Railway generated domain: `rdkit-cheminformatics-production.up.railway.app`, target port 8080.
- Vercel environment variables `CHEMINFORMATICS_SERVICE_URL` and sensitive `CHEMINFORMATICS_SERVICE_TOKEN` were created for all three standard environments.
- Vercel deployment API rejected the next production deployment with HTTP 402 because the free daily API deployment quota was exceeded; retry-after is 86400 seconds. Source changes remain committed to GitHub, but production app changes are not live until a deployment succeeds.
- RDKit regression test job previously passed 12 tests. Recheck current GitHub Actions status before declaring CI green.

## Continuation instruction
Continue completing stage 1 without waiting idly for Vercel's daily deployment quota. Railway RDKit service and Vercel environment variables are configured. Finish source-level integration and test coverage, audit target intelligence in parallel without claiming stage 1 complete, and retry Vercel deployment when quota permits. Do not claim auth is fully live until redirect configuration, email delivery, sign-in, and workspace bootstrap have been exercised. Keep MARKOS BIO completely separate from ExcipiHub.
