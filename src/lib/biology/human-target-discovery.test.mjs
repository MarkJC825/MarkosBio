import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDiseaseSearchTerms,
  buildHumanUniProtGeneQuery,
  isUniProtReviewed,
  mapUniProtEntriesToHumanTargets,
  scoreDiseaseConceptMatch
} from "./human-target-discovery.ts";

test("recognises UniProt's canonical entryType values", () => {
  assert.equal(isUniProtReviewed("UniProtKB reviewed (Swiss-Prot)"), true);
  assert.equal(isUniProtReviewed("UniProtKB unreviewed (TrEMBL)"), false);
  assert.equal(isUniProtReviewed("Swiss-Prot"), false);
  assert.equal(isUniProtReviewed(undefined), false);
});

test("falls back from organ-specific sickle nephropathy wording to the canonical disease term", () => {
  assert.deepEqual(
    buildDiseaseSearchTerms("Sickle cell disease-associated kidney disease (sickle cell nephropathy)"),
    ["Sickle cell disease-associated kidney disease (sickle cell nephropathy)", "Sickle cell disease-associated kidney disease", "Sickle cell disease"]
  );
});

test("scores exact and partial disease ontology name matches transparently", () => {
  assert.equal(scoreDiseaseConceptMatch("Sickle cell disease", "Sickle cell disease"), 100);
  assert.equal(scoreDiseaseConceptMatch("Sickle cell disease-associated kidney disease", "Sickle cell disease"), 36);
  assert.equal(scoreDiseaseConceptMatch("unrelated syndrome", "Sickle cell disease"), 0);
});

test("builds a human-only exact-gene UniProt query from source-backed associations", () => {
  const query = buildHumanUniProtGeneQuery([
    { ensemblId: "ENSG00000244734", geneSymbol: "HBB", geneName: "hemoglobin subunit beta", score: 0.91 },
    { ensemblId: "ENSG00000196565", geneSymbol: "HBA1", geneName: "hemoglobin subunit alpha 1", score: 0.72 },
    { ensemblId: "ENSG00000196565", geneSymbol: "HBB", geneName: "duplicate symbol", score: 0.5 }
  ]);
  assert.equal(query, "organism_id:9606 AND (gene_exact:HBB OR gene_exact:HBA1) AND (reviewed:true OR existence:1 OR existence:2)");
});

test("maps Open Targets gene associations to reviewed human UniProt entries", () => {
  const associations = [{
    ensemblId: "ENSG00000244734", geneSymbol: "HBB", geneName: "hemoglobin subunit beta", score: 0.91,
    datasourceScores: [{ id: "genetics_portal", score: 0.82 }, { id: "europepmc", score: 0.61 }]
  }];
  const sequence = "MVPQHKTAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFFESFGDLSTPDAVMGNPKVKAHGKKVLGAFSDGLAHLDNLKGTFATLSELHCDKLHVDPENFRLLGNVLVCVLAHHFGKEFTPPVQAAYQKVVAGVANALAHKYH";
  const entries = [
    { primaryAccession: "A0A000", entryType: "UniProtKB unreviewed (TrEMBL)", organism: { taxonId: 9606 }, genes: [{ geneName: { value: "HBB" } }], sequence: { value: sequence } },
    { primaryAccession: "P68871", entryType: "UniProtKB reviewed (Swiss-Prot)", proteinExistence: "1: Evidence at protein level", organism: { taxonId: 9606 }, proteinDescription: { recommendedName: { fullName: { value: "Hemoglobin subunit beta" } } }, genes: [{ geneName: { value: "HBB" } }], sequence: { value: sequence, length: sequence.length }, uniProtKBCrossReferences: [{ database: "PDB", id: "1A3N", properties: [{ key: "Method", value: "X-ray" }, { key: "Resolution", value: "1.8 A" }, { key: "Chains", value: "A=1-146" }] }] },
    { primaryAccession: "MOUSE1", entryType: "UniProtKB reviewed (Swiss-Prot)", organism: { taxonId: 10090 }, genes: [{ geneName: { value: "HBB" } }], sequence: { value: sequence } }
  ];
  const candidates = mapUniProtEntriesToHumanTargets(associations, entries, { id: "MONDO_0011382", name: "Sickle cell disease" });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].accession, "P68871");
  assert.equal(candidates[0].geneSymbol, "HBB");
  assert.equal(candidates[0].organism, "Homo sapiens");
  assert.equal(candidates[0].taxonId, "9606");
  assert.equal(candidates[0].reviewed, true);
  assert.equal(candidates[0].proteinExistence, "1: Evidence at protein level");
  assert.equal(candidates[0].diseaseAssociation.source, "Open Targets Platform 26.12");
  assert.deepEqual(candidates[0].diseaseAssociation.datasourceScores, associations[0].datasourceScores);
  assert.equal(candidates[0].pdbStructures[0].pdbId, "1A3N");
  assert.match(candidates[0].rationale, /not chain-validated or docking-ready/);
});

test("collapses identical protein accessions while preserving distinct HBA1 and HBA2 gene associations", () => {
  const sequence = "MVPQHKTAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFFESFGDLSTPDAVMGNPKVKAHGKKVLGAFSDGLAHLDNLKGTFATLSELHCDKLHVDPENFRLLGNVLVCVLAHHFGKEFTPPVQAAYQKVVAGVANALAHKYH";
  const entry = {
    primaryAccession: "P69905",
    entryType: "UniProtKB reviewed (Swiss-Prot)",
    organism: { taxonId: 9606 },
    genes: [{ geneName: { value: "HBA1" } }, { geneName: { value: "HBA2" } }],
    sequence: { value: sequence, length: sequence.length },
    proteinDescription: { recommendedName: { fullName: { value: "Hemoglobin subunit alpha" } } }
  };
  const candidates = mapUniProtEntriesToHumanTargets([
    { ensemblId: "ENSG00000206172", geneSymbol: "HBA1", geneName: "hemoglobin subunit alpha 1", score: 0.5682 },
    { ensemblId: "ENSG00000188536", geneSymbol: "HBA2", geneName: "hemoglobin subunit alpha 2", score: 0.5688 }
  ], [entry], { id: "MONDO_0011382", name: "Sickle cell disease" });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].accession, "P69905");
  assert.deepEqual(candidates[0].geneAssociations.map(x => x.geneSymbol).sort(), ["HBA1", "HBA2"]);
  assert.equal(candidates[0].geneAssociations.length, 2);
  assert.equal(candidates[0].associationScore, 0.5688);
});

test("does not fabricate a human target when no UniProt entry maps to the associated gene", () => {
  const candidates = mapUniProtEntriesToHumanTargets(
    [{ ensemblId: "ENSG000001", geneSymbol: "NOTREAL", geneName: "unmapped gene", score: 0.7 }],
    [],
    { id: "MONDO_1", name: "Test disease" }
  );
  assert.deepEqual(candidates, []);
});
