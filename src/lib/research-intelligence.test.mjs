import test from "node:test";
import assert from "node:assert/strict";
import { assessTargetEvidence, rankTargetEvidence, summarizeTargetEvidence } from "./research-intelligence.mjs";

test("ranks evidence coverage transparently without claiming target validity", () => {
  const ranked = rankTargetEvidence([
    { accession: "A", associationScore: 0.9, reviewed: false, sequence: "AAAA", pdbStructures: [] },
    { accession: "B", associationScore: 0.4, reviewed: true, sequence: "AAAA", pdbStructures: [{ pdbId: "1ABC" }] },
  ]);
  assert.equal(ranked[0].accession, "A");
  assert.equal(ranked[0].evidenceAssessment.evidenceTier, "moderate_evidence_coverage");
  assert.ok(ranked[0].evidenceAssessment.limitations.some(x => x.includes("not establish")));
});

test("retains candidates with missing evidence and reports gaps", () => {
  const assessment = assessTargetEvidence({ accession: "C", reviewed: false, sequence: "", pdbStructures: [] });
  assert.equal(assessment.evidenceTier, "limited_evidence_coverage");
  assert.equal(assessment.gaps.length, 4);
});

test("summary accounts for every retrieved candidate", () => {
  const summary = summarizeTargetEvidence([
    { associationScore: 0.9, sequence: "AA", reviewed: true, pdbStructures: [{ pdbId: "1ABC" }] },
    { associationScore: 0.1, sequence: "", reviewed: false, pdbStructures: [] },
  ]);
  assert.equal(summary.retrieved, 2);
  assert.equal(summary.withSequence, 1);
  assert.equal(summary.withStructureReferences, 1);
  assert.equal(summary.higher + summary.moderate + summary.limited, 2);
});

test("PDB cross-references do not count as validated structures", () => {
  const withoutReference = assessTargetEvidence({ associationScore: 0.8, reviewed: true, sequence: "AAAA", pdbStructures: [] });
  const withReference = assessTargetEvidence({ associationScore: 0.8, reviewed: true, sequence: "AAAA", pdbStructures: [{ pdbId: "2W72" }] });
  assert.equal(withReference.score, withoutReference.score);
  assert.equal(withReference.dimensions.validatedStructures, 0);
  assert.ok(withReference.gaps.some(x => x.includes("not yet validated")));
});

test("only explicitly validated structures contribute to evidence coverage", () => {
  const assessment = assessTargetEvidence({
    associationScore: 0.8, reviewed: true, sequence: "AAAA",
    pdbStructures: [{ pdbId: "2W72" }], validatedStructures: [{ pdbId: "2W72", chain: "A" }]
  });
  assert.equal(assessment.score, 88);
  assert.equal(assessment.dimensions.validatedStructures, 1);
});
