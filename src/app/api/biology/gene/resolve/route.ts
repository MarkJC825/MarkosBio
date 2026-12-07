import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 25;

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 9000) {
  const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error("Upstream returned " + response.status);
  return response.json();
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Submit a valid JSON object." }, { status: 400 });
  }

  const symbol = String(body.symbol ?? "").trim();
  const organism = String(body.organism ?? "Homo sapiens").trim();
  if (!/^[A-Za-z][A-Za-z0-9.-]{0,31}$/.test(symbol) || !organism || organism.length > 160) {
    return NextResponse.json({ error: "Enter a valid gene symbol and organism." }, { status: 422 });
  }

  try {
    const term = encodeURIComponent(symbol + "[Gene Name] AND " + organism + "[Organism]");
    const search = await fetchJson("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gene&retmode=json&retmax=10&term=" + term);
    const ids: string[] = search?.esearchresult?.idlist ?? [];
    if (!ids.length) return NextResponse.json({ error: "No NCBI Gene match was found for " + symbol + " in " + organism + "." }, { status: 404 });

    const summary = await fetchJson("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=gene&retmode=json&id=" + ids.join(","));
    const hits = ids.map(id => summary?.result?.[id]).filter(Boolean);
    const gene = hits.find((item: any) => String(item.name ?? "").toUpperCase() === symbol.toUpperCase()) ?? hits[0];
    if (!gene?.uid) return NextResponse.json({ error: "NCBI returned no usable gene metadata." }, { status: 502 });

    const isHuman = String(gene.organism?.taxid) === "9606" || /homo sapiens/i.test(String(gene.organism?.scientificname ?? organism));
    let ensemblId = "";
    let protein: any = null;
    const warnings: string[] = [];

    if (isHuman) {
      const [ensemblResult, uniprotResult] = await Promise.allSettled([
        fetchJson("https://rest.ensembl.org/lookup/symbol/homo_sapiens/" + encodeURIComponent(gene.name), { headers: { accept: "application/json" } }),
        fetchJson("https://rest.uniprot.org/uniprotkb/search?query=" + encodeURIComponent("gene:" + gene.name + " AND organism_id:9606") + "&format=json&size=10&fields=accession,protein_name,organism_name,gene_names,sequence")
      ]);
      if (ensemblResult.status === "fulfilled") ensemblId = String(ensemblResult.value?.id ?? "");
      else warnings.push("Ensembl lookup did not respond; the NCBI gene result is still available.");
      if (uniprotResult.status === "fulfilled") {
        const result = uniprotResult.value;
        protein = (result?.results ?? []).find((entry: any) =>
          (entry.genes ?? []).some((item: any) => String(item.geneName?.value ?? "").toUpperCase() === String(gene.name).toUpperCase())
        ) ?? null;
        if (!protein) warnings.push("No matching UniProt protein record was returned.");
      } else warnings.push("UniProt lookup did not respond; the NCBI gene result is still available.");
    } else {
      warnings.push("Ensembl and UniProt automatic protein lookup is currently enabled only for Homo sapiens.");
    }

    return NextResponse.json({
      gene: {
        symbol: gene.name,
        name: gene.description ?? "",
        ncbiGeneId: String(gene.uid),
        ensemblId,
        organism: gene.organism?.scientificname ?? organism,
        sourceUrl: "https://www.ncbi.nlm.nih.gov/gene/" + gene.uid
      },
      protein: protein ? {
        name: protein.proteinDescription?.recommendedName?.fullName?.value ?? protein.primaryAccession,
        uniprotId: protein.primaryAccession,
        organism: protein.organism?.scientificName ?? organism,
        sequence: protein.sequence?.value ?? "",
        sourceUrl: "https://www.uniprot.org/uniprotkb/" + protein.primaryAccession
      } : null,
      warnings
    });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "NCBI Gene lookup timed out. Please retry in a moment."
      : "NCBI Gene lookup is currently unavailable. Please retry; Ensembl and UniProt are optional and cannot block the primary gene result.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
