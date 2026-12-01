-- Idempotent scenario identifiers for repeatable Phase 5 initialization.
alter table public.programmes add column if not exists scenario_key text;
create unique index if not exists programmes_org_scenario_key_uidx
  on public.programmes(organisation_id, scenario_key) where scenario_key is not null;
alter table public.disease_investigations add column if not exists scenario_key text;
create unique index if not exists disease_investigations_org_scenario_key_uidx
  on public.disease_investigations(organisation_id, scenario_key) where scenario_key is not null;
