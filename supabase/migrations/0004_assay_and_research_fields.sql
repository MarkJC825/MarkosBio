alter table public.evidence_sources
  add column if not exists programme_id uuid null references public.programmes(id) on delete set null;
alter table public.experiments
  add column if not exists result_summary text null;
create index if not exists evidence_sources_org_programme_idx
  on public.evidence_sources (organisation_id, programme_id);
comment on column public.experiments.result_summary is
  'Researcher-entered observation summary. This field does not imply validation or interpretation.';

alter table public.assay_results
  add column if not exists programme_id uuid null references public.programmes(id) on delete set null,
  add column if not exists compound_id uuid null references public.compounds(id) on delete set null,
  add column if not exists target_id uuid null references public.targets(id) on delete set null,
  add column if not exists sample_id text null,
  add column if not exists replicate_number integer null check (replicate_number is null or replicate_number > 0),
  add column if not exists replicate_type text null check (replicate_type is null or replicate_type in ('biological','technical')),
  add column if not exists control_role text not null default 'test_sample' check (control_role in ('test_sample','positive_control','negative_control','vehicle_control','blank')),
  add column if not exists assay_conditions jsonb not null default '{}'::jsonb,
  add column if not exists interpretation text null,
  add column if not exists evidence_class text not null default 'observed' check (evidence_class in ('observed','derived'));
create index if not exists assay_results_org_experiment_idx on public.assay_results(organisation_id,experiment_id);
create index if not exists assay_results_org_compound_idx on public.assay_results(organisation_id,compound_id);
