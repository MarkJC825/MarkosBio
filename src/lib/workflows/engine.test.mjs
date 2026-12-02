import test from "node:test";
import assert from "node:assert/strict";
import { evaluateWorkflowReadiness, validateWorkflowDefinition } from "./engine.mjs";

const definition = {
  schemaVersion: 1,
  steps: [
    { key: "sequence_acquisition", title: "Acquire sequence", discipline: "biological_intelligence", stepType: "research" },
    { key: "sequence_validation", title: "Validate sequence", discipline: "biological_intelligence", stepType: "computation", dependsOn: ["sequence_acquisition"], requires: ["sequence.submitted"] },
    { key: "mhc_prediction", title: "Predict MHC binding", discipline: "immunoinformatics", stepType: "computation", dependsOn: ["sequence_validation"], requires: ["sequence.validated","hla.alleles_selected"] },
    { key: "population_coverage", title: "Estimate population coverage", discipline: "immunoinformatics", stepType: "computation", dependsOn: ["mhc_prediction"], requires: ["epitopes.reviewed","population.hla_frequency_dataset_available"] },
    { key: "structure_analysis", title: "Analyse structure", discipline: "structural_bioinformatics", stepType: "computation", optionalWhen: "structure.analysis_requested" }
  ]
};

test("validates and topologically orders a dependency graph", () => {
  const result = validateWorkflowDefinition(definition);
  assert.equal(result.valid, true);
  assert.ok(result.order.indexOf("sequence_acquisition") < result.order.indexOf("sequence_validation"));
  assert.ok(result.order.indexOf("sequence_validation") < result.order.indexOf("mhc_prediction"));
  assert.ok(result.order.indexOf("mhc_prediction") < result.order.indexOf("population_coverage"));
  assert.equal(result.order.length, definition.steps.length);
});

test("blocks downstream steps when prerequisites are unknown", () => {
  const result = evaluateWorkflowReadiness(definition);
  assert.equal(result.steps[0].status, "available");
  assert.equal(result.steps[1].status, "blocked");
  assert.match(result.steps[1].blockedReasons[1], /not been established/);
  assert.equal(result.steps[2].status, "blocked");
  assert.equal(result.steps[3].status, "blocked");
  assert.equal(result.steps[4].status, "blocked");
  assert.match(result.steps[4].blockedReasons[0], /Applicability has not been established/);
});

test("unblocks downstream work only when explicit prerequisites are satisfied", () => {
  const result = evaluateWorkflowReadiness(definition, {
    facts: {
      "sequence.submitted": true, "sequence.validated": true, "hla.alleles_selected": true,
      "epitopes.reviewed": true, "population.hla_frequency_dataset_available": true,
      "structure.analysis_requested": false
    },
    stepStates: { sequence_acquisition: "completed", sequence_validation: "completed", mhc_prediction: "completed" }
  });
  assert.equal(result.steps[3].status, "available");
  assert.equal(result.steps[4].status, "not_applicable");
});

test("does not overwrite an active or reviewed persisted state", () => {
  const result = evaluateWorkflowReadiness(definition, { facts: { "sequence.submitted": true }, stepStates: { sequence_acquisition: "completed", sequence_validation: "in_progress" } });
  assert.equal(result.steps[1].status, "in_progress");
});

test("rejects unknown prerequisites and dependency cycles", () => {
  const missing = { schemaVersion: 1, steps: [{ key: "first_step", title: "First", discipline: "x", stepType: "research", dependsOn: ["missing_step"] }] };
  assert.equal(validateWorkflowDefinition(missing).valid, false);
  const cyclic = { schemaVersion: 1, steps: [
    { key: "first_step", title: "First", discipline: "x", stepType: "research", dependsOn: ["second_step"] },
    { key: "second_step", title: "Second", discipline: "x", stepType: "research", dependsOn: ["first_step"] }
  ] };
  assert.match(validateWorkflowDefinition(cyclic).errors[0], /cycle/);
});

test("rejects malformed persisted states", () => {
  const result = evaluateWorkflowReadiness(definition, { stepStates: { sequence_acquisition: "done" } });
  assert.equal(result.valid, false);
});

test("allows independent branches to be available concurrently", () => {
  const graph = { schemaVersion: 1, steps: [
    { key: "protein_sequence", title: "Protein sequence", discipline: "biology", stepType: "research" },
    { key: "compound_library", title: "Compound library", discipline: "cheminformatics", stepType: "research" },
    { key: "structure_prediction", title: "Structure prediction", discipline: "structural_bioinformatics", stepType: "computation", dependsOn: ["protein_sequence"] },
    { key: "descriptor_analysis", title: "Descriptor analysis", discipline: "cheminformatics", stepType: "computation", dependsOn: ["compound_library"] }
  ] };
  const result = evaluateWorkflowReadiness(graph, { stepStates: { protein_sequence: "completed", compound_library: "completed" } });
  assert.deepEqual(result.steps.map(step => step.status), ["completed","completed","available","available"]);
});

test("waived prerequisites require an audited reason at persistence boundary", () => {
  const graph = { schemaVersion: 1, steps: [
    { key: "upstream_step", title: "Upstream", discipline: "biology", stepType: "research" },
    { key: "downstream_step", title: "Downstream", discipline: "biology", stepType: "research", dependsOn: ["upstream_step"] }
  ] };
  const result = evaluateWorkflowReadiness(graph, { stepStates: { upstream_step: "waived" } });
  assert.equal(result.steps[1].status, "available");
});

test("recalculates persisted blocked and available states instead of rejecting or preserving stale readiness", () => {
  const result = evaluateWorkflowReadiness(definition, {
    facts: { "sequence.submitted": true },
    stepStates: { sequence_acquisition: "available", sequence_validation: "blocked" }
  });
  assert.equal(result.valid, true);
  assert.equal(result.steps[0].status, "available");
  assert.equal(result.steps[1].status, "blocked");
  assert.match(result.steps[1].blockedReasons[0], /Complete prerequisite step/);
});

test("recalculates a persisted blocked optional step when applicability is explicitly false", () => {
  const result = evaluateWorkflowReadiness(definition, {
    facts: { "structure.analysis_requested": false },
    stepStates: { structure_analysis: "blocked" }
  });
  assert.equal(result.valid, true);
  assert.equal(result.steps[4].status, "not_applicable");
});

test("does not treat an explicitly false required fact as satisfied", () => {
  const result = evaluateWorkflowReadiness(definition, {
    facts: { "sequence.submitted": false },
    stepStates: { sequence_acquisition: "completed" }
  });
  assert.equal(result.steps[1].status, "blocked");
  assert.match(result.steps[1].blockedReasons[0], /confirmed absent/);
});
