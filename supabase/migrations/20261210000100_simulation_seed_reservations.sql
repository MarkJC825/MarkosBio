-- Reserve one deterministic PRNG seed per organisation/programme/potency.
-- Observation rows intentionally repeat the same manifest seed across plate wells;
-- this reservation table enforces uniqueness at the simulation-run level instead.
create table if not exists public.simulation_seed_reservations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  programme_id uuid not null,
  experiment_id uuid not null,
  potency numeric not null check (potency > 0),
  seed integer not null,
  created_at timestamptz not null default now(),
  constraint simulation_seed_reservations_programme_seed_key
    unique (organisation_id, programme_id, potency, seed)
);

create index if not exists simulation_seed_reservations_experiment_idx
  on public.simulation_seed_reservations (organisation_id, programme_id, experiment_id);

alter table public.simulation_seed_reservations enable row level security;
