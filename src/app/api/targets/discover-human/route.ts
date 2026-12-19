import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const revalidate = 3600;

type Json = Record<string, any>;
type Association = { ensemblId: string; geneSymbol: string; geneName: string; score: number };
type PdbReference = { pdbId: string; method: string; resolution: string; chains: string };

function normalise(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function diseaseMatchScore(query: string, name: string) {
  const q = normalise(query);
  const n = normalise(name);
  if (q === n) return 100;
  if (n.includes(q) || q.includes(n)) return 80;
  const qTokens = new Set(q.split(" ").filter(Boolean));
  const nTokens = new Set(n.split(" ").filter(Boolean));
  const overlap = [...qTokens].filter(token => nTokens.has(token)).length;
  return qTokens.size ? Math.round((overlap / qTokens.size) * 60) : 0;
}

function pdbReferences(entry: Json): PdbReference[] {
  return (entry.uniProtKBCrossReferences ?? [])
    .filter((item: Json) => item.database === "PDB")
    .map((item: Json) => ({
      pdbId: String(item.id),
      method: item.properties?.find((property: Json) => property.key === "Method")?.value ?? "",
      resolution: item.properties?.find((property: Json) => property.key === "Resolution")?.value ?? "",
      chains: item.properties?.find((property: Json) => property.key === "Chains")?.value ?? ""
    }))
    .sort((a: PdbReference, b: PdbReference) => {
      const ar = Number.parseFloat(a.resolution.replace(/[^0-9.]/g, ""));
      const br = Number.parseFloat(b.resolution.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(ar) && Number.isFinite(br)) return ar - br;
      if (Number.isFinite(ar)) return -1;
      if (Number.isFinite(br)) return 1;
      return a.pdbId.localeCompare(b.pdbId);
    }).slice(0, 10);
}

async function postGraphql(query: string, variables: Json) {
  const response = await fetch("https://api.2612.platform.opentargets.org/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20000),
    next: { revalidate: 3600 }
  });
  if (!response.ok) throw new Error("Open Targets returned HTTP " + response.status + ".");
  const payload = await response.json() as Json;
  if (Array.isArray(payload.errors) && payload.errors.length) {
    throw new Error("Open Targets query failed: " + payload.errors.map((error: Json) => error.message).join("; "));
  }
  return payload.data as Json;
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Json;
    const diseaseName = typeof body.diseaseName === "string" ? body.diseaseName.trim() : "";
    if (!diseaseName) return NextResponse.json({ error: "A disease or phenotype from the saved investigation is required." }, { status: 400 });
    if (diseaseName.length > 240) return NextResponse.json({ error: "Disease query is too long." }, { status: 400 });

    const searchData = await postGraphql(
      'query SearchDisease($queryString: String!) { search(queryString: $queryString, entityNames: ["disease"], page: { index: 0, size: 10 }) { hits { id entity name description } } }',
      { queryString: diseaseName }
    );
    const hits = (searchData.search?.hits ?? []).filter((hit: Json) => hit.entity === "disease" && typeof hit.id === "string");
    if (!hits.length) {
      return NextResponse.json({
        diseaseName, resolvedDisease: null, suggestedTargets: [],
        message: "Open Targets did not resolve this investigation to a disease ontology concept. Refine the disease name or review the ontology mapping before target discovery.",
        source: "Open Targets Platform 26.12"
      });
    }

    const rankedHits = hits.map((hit: Json) => ({ ...hit, matchScore: diseaseMatchScore(diseaseName, String(hit.name ?? "")) }))
      .sort((a: Json, b: Json) => b.matchScore - a.matchScore);
    const resolved = rankedHits[0];
    const associationData = await postGraphql(
      'query DiseaseTargets($diseaseId: String!) { disease(efoId: $diseaseId) { id name associatedTargets(page: { index: 0, size: 100 }, sort: { key: "score", direction: DESCENDING }) { count rows { score datasourceScores { id score } target { id approvedSymbol approvedName } } } } }',
      { diseaseId: resolved.id }
    );
    const disease = associationData.disease;
    if (!disease) return NextResponse.json({ error: "Open Targets could not retrieve associations for resolved disease " + resolved.id + "." }, { status: 502 });

    const associations: Association[] = (disease.associatedTargets?.rows ?? [])
      .map((row: Json) => ({
        ensemblId: String(row.target?.id ?? ""),
        geneSymbol: String(row.target?.approvedSymbol ?? ""),
        geneName: String(row.target?.approvedName ?? ""),
        score: Number(row.score ?? 0)
      }))
      .filter((item: Association) => /^ENSG[0-9]+$/.test(item.ensemblId) && /^[A-Z0-9-]+$/i.test(item.geneSymbol))
      .sort((a: Association, b: Association) => b.score - a.score)
      .slice(0, 50);

    if (!associations.length) {
      return NextResponse.json({
        diseaseName, resolvedDisease: { id: disease.id, name: disease.name, matchScore: resolved.matchScore, matchStatus: resolved.matchScore >= 60 ? "strong_name_match" : "partial_name_match" },
        associationCount: disease.associatedTargets?.count ?? 0, suggestedTargets: [],
        message: "The disease concept resolved, but Open Targets returned no associated protein-coding target candidates in the first result page.",
        source: "Open Targets Platform"
      });
    }

    const geneTerms = [...new Set(associations.map(item => item.geneSymbol))]
      .map(symbol => "gene_exact:" + symbol)
      .join(" OR ");
    const uniprotQuery = "organism_id:9606 AND (" + geneTerms + ") AND (reviewed:true OR existence:1 OR existence:2)";
    const uniProtUrl = "https://rest.uniprot.org/uniprotkb/search?query=" + encodeURIComponent(uniprotQuery) + "&format=json&size=100";
    const uniProtResponse = await fetch(uniProtUrl, { signal: AbortSignal.timeout(20000), next: { revalidate: 3600 } });
    if (!uniProtResponse.ok) throw new Error("UniProtKB returned HTTP " + uniProtResponse.status + ".");
    const uniProtData = await uniProtResponse.json() as Json;
    const entries: Json[] = uniProtData.results ?? [];
    const mapped = new Map<string, Json[]>();
    for (const entry of entries) {
      const symbols = (entry.genes ?? []).map((gene: Json) => String(gene.geneName?.value ?? "").toUpperCase());
      for (const symbol of symbols) mapped.set(symbol, [...(mapped.get(symbol) ?? []), entry]);
    }

    const candidates = associations.flatMap(association => {
      const entry = (mapped.get(association.geneSymbol.toUpperCase()) ?? [])
        .sort((a: Json, b: Json) => Number(b.entryType === "Swiss-Prot") - Number(a.entryType === "Swiss-Prot"))[0];
      if (!entry) return [];
      const accession = String(entry.primaryAccession ?? "");
      const proteinName = entry.proteinDescription?.recommendedName?.fullName?.value
        ?? entry.proteinDescription?.submissionNames?.[0]?.fullName?.value
        ?? association.geneName;
      const pdbStructures = pdbReferences(entry);
      const reviewed = entry.entryType === "Swiss-Prot";
      const triageScore = Math.round(association.score * 100) + (reviewed ? 5 : 0) + (pdbStructures.length ? 3 : 0);
      return [{
        accession, proteinName, geneSymbol: association.geneSymbol, geneName: association.geneName,
        ensemblId: association.ensemblId, organism: "Homo sapiens", taxonId: "9606",
        sequence: String(entry.sequence?.value ?? ""), sequenceLength: Number(entry.sequence?.length ?? 0),
        reviewed, pdbStructures, recommendedPdb: pdbStructures[0] ?? null,
        associationScore: association.score, triageScore, druggabilityScore: triageScore,
        targetClass: "human disease-associated protein",
        diseaseAssociation: { diseaseId: disease.id, diseaseName: disease.name, score: association.score, datasourceScores: (disease.associatedTargets?.rows ?? []).find((row: Json) => row.target?.id === association.ensemblId)?.datasourceScores ?? [], source: "Open Targets Platform 26.12" },
        rationale: "Open Targets disease-association score " + association.score.toFixed(4) + " for " + disease.name
          + "; mapped by approved gene symbol to UniProtKB " + accession
          + (reviewed ? " (reviewed Swiss-Prot entry)." : " (unreviewed UniProt entry).")
          + (pdbStructures.length ? " UniProt lists " + pdbStructures.length + " PDB cross-reference(s); structure identity and chain compatibility still require validation." : " No PDB cross-reference was listed by UniProt.")
      }];
    }).filter((item: Json) => item.sequence.length >= 10);

    candidates.sort((a: Json, b: Json) => b.associationScore - a.associationScore || Number(b.reviewed) - Number(a.reviewed));
    return NextResponse.json({
      diseaseName,
      resolvedDisease: { id: disease.id, name: disease.name, matchScore: resolved.matchScore },
      associationCount: disease.associatedTargets?.count ?? associations.length,
      associatedGeneCount: associations.length,
      mappedProteinCount: candidates.length,
      source: "Open Targets Platform 26.12 + UniProtKB",
      retrievedAt: new Date().toISOString(),
      suggestedTargets: candidates.slice(0, 30),
      caveat: "Open Targets association scores are evidence aggregation and prioritisation signals, not proof of causality, kidney-tissue specificity, therapeutic tractability or clinical efficacy. UniProt mapping establishes protein identity and sequence provenance, not target validation. Review the resolved disease concept and supporting evidence before nomination."
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Human target discovery failed."
    }, { status: 502 });
  }
}
