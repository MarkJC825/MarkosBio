import test from "node:test";
import assert from "node:assert/strict";
import { classifyEvidenceRecords, summarizeEvidenceRelevance, tokenizeEvidenceText } from "./evidence-relevance.mjs";

const context = {
  description: "Investigate sickle cell disease-associated kidney injury and progression to chronic kidney disease.",
  domainKey: "human_disease",
  populationContext: "Children and adults living with sickle cell disease",
  biologicalContext: "Sickle cell disease-associated renal complications, haemolysis, sickling, renal microvascular injury and albuminuria",
};

test("tokenizer removes common words and normalizes punctuation", () => {
  assert.deepEqual(tokenizeEvidenceText("Sickle-cell disease, in children!"), ["sickle-cell", "children"]);
});

test("classifies direct human disease evidence as direct", () => {
  const [record] = classifyEvidenceRecords([{
    title: "Sickle Cell Disease and Kidney Injury in Children",
    abstract: "This human clinical study examines renal complications, albuminuria and kidney injury among children living with sickle cell disease.",
  }], context);
  assert.equal(record.relevance, "direct");
  assert.ok(record.relevanceReasons.some(reason => reason.includes("condition")));
});

test("keeps animal-model records out of direct human evidence", () => {
  const [record] = classifyEvidenceRecords([{
    title: "Changes in LEAP2 Concentration in Dogs with Chronic Kidney Disease",
    abstract: "A canine study measured renal biomarkers in dogs with chronic kidney disease and healthy controls.",
  }], context);
  assert.notEqual(record.relevance, "direct");
});

test("classifies unrelated records as not relevant", () => {
  const [record] = classifyEvidenceRecords([{
    title: "Prevalence of benign prostatic hyperplasia in adult men",
    abstract: "This retrospective clinical study assessed urinary symptoms and treatment patterns in a regional hospital.",
  }], context);
  assert.equal(record.relevance, "not_relevant");
});

test("preserves incomplete metadata as uncertain rather than silently excluding it", () => {
  const [record] = classifyEvidenceRecords([{ title: "Sickle cell disease and renal outcomes", abstract: "" }], context);
  assert.equal(record.relevance, "uncertain");
});

test("reports mutually exclusive relevance totals", () => {
  const records = classifyEvidenceRecords([
    { title: "Sickle cell disease and kidney injury in humans", abstract: "Clinical study of sickle cell disease and renal complications in patients." },
    { title: "A completely unrelated topic", abstract: "An unrelated subject with no matching disease or biological concepts." },
  ], context);
  assert.deepEqual(summarizeEvidenceRelevance(records), { direct: 1, indirect: 0, uncertain: 0, not_relevant: 1 });
});
