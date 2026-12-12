import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildDossierPdfBytes } from "./dossier-pdf.ts";

test("candidate dossier PDF bytes contain a valid PDF header, xref and trailer",()=>{
 const bytes=buildDossierPdfBytes({title:"Candidate dossier",subtitle:"Immutable fixture",sections:[
  {heading:"Candidate identity",lines:["Candidate ID: fixture-candidate","Target: fixture-target"]},
  {heading:"Evidence",lines:["Screening provenance: simulated_not_measured","Decision: approved"]},
 ]});
 const pdf=new TextDecoder().decode(bytes);
 assert.ok(pdf.startsWith("%PDF-1.4"));
 assert.ok(pdf.includes("xref\n"));
 assert.ok(pdf.includes("trailer\n"));
 assert.ok(pdf.endsWith("%%EOF"));
 const start=Number(pdf.match(/startxref\n(\d+)/)?.[1]);
 assert.equal(pdf.slice(start,start+4),"xref");
 assert.match(pdf,/\/Type \/Catalog/);
 assert.match(pdf,/Candidate dossier/);
});

test("candidate-specific snapshot exports are deterministic for the same pinned snapshot",()=>{
 const snapshot={schema_version:"candidate-ratified-dossier-3.0",candidate:{id:"candidate-a"},stage_gate_decision:{id:"gate-a",status:"approved"},pinned_record_versions:[{id:"version-a",version_number:4}]};
 const sections=[{heading:"Ratified snapshot",lines:[JSON.stringify(snapshot)]}];
 const one=buildDossierPdfBytes({title:"Ratified candidate dossier",subtitle:"candidate-a",sections});
 const two=buildDossierPdfBytes({title:"Ratified candidate dossier",subtitle:"candidate-a",sections});
 assert.deepEqual(one,two);
 assert.equal(createHash("sha256").update(one).digest("hex"),createHash("sha256").update(two).digest("hex"));
 assert.match(new TextDecoder().decode(one),/candidate-a/);
});
