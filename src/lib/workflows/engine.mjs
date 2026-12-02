/**
 * Deterministic, side-effect-free workflow prerequisite evaluator.
 * Evaluates explicit facts and persisted states only; never executes engines or infers science.
 * @typedef {"research"|"computation"|"experiment"|"review"|"decision"|"external_analysis"} StepType
 * @typedef {"not_applicable"|"blocked"|"available"|"in_progress"|"queued"|"running"|"review_required"|"completed"|"failed"|"waived"} StepStatus
 * @typedef {{key:string,title:string,discipline:string,stepType:StepType,dependsOn?:string[],requires?:string[],optionalWhen?:string}} WorkflowStep
 * @typedef {{schemaVersion:number,steps:WorkflowStep[]}} WorkflowDefinition
 */
const STEP_TYPES = new Set(["research","computation","experiment","review","decision","external_analysis"]);
const PERSISTED_STATES = new Set(["blocked","available","in_progress","queued","running","review_required","completed","failed","waived","not_applicable"]);
const DERIVED_STATES = new Set(["blocked","available"]);

/** @param {WorkflowDefinition} definition */
export function validateWorkflowDefinition(definition) {
  const errors = [];
  if (!definition || typeof definition !== "object") return { valid: false, errors: ["Workflow definition must be an object."] };
  if (definition.schemaVersion !== 1) errors.push("Unsupported workflow definition schemaVersion.");
  if (!Array.isArray(definition.steps) || !definition.steps.length) return { valid: false, errors: [...errors, "Workflow definition must contain at least one step."] };
  const byKey = new Map();
  for (const [index, step] of definition.steps.entries()) {
    if (!step || typeof step !== "object") { errors.push(`Step at index ${index} must be an object.`); continue; }
    if (typeof step.key !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(step.key)) { errors.push(`Step at index ${index} has an invalid key.`); continue; }
    if (byKey.has(step.key)) errors.push(`Duplicate step key: ${step.key}.`); else byKey.set(step.key, step);
    if (typeof step.title !== "string" || !step.title.trim()) errors.push(`Step ${step.key} requires a title.`);
    if (typeof step.discipline !== "string" || !step.discipline.trim()) errors.push(`Step ${step.key} requires a discipline.`);
    if (!STEP_TYPES.has(step.stepType)) errors.push(`Step ${step.key} has an unsupported stepType.`);
    for (const field of ["dependsOn","requires"]) if (step[field] !== undefined && (!Array.isArray(step[field]) || step[field].some(value => typeof value !== "string" || !value.trim()))) errors.push(`Step ${step.key} has an invalid ${field} list.`);
    if (step.optionalWhen !== undefined && (typeof step.optionalWhen !== "string" || !step.optionalWhen.trim())) errors.push(`Step ${step.key} has an invalid optionalWhen fact key.`);
  }
  for (const step of byKey.values()) for (const dependency of step.dependsOn ?? []) {
    if (!byKey.has(dependency)) errors.push(`Step ${step.key} depends on unknown step ${dependency}.`);
    if (dependency === step.key) errors.push(`Step ${step.key} cannot depend on itself.`);
  }
  if (errors.length) return { valid: false, errors };
  const indegree = new Map([...byKey.keys()].map(key => [key, 0]));
  const outgoing = new Map([...byKey.keys()].map(key => [key, []]));
  for (const step of byKey.values()) for (const dependency of step.dependsOn ?? []) {
    indegree.set(step.key, indegree.get(step.key) + 1);
    outgoing.get(dependency).push(step.key);
  }
  const ready = [...byKey.keys()].filter(key => indegree.get(key) === 0), order = [];
  while (ready.length) {
    const key = ready.shift(); order.push(key);
    for (const next of outgoing.get(key)) { indegree.set(next, indegree.get(next) - 1); if (indegree.get(next) === 0) ready.push(next); }
  }
  if (order.length !== byKey.size) return { valid: false, errors: ["Workflow definition contains a dependency cycle."] };
  return { valid: true, errors: [], order };
}

/** @param {WorkflowDefinition} definition @param {{facts?:Record<string,boolean>,stepStates?:Record<string,StepStatus>}} context */
export function evaluateWorkflowReadiness(definition, context = {}) {
  const validation = validateWorkflowDefinition(definition);
  if (!validation.valid) return { valid: false, errors: validation.errors, steps: [] };
  const facts = context.facts ?? {}, persisted = context.stepStates ?? {};
  const definitions = new Map(definition.steps.map(step => [step.key, step]));
  const evaluated = new Map(), results = [];
  for (const key of validation.order) {
    const step = definitions.get(key), prior = persisted[key];
    if (prior !== undefined && !PERSISTED_STATES.has(prior)) return { valid: false, errors: [`Step ${key} has an unsupported persisted state.`], steps: [] };
    if (step.optionalWhen) {
      if (facts[step.optionalWhen] === false) {
        const result = { key, status: "not_applicable", blockedReasons: [] }; evaluated.set(key,result); results.push(result); continue;
      }
      if (facts[step.optionalWhen] !== true) {
        const result = { key, status: "blocked", blockedReasons: [`Applicability has not been established: ${step.optionalWhen}.`] }; evaluated.set(key,result); results.push(result); continue;
      }
    }
    const blockedReasons = [];
    for (const dependency of step.dependsOn ?? []) {
      const dependencyState = evaluated.get(dependency)?.status ?? persisted[dependency];
      if (!["completed","waived","not_applicable"].includes(dependencyState)) blockedReasons.push(`Complete prerequisite step: ${dependency}.`);
    }
    for (const requirement of step.requires ?? []) if (facts[requirement] !== true) blockedReasons.push(facts[requirement] === false ? `Required input is confirmed absent: ${requirement}.` : `Required input has not been established: ${requirement}.`);
    const status = prior && !DERIVED_STATES.has(prior) && ["in_progress","queued","running","review_required","completed","failed","waived"].includes(prior) ? prior : blockedReasons.length ? "blocked" : "available";
    const result = { key, status, blockedReasons: status === "blocked" ? blockedReasons : [] };
    evaluated.set(key,result); results.push(result);
  }
  return { valid: true, errors: [], steps: results };
}
