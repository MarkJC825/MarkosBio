# Molecular intelligence module

## Authoritative RDKit service
The single service under `services/cheminformatics` provides SMILES parsing/sanitisation, canonical isomeric and non-isomeric SMILES, InChI/InChIKey, formula, molecular descriptors, 2D depictions, batch standardisation, Morgan/Tanimoto similarity, registry duplicate screening, and seeded ETKDGv3 conformer generation with MMFF94 optimisation when parameters are available.

The service returns its software version, RDKit version, standardisation pipeline, and submitted-input SHA-256. The container runs as a non-root user and includes a health check. Every computational endpoint requires a bearer token; `GET /health` exposes service/version metadata only.

## Application integration
The `/molecules` workbench calls same-origin Next.js API routes. The routes proxy requests server-to-server using `CHEMINFORMATICS_SERVICE_URL` and `CHEMINFORMATICS_SERVICE_TOKEN`. Neither the service token nor the Supabase service-role key is exposed to the browser.

Saving a molecular analysis uses an authenticated server action. The action sends the submitted SMILES to RDKit again, rather than trusting descriptors or identifiers supplied by the browser. It then resolves the user's workspace membership, reuses an existing compound by InChIKey where possible, and writes the compound and immutable analysis provenance into the dedicated MARKOS BIO Supabase project under RLS.

## Persistent provenance
Migration `0003_molecular_analysis_provenance.sql` is applied to the MARKOS BIO database. The `molecular_analyses` table records organisation and compound IDs, submitted and canonical structures, identifiers, descriptors, standardisation pipeline, RDKit and service versions, input SHA-256, status, warnings, creator and timestamp.

The compound registry is separate from ExcipiHub. No ExcipiHub database, credential, user, or organisation is reused.

## Deployment state
The RDKit container is ready for deployment from `services/cheminformatics` on a container host. The linked Vercel project already has its dedicated Supabase URL and publishable key. The RDKit service URL and matching service token have not yet been configured because the container-host connection is pending. Until that is done, the application correctly returns a service-unavailable response instead of fabricating molecular results.

## Scientific interpretation and limits
- RDKit descriptors are computed molecular properties, not experimental measurements or a drug-likeness verdict.
- Morgan/Tanimoto scores describe fingerprint similarity; they do not establish shared pharmacology, target engagement, efficacy, safety or patent novelty.
- The current standardisation pipeline does not strip salts/solvents, canonicalise tautomers, normalise charge/protonation, choose parent compounds or resolve stereochemistry.
- ETKDGv3 conformers are not docking-ready ligands or PDBQT. Dedicated ligand preparation, protonation/tautomer decisions and charge assignment are required before docking.
- No docking, biological activity, ADMET, efficacy, safety or novelty result is claimed by this module.
