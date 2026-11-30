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
- The service is not yet deployed to an external compute host. No service URL/token is configured. Do not claim computational service availability or successful live analysis.
- A 3D conformer is not a docking-ready ligand or PDBQT. Similarity is not evidence of activity, safety or novelty. Current standardisation does not perform salt/tautomer/protonation/charge normalisation or stereochemical curation.

## Stage 1 completion gate (not yet passed)
- Verify the latest Next.js production build workflow after the onboarding RPC and persistent save changes. The latest run at checkpoint time is still in progress; the RDKit test job has passed.
- Connect a container host (Railway was suggested) to deploy the canonical RDKit container. Configure `CHEMISTRY_SERVICE_TOKEN` on the host and the matching `CHEMINFORMATICS_SERVICE_URL` / `CHEMINFORMATICS_SERVICE_TOKEN` in Vercel, then verify `/health` plus authenticated analysis through the Next.js proxy.
- Verify authenticated molecular persistence end to end after sign-in and workspace bootstrap.
- Verify workbench request/response contracts.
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

## Latest CI state
The latest workflow triggered by `1031a76` is running. The RDKit regression test job completed successfully; the Next.js production build is still running. Do not report the full workflow as green until it completes.

## Continuation instruction
Continue from stage 1. First verify the latest GitHub Actions build state and Supabase/Vercel configuration. Do not claim auth is fully live until redirect configuration, email delivery, sign-in, and workspace bootstrap have been exercised. Keep MARKOS BIO completely separate from ExcipiHub.
