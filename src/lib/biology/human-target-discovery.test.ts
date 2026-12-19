import test from "node:test";
import assert from "node:assert/strict";
import { isUniProtReviewed, mapUniProtEntriesToHumanTargets } from "./human-target-discovery";

test("recognises the canonical UniProtKB reviewed entryType value", () => {
  assert.equal(isUniProtReviewed({ entryType: "UniProtKB reviewed (Swiss-Prot)" }), true);
  assert.equal(isUniProtReviewed({ entryType: "Swiss-Prot" }), false);
  assert.equal(isUniProtReviewed({ entryType: "UniProtKB unreviewed (TrEMBL)" }), false);
});

test("deduplicates shared UniProt accessions while retaining every gene association", () => {
  const associations = [
    { ensemblId: "ENSG00000206172", geneSymbol: "HBA1", geneName: "Hemoglobin subunit alpha 1", score: 0.56 },
    { ensemblId: "ENSG00000188536", geneSymbol: "HBA2", geneName: "Hemoglobin subunit alpha 2", score: 0.57 },
  ];
  const entries = [{
    primaryAccession: "P69905",
    entryType: "UniProtKB reviewed (Swiss-Prot)",
    organism: { taxonId: 9606, scientificName: "Homo sapiens" },
    genes: [{ geneName: { value: "HBA1" } }, { geneName: { value: "HBA2" } }],
    sequence: { value: "VLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHFDLSHGSAQVKGHGKKVADALTNAVAHVDDMPNALSALSDLHAHKLRVDPVNFKLLSHCLLVTLAAHLPAEFTPAVHASLDKFLASVSTVLTSKYR" , length: 142 },
    proteinDescription: { recommendedName: { fullName: { value: "Hemoglobin subunit alpha" } } },
    uniProtKBCrossReferences: [{ database: "PDB", id: "2W72" }]
  }];
  const candidates = mapUniProtEntriesToHumanTargets(associations, entries, { id: "MONDO_0011382", name: "sickle cell disease" });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].accession, "P69905");
  assert.equal(candidates[0].reviewed, true);
  assert.deepEqual(candidates[0].geneAssociations.map((x: { geneSymbol: string }) => x.geneSymbol).sort(), ["HBA1", "HBA2"]);
  assert.equal(candidates[0].pdbStructures.length, 1);
  assert.deepEqual(candidates[0].validatedStructures, []);
});
