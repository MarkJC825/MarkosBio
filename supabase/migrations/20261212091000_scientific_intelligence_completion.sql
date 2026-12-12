-- Scientific intelligence completion: immutable source payloads, claim-level evidence, and executable workflow runs.
alter table public.external_source_records
  add column if not exists raw_source_payload jsonb,
  add column if not exists source_payload_content_type text,
  add column if not exists source_release text,
  add column if not exists transformation_version text,
  add column if not exists transformation_history jsonb not null default '[]'::jsonb,
  add column if not exists source_retrieved_at timestamptz,
  add column if not exists raw_payload_retention_status text not null default 'not_backfilled'
    check (raw_payload_retention_status in ('preserved','not_available','not_backfilled','redacted'));

-- Existing rows cannot be retroactively represented as raw source payloads.
update public.external_source_records
set raw_payload_retention_status = 'not_available'
where raw_source_payload is null and raw_payload_retention_status = 'not_backfilled';

create table if not exists public.biological_claims (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  organism_context_id uuid,
  claim_text text not null check (length(trim(claim_text)) between 12 and 4000),
  claim_type text not null check (claim_type in ('identity','mechanism','pathogenicity','host_range','drug_susceptibility','vaccine_response','diagnostic','epidemiology','other')),
  status text not null default 'draft' check (status in ('draft','under_review','supported','contradicted','mixed','insufficient_evidence')),
  reviewer_status text not null default 'pending' check (reviewer_status in ('pending','in_review','reviewed','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,organisation_id),
  foreign key(organism_context_id,organisation_id) references public.organism_contexts(id,organisation_id) on delete set null (organism_context_id)
);
create index if not exists biological_claims_org_status_idx on public.biological_claims(organisation_id,status,created_at desc);
alter table public.biological_claims enable row level security;
create policy biological_claims_member_read on public.biological_claims for select to authenticated using (private.is_org_member(organisation_id));
create policy biological_claims_member_insert on public.biological_claims for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy biological_claims_member_update on public.biological_claims for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy biological_claims_member_delete on public.biological_claims for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.biological_claims to authenticated;

create table if not exists public.biological_claim_evidence (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  claim_id uuid not null,
  external_source_record_id uuid not null,
  evidence_direction text not null check (evidence_direction in ('supports','contradicts','contextual','not_assessed')),
  evidence_strength text not null default 'unassessed' check (evidence_strength in ('high','moderate','low','unassessed')),
  rationale text not null check (length(trim(rationale)) between 10 and 4000),
  cited_excerpt text,
  assessment_method text not null default 'human_review',
  reviewer_status text not null default 'pending' check (reviewer_status in ('pending','in_review','reviewed','rejected')),
  assessed_by uuid references auth.users(id) on delete set null,
  assessed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(claim_id,organisation_id) references public.biological_claims(id,organisation_id) on delete cascade,
  foreign key(external_source_record_id,organisation_id) references public.external_source_records(id,organisation_id) on delete cascade
);
create index if not exists biological_claim_evidence_claim_idx on public.biological_claim_evidence(organisation_id,claim_id,created_at desc);
alter table public.biological_claim_evidence enable row level security;
create policy biological_claim_evidence_member_read on public.biological_claim_evidence for select to authenticated using (private.is_org_member(organisation_id));
create policy biological_claim_evidence_member_insert on public.biological_claim_evidence for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy biological_claim_evidence_member_update on public.biological_claim_evidence for update to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher'])) with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
create policy biological_claim_evidence_member_delete on public.biological_claim_evidence for delete to authenticated using (private.has_org_role(organisation_id,array['owner','admin','principal_investigator']));
grant select,insert,update,delete on public.biological_claim_evidence to authenticated;

create table if not exists public.organism_workflow_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  organism_context_id uuid,
  workflow_key text not null,
  workflow_version text not null,
  organism_group text not null,
  input_manifest jsonb not null,
  output_manifest jsonb not null default '{}'::jsonb,
  status text not null check (status in ('completed','blocked','failed')),
  limitations text[] not null default '{}',
  executed_by uuid references auth.users(id) on delete set null,
  executed_at timestamptz not null default now(),
  foreign key(organism_context_id,organisation_id) references public.organism_contexts(id,organisation_id) on delete set null (organism_context_id)
);
create index if not exists organism_workflow_runs_org_time_idx on public.organism_workflow_runs(organisation_id,executed_at desc);
alter table public.organism_workflow_runs enable row level security;
create policy organism_workflow_runs_member_read on public.organism_workflow_runs for select to authenticated using (private.is_org_member(organisation_id));
create policy organism_workflow_runs_member_insert on public.organism_workflow_runs for insert to authenticated with check (private.has_org_role(organisation_id,array['owner','admin','principal_investigator','researcher']));
grant select,insert on public.organism_workflow_runs to authenticated;

-- Raw payloads are retained only for new retrievals. Legacy normalized records are deliberately not relabelled as raw.
