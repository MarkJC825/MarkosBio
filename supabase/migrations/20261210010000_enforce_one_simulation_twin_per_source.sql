-- Enforce one canonical sandbox twin per live source experiment.
-- This prevents double-click/concurrent-request races from creating twins.
create unique index if not exists experiments_one_simulation_twin_per_source
on public.experiments (organisation_id, (sample_manifest ->> 'simulationTwinOf'))
where sample_manifest ->> 'simulationTwin' = 'true'
  and nullif(sample_manifest ->> 'simulationTwinOf', '') is not null;
