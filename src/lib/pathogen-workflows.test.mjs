import test from "node:test";
import assert from "node:assert/strict";
import { buildPathogenWorkflowPlan, normaliseOrganismGroup } from "./pathogen-workflows.mjs";

const groups = ["virus", "bacterium", "archaeon", "fungus", "protozoan", "helminth"];

test("every supported organism class receives the same connected A/B/C research lifecycle", () => {
  for (const group of groups) {
    const plan = buildPathogenWorkflowPlan(group);
    assert.equal(plan.organismGroup, group);
    assert.deepEqual([...new Set(plan.stages.map(stage => stage.track))], ["A", "B", "C"]);
    assert.equal(plan.stages.length, 8);
    assert.ok(plan.stages.every(stage => stage.applicability === "applicable"));
  }
});

test("organism-specific analyses remain conditional until data and scientific context are assessed", () => {
  for (const group of groups) {
    const plan = buildPathogenWorkflowPlan(group);
    assert.ok(plan.analyses.length > 0);
    assert.ok(plan.analyses.every(analysis => analysis.applicability === "conditional"));
    assert.ok(plan.analyses.every(analysis => analysis.rationale.length > 0));
  }
});

test("workflow plan exposes multiple discovery modalities without forcing docking", () => {
  const plan = buildPathogenWorkflowPlan("protozoan");
  assert.ok(plan.modalities.some(modality => modality.key === "phenotypic"));
  assert.ok(plan.modalities.some(modality => modality.key === "vaccine"));
  assert.ok(plan.modalities.some(modality => modality.key === "diagnostic"));
  assert.equal(plan.modalities.find(modality => modality.key === "small_molecule").methods.includes("structure_based_screening"), true);
});

test("source domains are reported as declarations, not executable guarantees", () => {
  const plan = buildPathogenWorkflowPlan("bacterium", { supportedDomains: ["nucleotide", "protein"] });
  assert.deepEqual(plan.sourceDomains.declaredByProfile, ["nucleotide", "protein"]);
  assert.match(plan.sourceDomains.warning, /not proof/i);
});

test("automation policy preserves provenance and human scientific ratification", () => {
  const plan = buildPathogenWorkflowPlan("virus");
  assert.equal(plan.policy.automateRetrievalAndPreparation, true);
  assert.equal(plan.policy.preserveSourceProvenance, true);
  assert.equal(plan.policy.separatePredictedSimulatedAndMeasuredEvidence, true);
  assert.equal(plan.policy.requireHumanRatification, true);
});

test("unknown organism groups fall back to a general evidence-first template", () => {
  assert.equal(normaliseOrganismGroup("unknown-group"), "other");
  assert.equal(buildPathogenWorkflowPlan("unknown-group").organismGroup, "other");
});
