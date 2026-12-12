import { alignSequences, type AlignmentMetrics } from "./sequence-intelligence.ts";

export type LocusReference = {
  accession: string;
  strainLabel: string;
  taxonomyId?: number | null;
  sequence: string;
};

export type LocusObservation = {
  locus: string;
  observedSequence: string;
  references: LocusReference[];
};

export function assessDiscriminatoryLoci(loci: LocusObservation[]) {
  if (!Array.isArray(loci) || loci.length < 2 || loci.length > 20) {
    throw new Error("Provide 2–20 independently defined discriminatory loci.");
  }
  const labels = new Set<string>();
  const locusNames = new Set<string>();
  const accessionLabels = new Map<string,string>();
  let expectedPanelLabels: string[] | null = null;
  const perLocus = loci.map((locus) => {
    const name = locus.locus.trim();
    if (!name || locusNames.has(name.toLowerCase()) || !locus.observedSequence || !Array.isArray(locus.references) || locus.references.length < 2 || locus.references.length > 12) {
      throw new Error("Each locus requires a unique name, observed sequence and 2–12 reference sequences.");
    }
    locusNames.add(name.toLowerCase());
    const references = locus.references.map((reference) => {
      if (!reference.accession || !reference.strainLabel || !reference.sequence) {
        throw new Error("Every reference requires accession, strain label and sequence.");
      }
      const accession = reference.accession.trim().toUpperCase();
      const label = reference.strainLabel.trim();
      const priorLabel = accessionLabels.get(accession);
      if (priorLabel && priorLabel !== label) throw new Error("A reference accession cannot be assigned conflicting strain labels.");
      accessionLabels.set(accession,label);
      labels.add(label);
      const metrics = alignSequences(locus.observedSequence, reference.sequence, "dna");
      return { accession, strainLabel: label,
        taxonomyId: reference.taxonomyId ?? null, metrics };
    }).sort((a,b) => b.metrics.identity*b.metrics.queryCoverage-a.metrics.identity*a.metrics.queryCoverage);
    const panelLabels = [...new Set(references.map(reference => reference.strainLabel))].sort();
    if (panelLabels.length < 2) throw new Error("Each locus must distinguish at least two reference strain labels.");
    if (expectedPanelLabels && (panelLabels.length !== expectedPanelLabels.length || panelLabels.some((label,index) => label !== expectedPanelLabels![index]))) {
      throw new Error("Every locus must use the same curated strain-label panel for cross-locus concordance.");
    }
    expectedPanelLabels ??= panelLabels;
    const score = (x: {metrics:AlignmentMetrics}) => x.metrics.identity*x.metrics.queryCoverage;
    const best=references[0], second=references[1];
    const betweenLabelScores = new Map<string,number>();
    for(const item of references) betweenLabelScores.set(item.strainLabel,Math.max(betweenLabelScores.get(item.strainLabel)??0,score(item)));
    const sortedLabels=[...betweenLabelScores.entries()].sort((a,b)=>b[1]-a[1]);
    return { locus:name, references, bestReference:best.accession, bestStrainLabel:best.strainLabel,
      bestScore:score(best), secondBestScore:score(second), bestVsSecondDelta:score(best)-score(second),
      bestIdentity:best.metrics.identity,bestQueryCoverage:best.metrics.queryCoverage,bestReferenceCoverage:best.metrics.referenceCoverage,
      competingStrainLabel:sortedLabels[1]?.[0]??null,
      betweenStrainScoreDelta:sortedLabels.length>1?sortedLabels[0][1]-sortedLabels[1][1]:null,
      discriminatoryForSuppliedPanel:sortedLabels.length>1 && sortedLabels[0][1]-sortedLabels[1][1]>=0.05,
      sufficientlyCovered:best.metrics.queryCoverage>=0.9 && best.metrics.referenceCoverage>=0.9,
      highIdentityMatch:best.metrics.identity>=0.95 };
  });
  const labelVotes = new Map<string,number>();
  for(const item of perLocus) labelVotes.set(item.bestStrainLabel,(labelVotes.get(item.bestStrainLabel)??0)+1);
  const votes=[...labelVotes.entries()].sort((a,b)=>b[1]-a[1]);
  const taxonomyIds=[...new Set(loci.flatMap(x=>x.references.map(r=>r.taxonomyId).filter((x):x is number=>Number.isInteger(x))))];
  return {
    method:"multi_locus_reference_panel_comparison",
    locusCount:perLocus.length,
    referenceStrainLabels:[...labels],
    loci:perLocus,
    crossLocusBestMatchVotes:Object.fromEntries(votes),
    concordantTopLabel: votes.length===1 && perLocus.every(x=>x.bestStrainLabel===votes[0][0]),
    attributionAssessment: (() => {
      const top=votes[0]?.[0]??null;
      const concordant=Boolean(top)&&perLocus.every(x=>x.bestStrainLabel===top);
      const quality=perLocus.every(x=>x.sufficientlyCovered&&x.highIdentityMatch);
      const discriminatory=perLocus.filter(x=>x.discriminatoryForSuppliedPanel).length>=2;
      return {status:concordant&&quality&&discriminatory?"candidate_supported_by_supplied_panel":"insufficient_or_ambiguous",
        leadingStrainLabel:top,concordantAcrossAllLoci:concordant,allLociMeetCoverageAndIdentity:quality,
        atLeastTwoDiscriminatoryLoci:discriminatory,
        minimumIdentity:0.95,minimumQueryAndReferenceCoverage:0.9,
        note:"Thresholds are conservative triage gates, not validated diagnostic cutoffs."};
    })(),
    taxonomyIds,
    interpretation:"Discriminatory-locus evidence summary for the supplied reference panel only. It does not assign a validated strain or isolate identity.",
    limitations:[
      "Reference labels and accessions must be independently curated and versioned; incorrect labels invalidate the comparison.",
      "The 0.05 score-separation flag is a panel triage threshold, not a validated diagnostic cutoff.",
      "Loci are compared independently by bounded global pairwise alignment; recombination, paralogy, mixed infection, contamination and within-host diversity are not resolved.",
      "A consensus top label is not a phylogenetic placement or formal strain call. Whole-genome analysis and validated reference sampling remain necessary.",
      "All loci must derive from the same verified isolate and appropriate genomic context; this API does not prove sample provenance."
    ]
  };
}
