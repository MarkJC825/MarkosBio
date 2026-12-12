import test from "node:test";
import assert from "node:assert/strict";
import { alignSequences, runOrganismWorkflow } from "./sequence-intelligence.ts";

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
test("oversized sequence is rejected safely", () => {
  assert.throws(() => alignSequences("A".repeat(5001), "A", "dna"), /bounded alignment limit/);
});
