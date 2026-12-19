const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function assessTargetEvidence(candidate = {}) {
  const associationValue = candidate.associationScore;
  const association = associationValue !== null && associationValue !== undefined && associationValue !== "" && Number.isFinite(Number(associationValue)) ? clamp(Number(associationValue), 0, 1) : null;
  const hasSequence = typeof candidate.sequence === "string" && candidate.sequence.length > 0;
  const references = Array.isArray(candidate.pdbStructures) ? candidate.pdbStructures.length : 0;
  const validatedStructures = Array.isArray(candidate.validatedStructures) ? candidate.validatedStructures.length : 0;
  const reviewed = candidate.reviewed === true;
  const dimensions = {
    diseaseAssociation: association,
    identityReviewed: reviewed,
    sequenceAvailable: hasSequence,
    pdbCrossReferences: references,
    validatedStructures,
  };
  // UniProt PDB xrefs are pointers, not validated structures. They do not earn
  // a coverage bonus until a separate RCSB entity/chain/sequence validation exists.
  const score = (association === null ? 0 : association * 60)
    + (reviewed ? 15 : 0) + (hasSequence ? 15 : 0)
    + (validatedStructures > 0 ? 10 : 0);
  const evidenceTier = score >= 75 ? "higher_evidence_coverage" : score >= 45 ? "moderate_evidence_coverage" : "limited_evidence_coverage";
  const gaps = [];
  if (association === null) gaps.push("No quantitative disease-association score supplied");
  if (!reviewed) gaps.push("UniProt entry is not verified as reviewed (Swiss-Prot)");
  if (!hasSequence) gaps.push("No protein sequence available");
  if (references && !validatedStructures) gaps.push("PDB cross-references are not yet validated for entry identity, chain and sequence compatibility");
  if (!references) gaps.push("No PDB cross-reference listed");
  return {
    score: Math.round(score * 10) / 10,
    evidenceTier,
    dimensions,
    gaps,
    limitations: [
      "This is evidence-coverage triage, not a causal, druggability, safety or therapeutic-validity score.",
      "UniProt PDB cross-references are not structure validation; entry identity, polymer entity, chain mapping, sequence coverage and ligand site must be assessed separately.",
      "Disease-association scores do not establish tissue-specific relevance."
    ]
  };
}

export function rankTargetEvidence(candidates = []) {
  return candidates.map((candidate, index) => ({
    ...candidate,
    evidenceAssessment: assessTargetEvidence(candidate),
    retrievalIndex: index,
  })).sort((a, b) =>
    b.evidenceAssessment.score - a.evidenceAssessment.score
    || String(a.geneSymbol ?? "").localeCompare(String(b.geneSymbol ?? ""))
    || String(a.accession ?? "").localeCompare(String(b.accession ?? ""))
  );
}

export function summarizeTargetEvidence(candidates = []) {
  const ranked = rankTargetEvidence(candidates);
  return {
    retrieved: candidates.length,
    higher: ranked.filter(x => x.evidenceAssessment.evidenceTier === "higher_evidence_coverage").length,
    moderate: ranked.filter(x => x.evidenceAssessment.evidenceTier === "moderate_evidence_coverage").length,
    limited: ranked.filter(x => x.evidenceAssessment.evidenceTier === "limited_evidence_coverage").length,
    withSequence: candidates.filter(x => typeof x.sequence === "string" && x.sequence.length > 0).length,
    withStructureReferences: candidates.filter(x => Array.isArray(x.pdbStructures) && x.pdbStructures.length > 0).length,
    withValidatedStructures: candidates.filter(x => Array.isArray(x.validatedStructures) && x.validatedStructures.length > 0).length,
  };
}
