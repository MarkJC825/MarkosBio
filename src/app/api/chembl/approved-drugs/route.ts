import {NextResponse} from "next/server";

export const runtime = "nodejs";
export const revalidate = 3600;

const CHEMBL_API = "https://www.ebi.ac.uk/chembl/api/data/molecule.json";
const PAGE_SIZE = 100;
const MAX_PAGES = 3;

type ChemblMolecule = {
  molecule_chembl_id?: string;
  pref_name?: string | null;
  max_phase?: number | null;
  molecule_type?: string | null;
  atc_classifications?: string[] | null;
  molecule_structures?: {
    canonical_smiles?: string | null;
    standard_inchi_key?: string | null;
  } | null;
};

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const atc = (params.get("atc") ?? "").trim().toUpperCase();
  const rawPhase = params.get("maxPhase") ?? "4";
  const rawLimit = params.get("limit") ?? "50";
  const phase = Number(rawPhase);
  const limit = Number(rawLimit);

  if (!/^[A-Z0-9]{1,7}(?:\\.[A-Z0-9]{1,7}){0,5}$/.test(atc) && atc !== "") {
    return NextResponse.json({error: "ATC class must be a valid code prefix, for example J01 or J01CA."}, {status: 400});
  }
  if (!Number.isInteger(phase) || phase < 1 || phase > 4) {
    return NextResponse.json({error: "maxPhase must be an integer from 1 to 4."}, {status: 400});
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return NextResponse.json({error: "limit must be an integer from 1 to 100."}, {status: 400});
  }

  const matches: ChemblMolecule[] = [];
  let offset = 0;
  let pagesFetched = 0;
  try {
    const deadline = AbortSignal.timeout(8000);
    while (matches.length < limit && pagesFetched < MAX_PAGES) {
      const query = new URLSearchParams({
        max_phase__gte: "1",
        max_phase__lte: String(phase),
        molecule_type: "Small molecule",
        limit: String(PAGE_SIZE),
        offset: String(offset),
        format: "json",
      });
      const response = await fetch(`${CHEMBL_API}?${query.toString()}`, {
        next: {revalidate: 3600},
        headers: {Accept: "application/json"},
        signal: deadline,
      });
      if (!response.ok) {
        return NextResponse.json({error: `ChEMBL returned HTTP ${response.status}.`}, {status: 502});
      }
      const payload = await response.json() as {molecules?: ChemblMolecule[]; page_meta?: {total_count?: number}};
      const page = payload.molecules ?? [];
      pagesFetched += 1;
      for (const molecule of page) {
        const classes = molecule.atc_classifications ?? [];
        const matchesAtc = !atc || classes.some(code => code.toUpperCase().startsWith(atc));
        if (matchesAtc) matches.push(molecule);
        if (matches.length >= limit) break;
      }
      offset += page.length;
      if (page.length < PAGE_SIZE || (payload.page_meta?.total_count != null && offset >= payload.page_meta.total_count)) break;
    }

    const molecules = matches.slice(0, limit).map(molecule => ({
      chemblId: molecule.molecule_chembl_id ?? null,
      name: molecule.pref_name ?? molecule.molecule_chembl_id ?? "Unnamed ChEMBL molecule",
      maxPhase: molecule.max_phase ?? null,
      atcClassifications: molecule.atc_classifications ?? [],
      canonicalSmiles: molecule.molecule_structures?.canonical_smiles ?? null,
      standardInchiKey: molecule.molecule_structures?.standard_inchi_key ?? null,
      source: "ChEMBL",
      evidenceNote: "Clinical phase is the highest phase recorded by ChEMBL; it does not independently establish current approval or suitability for the selected pathogen.",
    }));

    return NextResponse.json({
      filters: {atcClass: atc || null, maxPhase: phase, limit},
      count: molecules.length,
      pagesFetched,
      truncated: pagesFetched === MAX_PAGES && molecules.length < limit,
      molecules,
      retrievedAt: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to retrieve ChEMBL molecules.",
    }, {status: 502});
  }
}
