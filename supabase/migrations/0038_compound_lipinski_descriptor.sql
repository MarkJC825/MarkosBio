alter table public.compounds
  add column if not exists lipinski_rule_of_five text;
comment on column public.compounds.lipinski_rule_of_five is
  'RDKit-derived Rule of Five assessment with explicit violation count; heuristic only, not a predictor of bioavailability.';