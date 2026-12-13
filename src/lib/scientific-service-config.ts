type ChemistryServiceEnvironment = {
  CHEMINFORMATICS_SERVICE_URL?: string;
  CHEMINFORMATICS_SERVICE_TOKEN?: string;
  CHEMISTRY_SERVICE_URL?: string;
  CHEMISTRY_SERVICE_TOKEN?: string;
};

/**
 * Resolve the single RDKit service configuration used by server-side routes.
 * CHEMINFORMATICS_* is the canonical Vercel configuration; CHEMISTRY_* remains
 * a compatibility alias for older deployments and the independent worker.
 */
export function getChemistryServiceConfig(env: ChemistryServiceEnvironment) {
  const url = (env.CHEMINFORMATICS_SERVICE_URL || env.CHEMISTRY_SERVICE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const token = (env.CHEMINFORMATICS_SERVICE_TOKEN || env.CHEMISTRY_SERVICE_TOKEN || "").trim();

  return url && token ? { url, token } : null;
}
