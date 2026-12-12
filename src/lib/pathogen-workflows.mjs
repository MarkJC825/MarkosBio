/**
 * Pathogen-agnostic research workflow templates.
 *
 * This module describes workflow applicability, not executable scientific capability.
 * A workflow becomes executable only when its adapter, inputs, provenance and tests exist.
 * @typedef {"virus"|"bacterium"|"archaeon"|"fungus"|"protozoan"|"helminth"|"other"} OrganismGroup
 * @typedef {"applicable"|"conditional"|"not_applicable"|"manual_input_required"} Applicability
 */

/** Shared research lifecycle used by every organism class. */
export const CORE_RESEARCH_STAGES = Object.freeze([
  { key: "organism_context", track: "A", title: "Resolve organism and investigation", purpose: "Canonical taxonomy, strain or isolate, disease context, host, specimen and research question.", automation: "taxonomy_resolution", alwaysPresent: true },
  { key: "biological_evidence", track: "A", title: "Build biological evidence", purpose: "Retrieve relevant genomes, genes, proteins, pathways, structures and literature according to the organism and question.", automation: "evidence_retrieval", alwaysPresent: true },
  { key: "target_assessment", track: "A", title: "Assess biological targets", purpose: "Evaluate target relevance, conservation, host selectivity, essentiality or other evidence appropriate to the target class.", automation: "target_assessment", alwaysPresent: true },
  { key: "countermeasure_strategy", track: "B", title: "Select countermeasure strategy", purpose: "Choose a modality supported by the biological question: small molecule, repurposing, vaccine, biologic, diagnostic or phenotypic approach.", automation: "modality_selection", alwaysPresent: true },
  { key: "candidate_prioritisation", track: "B", title: "Prioritise candidate interventions", purpose: "Run only the analyses appropriate to the modality and available evidence; retain uncertainty and provenance.", automation: "candidate_prioritisation", alwaysPresent: true },
  { key: "experimental_validation", track: "B", title: "Plan experimental validation", purpose: "Generate fit-for-purpose protocols, controls, readouts and analysis plans. Experimental execution and observations must be real.", automation: "experiment_planning", alwaysPresent: true },
  { key: "evidence_decision", track: "C", title: "Review evidence and decide", purpose: "Assemble candidate-specific evidence, limitations, provenance and review-ready decisions.", automation: "dossier_assembly", alwaysPresent: true },
  { key: "ratification_reporting", track: "C", title: "Ratify and report", purpose: "Human review, immutable snapshot, audit trail and report export.", automation: "report_generation", alwaysPresent: true }
]);

/**
 * Organism-aware analysis families. Conditional means the system must inspect
 * the investigation, target and evidence before recommending execution.
 */
const ANALYSIS_FAMILIES = Object.freeze({
  virus: [
    ["viral_genomics", "Viral genome and variation analysis", "conditional", "Requires a suitable viral genome or sequence dataset."],
    ["viral_proteins", "Viral protein and replication biology", "conditional", "Requires annotated coding regions or protein sequences."],
    ["antigen_assessment", "Antigen and immunoinformatics assessment", "conditional", "Requires an antigen or epitope-focused research objective."],
    ["host_interaction", "Host interaction and selectivity analysis", "conditional", "Requires relevant host references and interaction evidence."]
  ],
  bacterium: [
    ["comparative_genomics", "Comparative and pangenome analysis", "conditional", "Requires suitable assemblies or genome collections."],
    ["amr_analysis", "Antimicrobial resistance analysis", "conditional", "Requires sequence data and a validated organism-appropriate AMR method."],
    ["virulence_analysis", "Virulence and pathogenicity analysis", "conditional", "Requires suitable reference databases and organism-specific thresholds."],
    ["essentiality_pathways", "Essential genes and pathway analysis", "conditional", "Requires suitable functional or comparative evidence."]
  ],
  archaeon: [
    ["comparative_genomics", "Comparative genome analysis", "conditional", "Requires suitable archaeal genome assemblies."],
    ["pathway_analysis", "Metabolic pathway and enzyme analysis", "conditional", "Requires annotated genes or pathway evidence."],
    ["protein_targeting", "Protein and structural target assessment", "conditional", "Requires relevant protein sequences or structures."]
  ],
  fungus: [
    ["fungal_genomics", "Fungal genome and comparative analysis", "conditional", "Requires suitable fungal genome assemblies."],
    ["antifungal_susceptibility", "Antifungal susceptibility and resistance analysis", "conditional", "Requires susceptibility data or a validated resistance method."],
    ["virulence_analysis", "Virulence and host-interaction analysis", "conditional", "Requires relevant host and fungal evidence."],
    ["essentiality_pathways", "Essential genes and pathway analysis", "conditional", "Requires functional or comparative evidence."]
  ],
  protozoan: [
    ["life_stage_biology", "Life-stage and lifecycle analysis", "conditional", "Requires species- and stage-specific biological context."],
    ["comparative_genomics", "Comparative genomics and variation", "conditional", "Requires suitable genome or isolate datasets."],
    ["metabolic_pathways", "Metabolic pathway and enzyme analysis", "conditional", "Requires sufficiently annotated genes or pathways."],
    ["antigen_assessment", "Antigen and host-interaction assessment", "conditional", "Requires a defined antigen, host or immune research question."]
  ],
  helminth: [
    ["life_stage_biology", "Life-stage and lifecycle analysis", "conditional", "Requires species- and stage-specific biological context."],
    ["secretome_analysis", "Secretome and host-interaction analysis", "conditional", "Requires relevant stage-specific protein evidence."],
    ["antigen_assessment", "Antigen and immunological target assessment", "conditional", "Requires a defined host or immune research question."],
    ["metabolic_pathways", "Metabolic pathway and enzyme analysis", "conditional", "Requires sufficiently annotated genes or pathways."]
  ],
  other: [
    ["general_sequence_analysis", "General sequence and biological evidence analysis", "conditional", "Requires a resolved taxon and suitable source data."],
    ["target_assessment", "Target and pathway assessment", "conditional", "Requires a defined biological target or pathway."]
  ]
});

const MODALITIES = Object.freeze([
  { key: "small_molecule", label: "Small-molecule discovery", methods: ["structure_based_screening", "ligand_based_screening", "phenotypic_screening"] },
  { key: "repurposing", label: "Drug repurposing", methods: ["known_drug_evidence", "target_compatibility", "structure_or_phenotype_screening"] },
  { key: "vaccine", label: "Vaccine and immunoinformatics", methods: ["antigen_prioritisation", "epitope_analysis", "population_coverage"] },
  { key: "biologic", label: "Biologics and peptides", methods: ["sequence_design", "binding_or_functional_assessment"] },
  { key: "diagnostic", label: "Diagnostics and biomarkers", methods: ["biomarker_evidence", "assay_design", "analytical_validation"] },
  { key: "phenotypic", label: "Phenotypic intervention discovery", methods: ["phenotypic_assay", "activity_profile", "mechanism_follow_up"] }
]);

/** @param {unknown} value @returns {OrganismGroup} */
export function normaliseOrganismGroup(value) {
  const supported = ["virus", "bacterium", "archaeon", "fungus", "protozoan", "helminth"];
  return supported.includes(String(value)) ? /** @type {OrganismGroup} */ (String(value)) : "other";
}

/**
 * @param {unknown} organismGroup
 * @param {{supportedDomains?:string[], objective?:string, targetType?:string, modality?:string}} [context]
 */
export function buildPathogenWorkflowPlan(organismGroup, context = {}) {
  const group = normaliseOrganismGroup(organismGroup);
  const analyses = (ANALYSIS_FAMILIES[group] ?? ANALYSIS_FAMILIES.other).map(([key, title, applicability, rationale]) => ({
    key, title, applicability, rationale,
    executionState: "not_started"
  }));
  const supportedDomains = Array.isArray(context.supportedDomains) ? context.supportedDomains : [];
  return {
    schemaVersion: 1,
    organismGroup: group,
    objective: context.objective ?? "general_research",
    targetType: context.targetType ?? "not_selected",
    modality: context.modality ?? "not_selected",
    stages: CORE_RESEARCH_STAGES.map(stage => ({ ...stage, applicability: "applicable" })),
    analyses,
    modalities: MODALITIES,
    sourceDomains: {
      declaredByProfile: supportedDomains,
      configured: supportedDomains.length > 0,
      warning: "A declared source domain is not proof that a downstream scientific analysis is implemented or validated."
    },
    policy: {
      automateRetrievalAndPreparation: true,
      requireInputAndQualityChecks: true,
      preserveSourceProvenance: true,
      separatePredictedSimulatedAndMeasuredEvidence: true,
      requireHumanRatification: true
    }
  };
}
