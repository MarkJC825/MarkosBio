import test from "node:test";
import assert from "node:assert/strict";
import { deriveClaimEvidenceStatus } from "./claim-evidence.ts";

test("claim becomes mixed when reviewed evidence supports and contradicts it",()=>{
 assert.equal(deriveClaimEvidenceStatus([
  {reviewer_status:"reviewed",evidence_direction:"supports"},
  {reviewer_status:"reviewed",evidence_direction:"contradicts"},
 ]),"mixed");
});
test("pending contradictory evidence does not alter reviewed claim status",()=>{
 assert.equal(deriveClaimEvidenceStatus([
  {reviewer_status:"reviewed",evidence_direction:"supports"},
  {reviewer_status:"pending",evidence_direction:"contradicts"},
 ]),"supported");
});
test("contextual and unassessed reviews do not manufacture support",()=>{
 assert.equal(deriveClaimEvidenceStatus([
  {reviewer_status:"reviewed",evidence_direction:"contextual"},
  {reviewer_status:"reviewed",evidence_direction:"not_assessed"},
 ]),"insufficient_evidence");
});
test("contradiction-only review is reported as contradicted",()=>{
 assert.equal(deriveClaimEvidenceStatus([
  {reviewer_status:"reviewed",evidence_direction:"contradicts"},
 ]),"contradicted");
});
