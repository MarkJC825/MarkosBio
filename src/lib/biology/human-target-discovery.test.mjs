import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../../app/api/targets/discover-human/route.ts";

const sequence = "MVPQHKTAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFFESFGDLSTPDAVMGNPKVKAHGKKVLGAFSDGLAHLDNLKGTFATLSELHCDKLHVDPENFRLLGNVLVCVLAHHFGKEFTPPVQAAYQKVVAGVANALAHKYH";

function jsonResponse(payload) {
  return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
}

test("discovers disease-associated human genes and maps them to reviewed UniProt sequences", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.includes("api.2612.platform.opentargets.org")) {
      const query = String(calls.at(-1).body?.query ?? "");
      if (query.includes("SearchDisease")) {
        return jsonResponse({ data: { search: { hits: [{ id: "MONDO_0011382", entity: "disease", name: "Sickle cell disease", description: "Inherited haemoglobin disorder" }] } } });
      }
      return jsonResponse({ data: { disease: { id: "MONDO_0011382", name: "Sickle cell disease", associatedTargets: { count: 1, rows: [{ score: 0.91, target: { id: "ENSG00000244734", approvedSymbol: "HBB", approvedName: "hemoglobin subunit beta" } }] } } } });
    }
    if (url.includes("rest.uniprot.org/uniprotkb/search")) {
      return jsonResponse({ results: [{ primaryAccession: "P68871", entryType: "Swiss-Prot", proteinDescription: { recommendedName: { fullName: { value: "Hemoglobin subunit beta" } } }, genes: [{ geneName: { value: "HBB" } }], sequence: { value: sequence, length: sequence.length }, uniProtKBCrossReferences: [{ database: "PDB", id: "1A3N", properties: [{ key: "Method", value: "X-ray" }, { key: "Resolution", value: "1.8 A" }, { key: "Chains", value: "A=1-146" }] }] }] });
    }
    throw new Error("Unexpected fetch: " + url);
  };

  try {
    const response = await POST(new Request("https://markos.test/api/targets/discover-human", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ diseaseName: "Sickle cell disease-associated kidney disease" })
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.resolvedDisease.id, "MONDO_0011382");
    assert.equal(result.suggestedTargets.length, 1);
    assert.equal(result.suggestedTargets[0].geneSymbol, "HBB");
    assert.equal(result.suggestedTargets[0].organism, "Homo sapiens");
    assert.equal(result.suggestedTargets[0].taxonId, "9606");
    assert.equal(result.suggestedTargets[0].diseaseAssociation.source, "Open Targets Platform 26.12");
    assert.equal(result.suggestedTargets[0].diseaseAssociation.score, 0.91);
    assert.equal(result.suggestedTargets[0].accession, "P68871");
    assert.equal(result.suggestedTargets[0].sequence, sequence);
    assert.ok(calls.some(call => call.url.includes("api.2612.platform.opentargets.org")));
    assert.ok(calls.some(call => call.url.includes("rest.uniprot.org")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not invent targets when Open Targets cannot resolve the disease concept", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({ data: { search: { hits: [] } } });
  try {
    const response = await POST(new Request("https://markos.test/api/targets/discover-human", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ diseaseName: "unmapped experimental syndrome" })
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.resolvedDisease, null);
    assert.deepEqual(result.suggestedTargets, []);
    assert.match(result.message, /did not resolve/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
