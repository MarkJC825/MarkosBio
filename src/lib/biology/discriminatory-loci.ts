import { alignSequences, type AlignmentMetrics } from "./sequence-intelligence";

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
  const perLocus = loci.map((locus) => {
    const name = locus.locus.trim();
    if (!name || !locus.observedSequence || locus.references.length < 2 || locus.references.length > 12) {
      throw new Error("Each locus requires a name, observed sequence and 2–12 reference sequences.");
    }
    const references = locus.references.map((reference) => {
      if (!reference.accession || !reference.strainLabel || !reference.sequence) {
        throw new Error("Every reference requires accession, strain label and sequence.");
      }
      labels.add(reference.strainLabel);
      const metrics = alignSequences(locus.observedSequence, reference.sequence, "dna");
      return { accession: reference.accession, strainLabel: reference.strainLabel,
        taxonomyId: reference.taxonomyId ?? null, metrics };
    }).sort((a,b) => b.metrics.identity*b.metrics.queryCoverage-a.metrics.identity*a.metrics.queryCoverage);
    const score = (x: {metrics:AlignmentMetrics}) => x.metrics.identity*x.metrics.queryCoverage;
    const best=references[0], second=references[1];
    const betweenLabelScores = new Map<string,number>();
    for(const item of references) betweenLabelScores.set(item.strainLabel,Math.max(betweenLabelScores.get(item.strainLabel)??0,score(item)));
    const sortedLabels=[...betweenLabelScores.entries()].sort((a,b)=>b[1]-a[1]);
    return { locus:name, references, bestReference:best.accession, bestStrainLabel:best.strainLabel,
      bestScore:score(best), secondBestScore:score(second), bestVsSecondDelta:score(best)-score(second),
      competingStrainLabel:sortedLabels[1]?.[0]??null,
      betweenStrainScoreDelta:sortedLabels.length>1?sortedLabels[0][1]-sortedLabels[1][1]:null,
      discriminatoryForSuppliedPanel:sortedLabels.length>1 && sortedLabels[0][1]-sortedLabels[1][1]>=0.05 };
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
    concordantTopLabel: votes.length===1 || (votes[0]?.[1]??0)>(votes[1]?.[1]??0),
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
