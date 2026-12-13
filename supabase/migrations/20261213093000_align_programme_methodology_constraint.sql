-- Keep programme methodology constraints aligned with the research pathways exposed by the application.
ALTER TABLE public.programmes
  DROP CONSTRAINT IF EXISTS programmes_research_methodology_check;

ALTER TABLE public.programmes
  ADD CONSTRAINT programmes_research_methodology_check
  CHECK (
    research_methodology IS NULL
    OR research_methodology = ANY (ARRAY[
      'literature_investigation',
      'human_disease_research',
      'infectious_disease_research',
      'computational_drug_discovery',
      'experimental_drug_discovery',
      'vaccine_immunoinformatics',
      'natural_product_investigation',
      'combined_computational_experimental'
    ]::text[])
  );
