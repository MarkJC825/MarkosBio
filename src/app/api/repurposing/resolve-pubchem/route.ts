import {NextResponse} from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "Galidesivir","Molnupiravir","Ritonavir","Lopinavir","Hydroxychloroquine",
  "Ivermectin","Sofosbuvir","Ganciclovir","Cidofovir","Tenofovir","Lamivudine",
  "Efavirenz","Dolutegravir","Darunavir","Pyrimethamine","Amodiaquine","Mefloquine",
  "Quinine","Artesunate","Atovaquone","Doxycycline","Primaquine","Tafenoquine",
  "Halofantrine","Praziquantel","Albendazole","Meropenem","Azithromycin",
  "Clarithromycin","Gentamicin","Amikacin","Vancomycin","Rifampicin","Isoniazid",
  "Trimethoprim"
]);

type PubChemProperty = {
  CID?: number;
  Title?: string;
  SMILES?: string;
  ConnectivitySMILES?: string;
  InChIKey?: string;
  MolecularFormula?: string;
};

async function resolve(name: string) {
  const url = new URL(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}/property/SMILES,ConnectivitySMILES,InChIKey,MolecularFormula,Title/JSON`
  );
  const response = await fetch(url, {
    headers: {Accept: "application/json"},
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) return {name, status: response.status, error: "PubChem did not return a unique compound property record."};
  const payload = await response.json() as {PropertyTable?: {Properties?: PubChemProperty[]}};
  const records = payload.PropertyTable?.Properties ?? [];
  if (records.length !== 1) return {name, error: `Expected one PubChem record; received ${records.length}.`};
  const record = records[0];
  if (!record.CID || !record.SMILES || !record.InChIKey || !record.Title) {
    return {name, error: "PubChem record is missing CID, SMILES, InChIKey or title.", record};
  }
  return {
    name,
    title: record.Title,
    pubchemCid: record.CID,
    canonicalSmiles: record.SMILES,
    connectivitySmiles: record.ConnectivitySMILES ?? null,
    inchiKey: record.InChIKey,
    molecularFormula: record.MolecularFormula ?? null,
    sourceReference: `https://pubchem.ncbi.nlm.nih.gov/compound/${record.CID}`,
    titleMatches: record.Title.trim().toLowerCase() === name.trim().toLowerCase()
  };
}

export async function GET(request: Request) {
  const names = [...new Set((new URL(request.url).searchParams.get("names") ?? "")
    .split(",").map(name => name.trim()).filter(Boolean))];
  if (!names.length || names.length > 35 || names.some(name => !ALLOWED.has(name))) {
    return NextResponse.json({error: "Supply only the fixed curated compound name list."}, {status: 400});
  }
  const results: unknown[] = [];
  for (let i = 0; i < names.length; i += 3) {
    const batch = await Promise.all(names.slice(i, i + 3).map(async name => {
      try { return await resolve(name); }
      catch (error) {
        return {name, error: error instanceof Error ? error.message : "PubChem request failed."};
      }
    }));
    results.push(...batch);
  }
  return NextResponse.json({source: "PubChem PUG REST", requested: names.length, resolved: results.filter((item: any) => item.pubchemCid).length, results});
}
