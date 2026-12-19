export type HumanTargetAssociation = {
  ensemblId: string;
  geneSymbol: string;
  geneName: string;
  score: number;
  datasourceScores?: Array<{ id: string; score: number }>;
};

type Json = Record<string, any>;
type PdbReference = { pdbId: string; method: string; resolution: string; chains: string };
type GeneAssociation = {
  ensemblId: string;
  geneSymbol: string;
  geneName: string;
  associationScore: number;
  datasourceScores: Array<{ id: string; score: number }>;
};

export function isUniProtReviewed(entryType: unknown): boolean {
  return typeof entryType === "string" && entryType.trim() === "UniProtKB reviewed (Swiss-Prot)";
}

export function normaliseDiseaseTerm(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function buildDiseaseSearchTerms(query: string) {
  const original = query.trim().replace(/\\s+/g, " ");
  const withoutParenthetical = original.replace(/\\s*\\([^)]*\\)/g, "").trim();
  const core = withoutParenthetical
    .replace(/\\s*[-–—]?\\s*associated\\s+(?:kidney|renal)\\s+disease\\s*$/i, "")
    .replace(/\\s+(?:kidney|renal)\\s+disease\\s*$/i, "")
    .replace(/\\s+(?:sickle\\s+cell\\s+)?nephropathy\\s*$/i, "")
    .trim();
  return [...new Set([original, withoutParenthetical, core].filter(Boolean))];
}

export function scoreDiseaseConceptMatch(query: string, name: string) {
  const q = normaliseDiseaseTerm(query);
  const n = normaliseDiseaseTerm(name);
  if (q === n) return 100;
  if (n.includes(q)) return 80;
  const qTokens = new Set(q.split(" ").filter(Boolean));
  const nTokens = new Set(n.split(" ").filter(Boolean));
  const overlap = [...qTokens].filter(token => nTokens.has(token)).length;
  return qTokens.size ? Math.round((overlap / qTokens.size) * 60) : 0;
}

export function buildHumanUniProtGeneQuery(associations: HumanTargetAssociation[]) {
  const geneTerms = [...new Set(associations.map(item => item.geneSymbol))]
    .filter(symbol => /^[A-Z0-9-]+$/i.test(symbol))
    .map(symbol => "gene_exact:" + symbol);
  if (!geneTerms.length) return "";
  return "organism_id:9606 AND (" + geneTerms.join(" OR ") + ") AND (reviewed:true OR existence:1 OR existence:2)";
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

export function mapUniProtEntriesToHumanTargets(
  associations: HumanTargetAssociation[],
  entries: Json[],
  disease: { id: string; name: string }
) {
  const mapped = new Map<string, Json[]>();
  for (const entry of entries) {
    if (entry.organism?.taxonId == null || String(entry.organism.taxonId) !== "9606") continue;
    const symbols = (entry.genes ?? []).map((gene: Json) => String(gene.geneName?.value ?? "").toUpperCase()).filter(Boolean);
    for (const symbol of symbols) mapped.set(symbol, [...(mapped.get(symbol) ?? []), entry]);
  }

  const byAccession = new Map<string, Json>();
  for (const association of associations) {
    const matchingEntries = [...(mapped.get(association.geneSymbol.toUpperCase()) ?? [])]
      .sort((a: Json, b: Json) =>
        Number(isUniProtReviewed(b.entryType)) - Number(isUniProtReviewed(a.entryType))
        || Number(b.sequence?.length ?? 0) - Number(a.sequence?.length ?? 0)
        || String(a.primaryAccession ?? "").localeCompare(String(b.primaryAccession ?? ""))
      );
    const entry = matchingEntries[0];
    if (!entry) continue;
    const accession = String(entry.primaryAccession ?? "");
    const sequence = String(entry.sequence?.value ?? "").replace(/\\s+/g, "").toUpperCase();
    if (!accession || sequence.length < 10) continue;

    const geneAssociation: GeneAssociation = {
      ensemblId: association.ensemblId,
      geneSymbol: association.geneSymbol,
      geneName: association.geneName,
      associationScore: association.score,
      datasourceScores: association.datasourceScores ?? []
    };
    const existing = byAccession.get(accession);
    if (existing) {
      existing.geneAssociations.push(geneAssociation);
      if (association.score > existing.associationScore) {
        existing.associationScore = association.score;
        existing.geneSymbol = association.geneSymbol;
        existing.geneName = association.geneName;
        existing.ensemblId = association.ensemblId;
        existing.diseaseAssociation = {
          diseaseId: disease.id, diseaseName: disease.name, score: association.score,
          datasourceScores: association.datasourceScores ?? [], source: "Open Targets Platform 26.12"
        };
      }
      continue;
    }

    const proteinName = entry.proteinDescription?.recommendedName?.fullName?.value
      ?? entry.proteinDescription?.submissionNames?.[0]?.fullName?.value
      ?? association.geneName;
    const structures = pdbReferences(entry);
    const reviewed = isUniProtReviewed(entry.entryType);
    const geneAssociations = [geneAssociation];
    byAccession.set(accession, {
      accession, proteinName, geneSymbol: association.geneSymbol, geneName: association.geneName,
      ensemblId: association.ensemblId, geneAssociations, organism: "Homo sapiens", taxonId: "9606",
      sequence, sequenceLength: Number(entry.sequence?.length ?? sequence.length),
      reviewed, uniprotEntryType: String(entry.entryType ?? "unknown"),
      proteinExistence: String(entry.proteinExistence ?? "unknown"),
      pdbStructures: structures, recommendedPdb: structures[0] ?? null,
      associationScore: association.score,
      triageScore: Math.round(association.score * 100) + (reviewed ? 5 : 0) + (structures.length ? 3 : 0),
      druggabilityScore: Math.round(association.score * 100) + (reviewed ? 5 : 0) + (structures.length ? 3 : 0),
      targetClass: "human disease-associated protein",
      diseaseAssociation: {
        diseaseId: disease.id, diseaseName: disease.name, score: association.score,
        datasourceScores: association.datasourceScores ?? [], source: "Open Targets Platform 26.12"
      },
      rationale: "Open Targets disease-association score " + association.score.toFixed(4) + " for " + disease.name
        + "; mapped by approved gene symbol to UniProtKB " + accession
        + (reviewed ? " (reviewed Swiss-Prot entry)." : " (unreviewed UniProt entry).")
        + (structures.length ? " UniProt lists " + structures.length + " PDB cross-reference(s); these are references only and are not chain-validated or docking-ready." : " No PDB cross-reference was listed by UniProt.")
    });
  }

  return [...byAccession.values()]
    .map(candidate => ({
      ...candidate,
      geneAssociations: candidate.geneAssociations.sort((a: GeneAssociation, b: GeneAssociation) =>
        b.associationScore - a.associationScore || a.geneSymbol.localeCompare(b.geneSymbol)
      )
    }))
    .sort((a, b) => b.associationScore - a.associationScore || Number(b.reviewed) - Number(a.reviewed) || a.accession.localeCompare(b.accession))
    .slice(0, 30);
}
