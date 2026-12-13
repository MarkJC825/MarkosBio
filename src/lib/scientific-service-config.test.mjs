import test from "node:test";
import assert from "node:assert/strict";
import { getChemistryServiceConfig } from "./scientific-service-config.ts";

test("uses the canonical CHEMINFORMATICS variables configured on Vercel", () => {
  assert.deepEqual(
    getChemistryServiceConfig({
      CHEMINFORMATICS_SERVICE_URL: "https://rdkit.example.test/",
      CHEMINFORMATICS_SERVICE_TOKEN: "rdkit-token",
    }),
    { url: "https://rdkit.example.test", token: "rdkit-token" },
  );
});

test("retains compatibility with legacy CHEMISTRY variable names", () => {
  assert.deepEqual(
    getChemistryServiceConfig({
      CHEMISTRY_SERVICE_URL: "https://legacy.example.test/",
      CHEMISTRY_SERVICE_TOKEN: "legacy-token",
    }),
    { url: "https://legacy.example.test", token: "legacy-token" },
  );
});

test("prefers canonical variables when both configurations are present", () => {
  assert.deepEqual(
    getChemistryServiceConfig({
      CHEMINFORMATICS_SERVICE_URL: "https://canonical.example.test",
      CHEMINFORMATICS_SERVICE_TOKEN: "canonical-token",
      CHEMISTRY_SERVICE_URL: "https://legacy.example.test",
      CHEMISTRY_SERVICE_TOKEN: "legacy-token",
    }),
    { url: "https://canonical.example.test", token: "canonical-token" },
  );
});

test("rejects incomplete service configuration", () => {
  assert.equal(getChemistryServiceConfig({ CHEMINFORMATICS_SERVICE_URL: "https://rdkit.example.test" }), null);
  assert.equal(getChemistryServiceConfig({ CHEMINFORMATICS_SERVICE_TOKEN: "token-only" }), null);
});
