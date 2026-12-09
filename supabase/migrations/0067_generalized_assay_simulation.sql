-- Generalized assay simulation provenance. Raw wet-lab values are retained unchanged.
alter table public.assay_results
  add column if not exists well_coordinate text,
  add column if not exists simulation_manifest jsonb,
  add column if not exists is_excluded boolean not null default false,
  add column if not exists exclusion_reason text;

alter table public.assay_results
  drop constraint if exists assay_results_provenance_type_check;

alter table public.assay_results
  add constraint assay_results_provenance_type_check
  check (provenance_type in (
    'measured_wet_lab',
    'simulated_tier1_literature',
    'simulated_tier2_qsar',
    'simulated_tier3_variant',
    'simulated_tier4_parametric',
    'predicted_evidence_backed',
    'simulated_parametric'
  ));

create index if not exists assay_results_experiment_well_idx
  on public.assay_results (organisation_id, experiment_id, well_coordinate);

create index if not exists assay_results_experiment_exclusion_idx
  on public.assay_results (organisation_id, experiment_id, is_excluded);

comment on column public.assay_results.well_coordinate is
  '96-well plate coordinate (A1-H12) linked to the saved experiment layout.';
comment on column public.assay_results.simulation_manifest is
  'Reproducibility manifest: equation, direction, potency and unit, Hill slope, asymptotes, CV, PRNG seed, evidence citations and calibration anchors.';
comment on column public.assay_results.is_excluded is
  'Non-destructive analysis mask. Excluded observations remain stored and raw values are not changed.';
comment on column public.assay_results.exclusion_reason is
  'Documented reason for excluding an observation from downstream analysis; does not alter the stored measurement.';
