-- Reusable evidence-review workflow for human disease and genetic-disorder research.
-- This pathway deliberately excludes pathogen-only sequence, strain and antigen stages.
WITH template AS (
  SELECT
    'human_disease_evidence_review'::text AS workflow_key,
    'human_disease_research'::text AS discipline,
    'Human disease evidence review'::text AS title,
    'Structure a human-disease research question, retrieve and assess literature, extract evidence, synthesise uncertainty and prepare a reviewed research output.'::text AS objective,
    'A reusable clinical and translational evidence pathway for inherited disorders and other human diseases. It does not imply patient-level data access, clinical validation or automated systematic-review completion.'::text AS description,
    $definition$
    {
      "schemaVersion": 1,
      "steps": [
        {"key":"frame_research_question","title":"Frame the human-disease research question and population","discipline":"human_disease_research","stepType":"research","requires":["question.falsifiable","population.defined","outcomes.defined","scope.limitations_recorded"]},
        {"key":"retrieve_literature","title":"Retrieve literature and register search provenance","discipline":"evidence_review","stepType":"research","dependsOn":["frame_research_question"],"requires":["search.sources_defined","search.strategy_versioned","search.date_recorded"]},
        {"key":"screen_evidence","title":"Screen records against prespecified eligibility criteria","discipline":"evidence_review","stepType":"research","dependsOn":["retrieve_literature"],"requires":["screening.criteria_prespecified","screening.decisions_recorded","screening.exclusions_documented"]},
        {"key":"extract_evidence","title":"Extract study-level findings and evidence provenance","discipline":"evidence_review","stepType":"research","dependsOn":["screen_evidence"],"requires":["extraction.schema_versioned","study.design_captured","population_and_genotype_captured","effect_estimates_and_uncertainty_captured"]},
        {"key":"assess_evidence_quality","title":"Assess risk of bias, applicability and certainty","discipline":"evidence_review","stepType":"review","dependsOn":["extract_evidence"],"requires":["risk_of_bias.assessed","applicability.assessed","certainty.rationale_recorded","conflicts_and_missingness_recorded"]},
        {"key":"synthesise_and_report","title":"S synthesise findings, contradictions and research gaps","discipline":"human_disease_research","stepType":"research","dependsOn":["assess_evidence_quality"],"requires":["synthesis.supporting_and_contradicting_evidence","limitations.recorded","research_gaps.prioritised","reviewer.assigned"]}
      ]
    }
    $definition$::jsonb AS definition
)
INSERT INTO public.scientific_workflow_templates (
  workflow_key,version,discipline,title,objective,description,definition,
  definition_sha256,status,published_at
)
SELECT workflow_key,1,discipline,title,objective,description,definition,
  encode(extensions.digest(convert_to(definition::text,'UTF8'),'sha256'),'hex'),
  'published',now()
FROM template
ON CONFLICT (workflow_key,version) DO NOTHING;
