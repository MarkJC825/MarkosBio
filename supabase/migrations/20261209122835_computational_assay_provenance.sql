-- Explicit provenance for all assay observations. Existing raw observations remain unchanged.
alter table public.assay_results
  add column if not exists provenance_type text not null default 'measured_wet_lab',
  add column if not exists provenance_metadata jsonb not null default '{}'::jsonb;

update public.assay_results
set provenance_type = case
  when is_synthetic then 'simulated_parametric'
  when evidence_class = 'derived' then 'predicted_evidence_backed'
  else 'measured_wet_lab'
end
where provenance_metadata = '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='assay_results_provenance_type_check') then
    alter table public.assay_results add constraint assay_results_provenance_type_check
      check (provenance_type in ('measured_wet_lab','predicted_evidence_backed','simulated_parametric'));
  end if;
end $$;

create index if not exists assay_results_provenance_type_idx
  on public.assay_results (organisation_id, provenance_type, experiment_id);

comment on column public.assay_results.provenance_type is
  'Origin class: measured wet-lab, evidence-backed prediction, or parametric simulation.';
comment on column public.assay_results.provenance_metadata is
  'Evidence records, model/version, parameters, assumptions, seed, actor and source observation identifiers.';
