-- Molecular standardisation history and immutable analysis provenance.
-- Apply after 0001_discovery_core.sql and 0002_tenant_integrity.sql.
create table if not exists public.molecular_analyses (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 compound_id uuid not null,
 submitted_smiles text not null,
 canonical_smiles text,
 canonical_isomeric_smiles text,
 inchi text,
 inchikey text,
 molecular_formula text,
 descriptors jsonb not null default '{}'::jsonb,
 standardisation_pipeline text not null,
 rdkit_version text not null,
 input_sha256 text not null,
 service_version text not null,
 analysis_status text not null check(analysis_status in ('completed','failed','review_required')),
 warnings jsonb not null default '[]'::jsonb,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 foreign key(compound_id,organisation_id) references public.compounds(id,organisation_id) on delete cascade
);
create index if not exists molecular_analyses_compound_idx on public.molecular_analyses(organisation_id,compound_id,created_at desc);
alter table public.molecular_analyses enable row level security;
create policy molecular_analyses_member_read on public.molecular_analyses for select using(public.is_org_member(organisation_id));
create policy molecular_analyses_researcher_insert on public.molecular_analyses for insert with check(public.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
