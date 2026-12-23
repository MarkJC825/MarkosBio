import test from "node:test";
import assert from "node:assert/strict";
import {
  assessTargetStructureCompatibility,
  extractPdbSeqres,
  isEligibleAutomatedReceptorCoverage,
} from "./target-structure-compatibility.ts";

const alphabet = "ACDEFGHIKLMNPQRSTVWY";
const target = Array.from({ length: 140 }, (_, index) => alphabet[index % alphabet.length]).join("");
const threeToOne = Object.fromEntries([
  ["ALA","A"],["CYS","C"],["ASP","D"],["GLU","E"],["PHE","F"],
  ["GLY","G"],["HIS","H"],["ILE","I"],["LYS","K"],["LEU","L"],
  ["MET","M"],["ASN","N"],["PRO","P"],["GLN","Q"],["ARG","R"],
  ["SER","S"],["THR","T"],["VAL","V"],["TRP","W"],["TYR","Y"],
].map(([three, one]) => [one, three]));

function pdbSeqres(sequence, chain = "A") {
  const codes = [...sequence].map((residue) => threeToOne[residue]);
  return Array.from({ length: Math.ceil(codes.length / 13) }, (_, index) => {
    const chunk = codes.slice(index * 13, (index + 1) * 13);
    return "SEQRES " + String(index + 1).padStart(3, " ") + " " + chain + " " + String(codes.length).padStart(4, " ") + "  " + chunk.join(" ");
  }).join("\n");
}

test("extracts the requested chain polymer sequence from SEQRES", () => {
  const pdb = pdbSeqres(target, "A") + "\n" + pdbSeqres(target.slice(10, 90), "B");
  assert.equal(extractPdbSeqres(pdb, "A"), target);
  assert.equal(extractPdbSeqres(pdb, "B"), target.slice(10, 90));
  assert.equal(extractPdbSeqres(pdb, "C"), "");
});

test("accepts an exact contiguous construct segment", () => {
  const result = assessTargetStructureCompatibility(target, target.slice(20, 120));
  assert.equal(result.status, "compatible");
  assert.equal(result.compatible, true);
  assert.equal(result.identity_percent, 100);
  assert.equal(result.structure_coverage_percent, 100);
  assert.equal(result.target_sequence_coverage_percent, 71.43);
});

test("reports low full-target coverage for a short exact peptide fragment", () => {
  const result = assessTargetStructureCompatibility(target, target.slice(10, 20));
  assert.equal(result.status, "compatible");
  assert.equal(result.structure_coverage_percent, 100);
  assert.equal(result.target_sequence_coverage_percent, 7.14);
});

test("rejects sequence substitutions rather than silently merging variants", () => {
  const variant = [...target];
  variant[58] = variant[58] === "R" ? "C" : "R";
  variant[107] = variant[107] === "N" ? "S" : "N";
  const result = assessTargetStructureCompatibility(target, variant.join(""));
  assert.equal(result.status, "mismatch");
  assert.equal(result.compatible, false);
  assert.ok(result.substitutions.length >= 1);
});

test("returns unresolved when the selected chain has no polymer sequence", () => {
  const result = assessTargetStructureCompatibility(target, "");
  assert.equal(result.status, "unresolved");
  assert.equal(result.compatible, false);
});

test("rejects a construct with an internal insertion/deletion", () => {
  const altered = target.slice(0, 65) + target.slice(66);
  const result = assessTargetStructureCompatibility(target, altered);
  assert.equal(result.status, "mismatch");
  assert.equal(result.compatible, false);
});


test("blocks very short exact fragments from automated whole-target receptor preparation", () => {
  assert.equal(isEligibleAutomatedReceptorCoverage(4.82), false);
  assert.equal(isEligibleAutomatedReceptorCoverage(7.14), false);
  assert.equal(isEligibleAutomatedReceptorCoverage(19.99), false);
  assert.equal(isEligibleAutomatedReceptorCoverage(20), true);
  assert.equal(isEligibleAutomatedReceptorCoverage(45.9), true);
  assert.equal(isEligibleAutomatedReceptorCoverage(Number.NaN), false);
});
