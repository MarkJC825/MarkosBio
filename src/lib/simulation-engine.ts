export type SimulationProvenance =
  | "simulated_tier1_literature"
  | "simulated_tier2_qsar"
  | "simulated_tier3_variant"
  | "simulated_tier4_parametric";

export type ResponseDirection = "inhibitory" | "stimulatory";
export type SimulationModel = "4pl_hill" | "michaelis_menten_ki" | "one_site_binding";
export type ResponseScale = "normalized_0_100" | "calibrated_signal";

export interface GeneralizedSimulationConfig {
  model: SimulationModel;
  direction: ResponseDirection;
  scale: ResponseScale;
  potency: number;
  potencyKind: "IC50" | "EC50" | "Ki" | "Kd";
  concentrationUnit: string;
  hillSlope: number;
  top: number;
  bottom: number;
  cvPercent: number;
  seed: number;
  endpoint: string;
  responseUnit: string;
  substrateConcentration?: number;
  km?: number;
  signalAtZeroResponse?: number;
  signalAtMaxResponse?: number;
}

export interface SimulationAssignment {
  wellCoordinate: string;
  sampleId?: string;
  concentration: number;
  concentrationUnit: string;
  replicate: number;
  compoundId?: string | null;
  targetId?: string | null;
}

export interface SimulatedObservation extends SimulationAssignment {
  value: number;
  provenanceType: SimulationProvenance;
  simulationManifest: Record<string, unknown>;
}

export interface SimulationEvidence {
  source: string;
  sourceId: string;
  sourceUrl: string;
  endpoint: string;
  value: number;
  unit: string;
  relation?: string;
  citation?: string;
  targetName?: string;
  organism?: string;
}

const finite = (n: number): boolean => Number.isFinite(n);
const positive = (n: number): boolean => finite(n) && n > 0;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), Number.EPSILON);
  const v = Math.max(random(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function validate(config: GeneralizedSimulationConfig): void {
  if (!positive(config.potency) || !positive(config.hillSlope)) {
    throw new Error("Potency and Hill slope must be positive finite values.");
  }
  if (![config.top, config.bottom, config.cvPercent].every(finite)
    || config.top === config.bottom || config.cvPercent < 0 || config.cvPercent > 50) {
    throw new Error("Response bounds must differ and replicate CV must be between 0 and 50%.");
  }
  if (!Number.isInteger(config.seed)) throw new Error("The reproducibility seed must be an integer.");
  if (!config.endpoint.trim() || !config.responseUnit.trim() || !config.concentrationUnit.trim()) {
    throw new Error("Endpoint, response unit and concentration unit are required.");
  }
  if (config.model === "michaelis_menten_ki"
    && (!positive(config.substrateConcentration ?? NaN) || !positive(config.km ?? NaN))) {
    throw new Error("Cheng–Prusoff simulation requires positive substrate concentration and Km.");
  }
  if (config.scale === "calibrated_signal"
    && (![config.signalAtZeroResponse, config.signalAtMaxResponse].every((x) => finite(Number(x)))
      || config.signalAtZeroResponse === config.signalAtMaxResponse)) {
    throw new Error("Calibrated signal mode requires distinct numeric zero-response and maximum-response anchors.");
  }
}

function normalizedResponse(x: number, config: GeneralizedSimulationConfig): number {
  const endpoint = config.endpoint.toLowerCase().replace(/[\s_-]+/g, " ").trim();
  const percentInhibition = endpoint === "% inhibition" || endpoint === "percent inhibition";
  if (config.model === "one_site_binding") {
    const occupancy = x / (config.potency + x);
    const fraction = percentInhibition ? occupancy : config.direction === "stimulatory" ? occupancy : 1 - occupancy;
    return config.bottom + (config.top - config.bottom) * fraction;
  }

  const midpoint = config.model === "michaelis_menten_ki"
    ? config.potency * (1 + (config.substrateConcentration as number) / (config.km as number))
    : config.potency;

  // Endpoint semantics take precedence: percent inhibition rises with concentration; raw signal inhibition falls.
  const power = Math.pow(x / midpoint, config.hillSlope);
  const fraction = percentInhibition ? power / (1 + power) : config.direction === "inhibitory" ? 1 / (1 + power) : power / (1 + power);
  return config.bottom + (config.top - config.bottom) * fraction;
}

export function predictAssayResponse(concentration: number, config: GeneralizedSimulationConfig): number {
  validate(config);
  if (!positive(concentration)) throw new Error("Every simulated concentration must be positive.");
  const normalized = normalizedResponse(concentration, config);
  if (config.scale === "normalized_0_100") return Math.min(100, Math.max(0, normalized));
  const zero = config.signalAtZeroResponse as number;
  const maximum = config.signalAtMaxResponse as number;
  const fraction = (normalized - config.bottom) / (config.top - config.bottom);
  return Math.max(0, zero + fraction * (maximum - zero));
}

export function generateGeneralizedObservations(
  assignments: SimulationAssignment[],
  config: GeneralizedSimulationConfig,
  provenanceType: SimulationProvenance,
  evidence: SimulationEvidence[] = [],
): SimulatedObservation[] {
  validate(config);
  if (!assignments.length) throw new Error("No test wells were found in the selected experiment plate layout.");
  if (assignments.some((well) => !/^[A-H](?:[1-9]|1[0-2])$/.test(well.wellCoordinate))) {
    throw new Error("Every well coordinate must be a valid 96-well coordinate (A1–H12).");
  }
  if (assignments.some((well) => !positive(well.concentration) || well.concentrationUnit !== config.concentrationUnit)) {
    throw new Error("Every well needs a positive concentration expressed in the configured concentration unit.");
  }
  if (assignments.some((well) => !Number.isInteger(well.replicate) || well.replicate < 1)) {
    throw new Error("Replicate numbers must be positive integers.");
  }
  if (new Set(assignments.map((well) => well.wellCoordinate)).size !== assignments.length) {
    throw new Error("Duplicate well coordinates were found in the plate assignments.");
  }
  if (provenanceType === "simulated_tier1_literature" && !evidence.some((item) =>
    ["IC50", "EC50", "Ki", "Kd"].includes(item.endpoint) && positive(item.value) && item.relation === "=")) {
    throw new Error("Tier 1 requires an exact, positive public potency record (IC50, EC50, Ki or Kd).");
  }

  const random = mulberry32(config.seed);
  const manifestBase = {
    engine: "MARKOS BIO generalized assay simulation engine",
    engineVersion: "1.0.0",
    equation: config.model,
    directionality: config.direction,
    scale: config.scale,
    potencyKind: config.potencyKind,
    potency: config.potency,
    hillSlope: config.hillSlope,
    top: config.top,
    bottom: config.bottom,
    replicateCVPercent: config.cvPercent,
    prng: "Mulberry32",
    seed: config.seed,
    endpoint: config.endpoint,
    responseUnit: config.responseUnit,
    evidence,
    generatedAt: new Date().toISOString(),
    epistemicStatus: "simulated_not_measured",
  };

  return assignments.map((assignment) => {
    const mean = predictAssayResponse(assignment.concentration, config);
    const sigma = Math.sqrt(Math.pow(Math.abs(config.bottom) * config.cvPercent / 100, 2)
      + Math.pow(config.cvPercent * mean / 100, 2));
    const noisy = mean + (config.cvPercent === 0 ? 0 : gaussian(random) * sigma);
    const value = config.scale === "normalized_0_100"
      ? Math.min(100, Math.max(0, noisy))
      : Math.max(0, noisy);
    return {
      ...assignment,
      sampleId: assignment.sampleId || "SIM-" + assignment.wellCoordinate,
      value,
      provenanceType,
      simulationManifest: {
        ...manifestBase,
        wellCoordinate: assignment.wellCoordinate,
        concentration: assignment.concentration,
        concentrationUnit: assignment.concentrationUnit,
        predictedMean: mean,
        noiseSigma: sigma,
        calibratedSignalAnchors: config.scale === "calibrated_signal"
          ? { signalAtZeroResponse: config.signalAtZeroResponse, signalAtMaxResponse: config.signalAtMaxResponse }
          : null,
      },
    };
  });
}


export type ChEMBLAssayClass = "biochemical_target" | "functional_cell_organism" | "general";
export interface ChEMBLBioactivityRecord {
  assay_type?: string | null; target_type?: string | null; standard_type?: string | null;
  standard_value?: number | string | null; pchembl_value?: number | string | null;
  [key: string]: unknown;
}
export interface RankedChEMBLBioactivityRecord {
  record: ChEMBLBioactivityRecord; assayClass: ChEMBLAssayClass; assayClassLabel: string;
  assayMatch: boolean; rank: number; defaultCvPercent: number;
}
/** Disease-, compound- and organism-agnostic matching based on ChEMBL assay ontology codes. */
export function rankChEMBLBioactivityRecords(records: ChEMBLBioactivityRecord[], experimentType: string): RankedChEMBLBioactivityRecord[] {
  const type = String(experimentType || "").toLowerCase();
  const expected = type === "biochemical_assay" ? "biochemical_target" : type === "cell_based_assay" ? "functional_cell_organism" : "general";
  const cv = type === "biochemical_assay" ? 3 : type === "cell_based_assay" ? 6 : 5;
  const potencyTypes = new Set(["IC50", "EC50", "KI", "KD"]);
  return records.filter(record => {
    const value = Number(record.standard_value), pchembl = Number(record.pchembl_value);
    return potencyTypes.has(String(record.standard_type || "").toUpperCase())
      && ((Number.isFinite(value) && value > 0) || (record.pchembl_value !== null && record.pchembl_value !== undefined && String(record.pchembl_value).trim() !== "" && Number.isFinite(pchembl) && pchembl > 0));
  }).map(record => {
    const assay = String(record.assay_type || "").toUpperCase();
    const target = String(record.target_type || "").toUpperCase();
    const assayClass: ChEMBLAssayClass = assay === "B" && ["SINGLE PROTEIN", "PROTEIN COMPLEX"].includes(target)
      ? "biochemical_target"
      : assay === "F" && ["CELL-LINE", "ORGANISM"].includes(target)
        ? "functional_cell_organism" : "general";
    const assayMatch = expected === "general" || assayClass === expected;
    return { record, assayClass,
      assayClassLabel: assayClass === "biochemical_target" ? "Biochemical Target Assay"
        : assayClass === "functional_cell_organism" ? "Functional Cell/Organism Assay" : "General Bioactivity Assay",
      assayMatch, rank: assayMatch ? 0 : assayClass === "general" ? 1 : 2, defaultCvPercent: cv };
  }).sort((left,right) => left.rank-right.rank);
}
/** Stable per-experiment seed. UUID prefix is parsed as hexadecimal as specified by the design. */
export function deriveExperimentSeed(experimentId: string): number {
  const prefix = String(experimentId || "").replace(/-/g, "").slice(0, 6);
  const parsed = Number.parseInt(prefix, 16);
  if (!Number.isFinite(parsed)) throw new Error("A valid experiment UUID is required to derive a simulation seed.");
  return 20260000 + (parsed % 99999);
}
