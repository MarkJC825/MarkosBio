# Molecular intelligence module

## Implemented RDKit service
The FastAPI service under `services/cheminformatics` provides deterministic SMILES parsing and sanitisation, canonical isomeric/non-isomeric SMILES, InChI/InChIKey, formula, molecular weight, exact mass, heavy atoms, formal charge, H-bond donors/acceptors, TPSA, calculated cLogP, rotatable bonds, fraction Csp3, ring count, optional 2D SVG depiction, batch processing and Morgan/Tanimoto structural similarity.

## Web workbench
The `/molecules` route submits a SMILES string through a same-origin Next.js API proxy. The proxy requires server-side `CHEMINFORMATICS_SERVICE_URL` pointing to the deployed service. Until configured, the interface reports that the engine is not connected; it does not fabricate a result.

## Deployment
Deploy the container from `services/cheminformatics/Dockerfile` to a container host. Configure `CHEMINFORMATICS_SERVICE_URL` in Vercel to the service base URL. Restrict service network access and add service authentication before production. The service intentionally does not persist molecule data.

## Data provenance
Migration `0003_molecular_analysis_provenance.sql` stores the submitted and canonical structures, identifiers, descriptors, pipeline and RDKit versions, input hash, warnings and creator. It is not yet applied to Supabase.

## Known limitations
The first pipeline does not perform salt/solvent removal, tautomer canonicalisation, charge normalisation, parent selection, stereochemical curation or duplicate resolution beyond the reported InChIKey. RDKit values are computational descriptors. Tanimoto similarity is not biological activity or novelty evidence.
\n## Service authentication\nAll analysis endpoints require a bearer token. Set `CHEMISTRY_SERVICE_TOKEN` on the container and the matching `CHEMINFORMATICS_SERVICE_TOKEN` in Vercel. The Next.js proxy does not expose this secret to the browser. The health endpoint is intentionally unauthenticated and returns version/health metadata only.\n