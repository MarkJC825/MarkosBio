import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveExperimentSeed,
  rankChEMBLBioactivityRecords,
  generateGeneralizedObservations,
} from "./simulation-engine.ts";

test("experiment seeds are deterministic and derived from distinct UUIDs", () => {
  const a = "20261209-0000-4000-8000-000000000001";
  const b = "2026120a-0000-4000-8000-000000000001";
  assert.equal(deriveExperimentSeed(a), deriveExperimentSeed(a));
  assert.notEqual(deriveExperimentSeed(a), deriveExperimentSeed(b));
  assert.throws(() => deriveExperimentSeed("not-a-uuid"), /valid experiment UUID/);
});

test("biochemical assays rank B / SINGLE PROTEIN and PROTEIN COMPLEX first", () => {
  const records = [
    { assay_type: "F", target_type: "CELL-LINE", standard_type: "IC50", standard_value: "100" },
    { assay_type: "B", target_type: "SINGLE PROTEIN", standard_type: "Ki", standard_value: "10" },
    { assay_type: "B", target_type: "PROTEIN COMPLEX", standard_type: "Kd", standard_value: "20" },
    { assay_type: "B", target_type: "ORGANISM", standard_type: "EC50", standard_value: "30" },
  ];
  const ranked = rankChEMBLBioactivityRecords(records, "biochemical_assay");
  assert.deepEqual(ranked.slice(0, 2).map(x => x.assayClass), ["biochemical_target", "biochemical_target"]);
  assert.equal(ranked[0].assayClassLabel, "Biochemical Target Assay");
  assert.ok(ranked.every(x => x.defaultCvPercent === 3));
});

test("cell-based assays rank F / CELL-LINE and ORGANISM first without disease assumptions", () => {
  const records = [
    { assay_type: "B", target_type: "SINGLE PROTEIN", standard_type: "IC50", standard_value: "12" },
    { assay_type: "F", target_type: "ORGANISM", standard_type: "EC50", standard_value: "18" },
    { assay_type: "F", target_type: "CELL-LINE", standard_type: "Ki", standard_value: "20" },
  ];
  const ranked = rankChEMBLBioactivityRecords(records, "cell_based_assay");
  assert.deepEqual(ranked.slice(0, 2).map(x => x.assayClass), ["functional_cell_organism", "functional_cell_organism"]);
  assert.equal(ranked[0].assayClassLabel, "Functional Cell/Organism Assay");
  assert.ok(ranked.every(x => x.defaultCvPercent === 6));
});

test("general assays retain valid potency entries and exclude empty pChEMBL values", () => {
  const records = [
    { assay_type: "B", target_type: "SINGLE PROTEIN", standard_type: "IC50", standard_value: "2" },
    { assay_type: "F", target_type: "ORGANISM", standard_type: "EC50", standard_value: "3" },
    { assay_type: "A", target_type: "ORGANISM", standard_type: "Ki", standard_value: "4" },
    { assay_type: "B", target_type: "SINGLE PROTEIN", standard_type: "Kd", standard_value: null, pchembl_value: "" },
  ];
  const ranked = rankChEMBLBioactivityRecords(records, "other_assay");
  assert.equal(ranked.length, 3);
  assert.ok(ranked.every(x => x.defaultCvPercent === 5));
  assert.ok(ranked.every(x => x.assayMatch));
});

test("simulation manifests preserve the configured seed and potency provenance", () => {
  const config = {
    model: "4pl_hill", direction: "inhibitory", scale: "normalized_0_100",
    potency: 0.015, potencyKind: "IC50", concentrationUnit: "µM", hillSlope: 1,
    top: 100, bottom: 0, cvPercent: 3, seed: 20261209,
    endpoint: "% inhibition", responseUnit: "% inhibition",
  };
  const assignments = [{ wellCoordinate: "A1", concentration: 0.01, concentrationUnit: "µM", replicate: 1 }];
  const first = generateGeneralizedObservations(assignments, config, "simulated_tier2_qsar");
  const second = generateGeneralizedObservations(assignments, config, "simulated_tier2_qsar");
  assert.equal(first[0].simulationManifest.seed, 20261209);
  assert.equal(first[0].simulationManifest.potency, 0.015);
  assert.equal(first[0].value, second[0].value);
});
