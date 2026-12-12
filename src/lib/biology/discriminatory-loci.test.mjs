import test from "node:test";
import assert from "node:assert/strict";
import { assessDiscriminatoryLoci } from "./discriminatory-loci.ts";

const referencePanel = [
  { accession: "REF-A", strainLabel: "strain-A", taxonomyId: 111, sequence: "ACGTACGTACGT" },
  { accession: "REF-B", strainLabel: "strain-B", taxonomyId: 111, sequence: "TTTTTTTTTTTT" },
  { accession: "REF-C", strainLabel: "strain-C", taxonomyId: 111, sequence: "CCCCCCCCCCCC" },
];

test("two discriminatory loci with concordant high-coverage identity pass the supplied-panel triage gate", () => {
  const result = assessDiscriminatoryLoci([
    { locus: "locus-1", observedSequence: "ACGTACGTACGT", references: referencePanel },
    { locus: "locus-2", observedSequence: "ACGTACGTACGT", references: [
      referencePanel[0], referencePanel[1], referencePanel[2]
    ] },
  ]);
  assert.equal(result.locusCount, 2);
  assert.equal(result.crossLocusBestMatchVotes["strain-A"], 2);
  assert.equal(result.attributionAssessment.status, "candidate_supported_by_supplied_panel");
  assert.equal(result.interpretation.includes("does not assign a validated strain"), true);
});

test("a conserved panel with tied matches remains ambiguous", () => {
  const panel = [
    { accession: "REF-X", strainLabel: "strain-X", sequence: "ACGTACGT" },
    { accession: "REF-Y", strainLabel: "strain-Y", sequence: "ACGTACGT" },
  ];
  const result = assessDiscriminatoryLoci([
    { locus: "locus-1", observedSequence: "ACGTACGT", references: panel },
    { locus: "locus-2", observedSequence: "ACGTACGT", references: panel },
  ]);
  assert.equal(result.attributionAssessment.status, "insufficient_or_ambiguous");
});

test("duplicate locus names and contradictory accession labels are rejected", () => {
  const panel = referencePanel.slice(0, 2);
  assert.throws(() => assessDiscriminatoryLoci([
    { locus: "same", observedSequence: "ACGTACGTACGT", references: panel },
    { locus: "SAME", observedSequence: "ACGTACGTACGT", references: panel },
  ]), /unique name/);
  assert.throws(() => assessDiscriminatoryLoci([
    { locus: "locus-1", observedSequence: "ACGTACGTACGT", references: [
      panel[0], { ...panel[1], accession: panel[0].accession, strainLabel: "other-label" }
    ] },
    { locus: "locus-2", observedSequence: "ACGTACGTACGT", references: panel },
  ]), /conflicting strain labels/);
});

test("single-locus attribution is rejected", () => {
  assert.throws(() => assessDiscriminatoryLoci([
    { locus: "one", observedSequence: "ACGT", references: referencePanel.slice(0, 2) }
  ]), /2–20/);
});

test("cross-locus comparison rejects inconsistent strain-label panels", () => {
  assert.throws(() => assessDiscriminatoryLoci([
    { locus: "locus-1", observedSequence: "ACGTACGTACGT", references: referencePanel },
    { locus: "locus-2", observedSequence: "ACGTACGTACGT", references: [
      { accession: "REF-A2", strainLabel: "strain-A", sequence: "ACGTACGTACGT" },
      { accession: "REF-D2", strainLabel: "strain-D", sequence: "TTTTTTTTTTTT" },
    ] },
  ]), /same curated strain-label panel/);
});
