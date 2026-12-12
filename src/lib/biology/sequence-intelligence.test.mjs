import test from "node:test";
import assert from "node:assert/strict";
import { alignSequences, alignLocalProtein, runOrganismWorkflow } from "./sequence-intelligence.ts";

test("exact DNA alignment reports full identity and coverage", () => {
  const x = alignSequences("ACGTACGT", "ACGTACGT");
  assert.equal(x.identity, 1);
  assert.equal(x.queryCoverage, 1);
  assert.equal(x.referenceCoverage, 1);
  assert.equal(x.mismatches, 0);
});
test("mismatches reduce identity", () => {
  const x = alignSequences("ACGT", "ACGA");
  assert.equal(x.matches, 3);
  assert.equal(x.mismatches, 1);
  assert.equal(x.identity, 0.75);
});
test("missing reference blocks execution instead of inventing a result", () => {
  assert.equal(runOrganismWorkflow({ organismGroup: "virus", sequence: "ACGT" }).status, "blocked");
});
test("insertions and deletions report query and reference coverage independently", () => {
  const insertion = alignSequences("ACGTT", "ACGT");
  assert.equal(insertion.queryCoverage, 1);
  assert.equal(insertion.referenceCoverage, 1);
  assert.equal(insertion.gaps, 1);
  const deletion = alignSequences("ACGT", "ACGTT");
  assert.equal(deletion.queryCoverage, 1);
  assert.equal(deletion.referenceCoverage, 1);
  assert.equal(deletion.gaps, 1);
});
test("organism-specific workflows expose context gaps without claiming strain identity", () => {
  const hiv = runOrganismWorkflow({ organismGroup: "virus", sequence: "ACGT", referenceSequence: "ACGT" });
  assert.equal(hiv.workflowKey, "viral-reference-sequence-assessment");
  assert.ok(hiv.outputs.contextGaps.includes("strain or isolate context"));
  const tb = runOrganismWorkflow({ organismGroup: "bacterium", sequence: "ACGT", referenceSequence: "ACGT", isolate: "H37Rv", metadata: { assemblyAccession: "GCF_000195955.2" } });
  assert.equal(tb.workflowKey, "bacterial-isolate-sequence-assessment");
  assert.deepEqual(tb.outputs.contextGaps, []);
  const malaria = runOrganismWorkflow({ organismGroup: "protozoan", sequence: "ACGT", referenceSequence: "ACGT", strain: "3D7" });
  assert.ok(malaria.outputs.contextGaps.includes("life-stage context for stage-specific interpretation"));
  assert.match(malaria.outputs.identityInterpretation, /does not independently establish|requires curated/i);
});
test("the shared workflow resolves every supported non-viral organism class without class-specific defaults", () => {
  const cases = [
    ["archaeon", "archaeal-isolate-sequence-assessment"],
    ["fungus", "fungal-strain-sequence-assessment"],
    ["helminth", "helminth-stage-aware-sequence-assessment"],
  ];
  for (const [organismGroup, workflowKey] of cases) {
    const result = runOrganismWorkflow({
      organismGroup,
      sequence: "ACGT",
      referenceSequence: "ACGT",
      isolate: "reference-isolate",
      metadata: { lifeStage: "unspecified" },
    });
    assert.equal(result.workflowKey, workflowKey);
    assert.equal(result.status, "completed");
    assert.match(result.outputs.identityInterpretation, /does not independently establish|requires curated/i);
  }
});
test("oversized sequence is rejected safely", () => {
  assert.throws(() => alignSequences("A".repeat(5001), "A", "dna"), /bounded alignment limit/);
});

test("local protein alignment maps a target subsequence to construct coordinates", () => {
  const x = alignLocalProtein("MKWVTFISLL", "GGGMKWVTFISLLAAA");
  assert.equal(x.identity, 1);
  assert.equal(x.queryCoverage, 1);
  assert.equal(x.referenceStart, 4);
  assert.equal(x.referenceEnd, 13);
});
test("local protein alignment reports partial target coverage", () => {
  const x = alignLocalProtein("MKWVTFISLL", "MKWVAAA");
  assert.ok(x.queryCoverage < 1);
  assert.ok(x.queryCoverage > 0);
});
