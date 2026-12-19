import { NextResponse } from "next/server";
import { buildDiseaseSearchTerms, buildHumanUniProtGeneQuery, mapUniProtEntriesToHumanTargets, scoreDiseaseConceptMatch, type HumanTargetAssociation } from "@/lib/biology/human-target-discovery";

export const runtime = "nodejs";
export const revalidate = 3600;

type Json = Record<string, any>;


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

    const searchTerms = buildDiseaseSearchTerms(diseaseName);
    const discovered = new Map<string, Json>();
    for (const searchTerm of searchTerms) {
      const searchData = await postGraphql(
        'query SearchDisease($queryString: String!) { search(queryString: $queryString, entityNames: ["disease"], page: { index: 0, size: 20 }) { hits { id entity name description } } }',
        { queryString: searchTerm }
      );
      const hits = (searchData.search?.hits ?? []).filter((hit: Json) =>
        typeof hit.id === "string" && (!hit.entity || String(hit.entity).toLowerCase() === "disease")
      );
      for (const hit of hits) {
        const prior = discovered.get(hit.id);
        const candidate = { ...hit, matchedSearchTerm: searchTerm };
        if (!prior || scoreDiseaseConceptMatch(diseaseName, String(hit.name ?? "")) > scoreDiseaseConceptMatch(diseaseName, String(prior.name ?? ""))) {
          discovered.set(hit.id, candidate);
        }
      }
      const bestScore = Math.max(0, ...[...discovered.values()].map(hit => scoreDiseaseConceptMatch(diseaseName, String(hit.name ?? ""))));
      if (bestScore >= 20) break;
    }
    const hits = [...discovered.values()];
    if (!hits.length) {
      return NextResponse.json({
        diseaseName, searchedTerms: searchTerms, resolvedDisease: null, suggestedTargets: [],
        message: "Open Targets did not resolve this investigation to a disease ontology concept after trying the original phenotype and conservative parent-disease search terms. No targets were created.",
        source: "Open Targets Platform 26.12"
      });
    }

    const rankedHits: Json[] = hits.map((hit: Json): Json => ({ ...hit, matchScore: scoreDiseaseConceptMatch(diseaseName, String(hit.name ?? "")) }))
      .sort((a: Json, b: Json) => b.matchScore - a.matchScore);
    const resolved = rankedHits[0];
    if (resolved.matchScore < 20) return NextResponse.json({ diseaseName, searchedTerms: searchTerms, resolvedDisease: null, suggestedTargets: [], message: "Open Targets returned disease concepts, but none had sufficient name overlap with the submitted investigation. No targets were created.", source: "Open Targets Platform 26.12" });
    const associationData = await postGraphql(
      'query DiseaseTargets($diseaseId: String!) { disease(efoId: $diseaseId) { id name associatedTargets(page: { index: 0, size: 100 }, sort: { key: "score", direction: DESCENDING }) { count rows { score datasourceScores { id score } target { id approvedSymbol approvedName } } } } }',
      { diseaseId: resolved.id }
    );
    const disease = associationData.disease;
    if (!disease) return NextResponse.json({ error: "Open Targets could not retrieve associations for resolved disease " + resolved.id + "." }, { status: 502 });

    const associations: HumanTargetAssociation[] = (disease.associatedTargets?.rows ?? [])
      .map((row: Json) => ({
        ensemblId: String(row.target?.id ?? ""),
        geneSymbol: String(row.target?.approvedSymbol ?? ""),
        geneName: String(row.target?.approvedName ?? ""),
        score: Number(row.score ?? 0),
        datasourceScores: row.datasourceScores ?? []
      }))
      .filter((item: HumanTargetAssociation) => /^ENSG[0-9]+$/.test(item.ensemblId) && /^[A-Z0-9-]+$/i.test(item.geneSymbol))
      .sort((a: HumanTargetAssociation, b: HumanTargetAssociation) => b.score - a.score)
      .slice(0, 50);

    if (!associations.length) {
      return NextResponse.json({
        diseaseName, resolvedDisease: { id: disease.id, name: disease.name, matchScore: resolved.matchScore, matchStatus: resolved.matchScore >= 60 ? "strong_name_match" : "partial_name_match", matchedSearchTerm: resolved.matchedSearchTerm },
        associationCount: disease.associatedTargets?.count ?? 0, suggestedTargets: [],
        message: "The disease concept resolved, but Open Targets returned no associated protein-coding target candidates in the first result page.",
        source: "Open Targets Platform"
      });
    }

    const uniprotQuery = buildHumanUniProtGeneQuery(associations);
    if (!uniprotQuery) return NextResponse.json({ error: "No valid human gene symbols were returned by Open Targets." }, { status: 502 });
    const uniProtUrl = "https://rest.uniprot.org/uniprotkb/search?query=" + encodeURIComponent(uniprotQuery) + "&format=json&size=100";
    const uniProtResponse = await fetch(uniProtUrl, { signal: AbortSignal.timeout(20000), next: { revalidate: 3600 } });
    if (!uniProtResponse.ok) throw new Error("UniProtKB returned HTTP " + uniProtResponse.status + ".");
    const uniProtData = await uniProtResponse.json() as Json;
    const entries: Json[] = uniProtData.results ?? [];
    const candidates = mapUniProtEntriesToHumanTargets(associations, entries, { id: disease.id, name: disease.name });

    return NextResponse.json({
      diseaseName,
      resolvedDisease: { id: disease.id, name: disease.name, matchScore: resolved.matchScore, matchStatus: resolved.matchScore >= 60 ? "strong_name_match" : "partial_name_match", matchedSearchTerm: resolved.matchedSearchTerm },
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
