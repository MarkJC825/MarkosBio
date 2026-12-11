-- Institutional countermeasure triage: antigen evidence, constructs, and ratified audit snapshots.
create extension if not exists pgcrypto with schema extensions;

alter table public.vaccine_research_records
  add column if not exists antigen_analysis jsonb not null default '{}'::jsonb,
  add column if not exists epitope_summary jsonb not null default '{}'::jsonb,
  add column if not exists manufacturability_profile jsonb not null default '{}'::jsonb,
  add column if not exists host_safety_assessment jsonb not null default '{}'::jsonb,
  add column if not exists conservation_assessment jsonb not null default '{}'::jsonb,
  add column if not exists structural_assessment jsonb not null default '{}'::jsonb,
  add column if not exists source_sequence text,
  add column if not exists source_sequence_sha256 text,
  add column if not exists review_status text not null default 'pending'
    check (review_status in ('pending','reviewed','rejected'));

create index if not exists vaccine_research_records_programme_created_idx
  on public.vaccine_research_records(organisation_id,programme_id,created_at desc);

-- The artifact registry already provides immutable checksum, provenance, and organisation scope.
-- Extend its category vocabulary for machine-generated gate snapshots.
alter table public.research_artifacts drop constraint if exists research_artifacts_category_check;
alter table public.research_artifacts add constraint research_artifacts_category_check
  check (research_category is null or research_category in
    ('literature','experimental_raw','computational_output','chemical_file','structural_file','protocol_sop','report','ratified_dossier'));

create index if not exists research_artifacts_ratified_gate_idx
  on public.research_artifacts(organisation_id,programme_id,created_at desc)
  where research_category='ratified_dossier';

create or replace function public.create_ratified_gate_dossier_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_snapshot jsonb;
  v_bytes bytea;
  v_checksum text;
  v_artifact_id uuid;
begin
  if new.status not in ('approved','held','rejected')
     or old.status is not distinct from new.status
     or new.decided_at is null then
    return new;
  end if;

  -- Avoid duplicate snapshots if an update repeats the same final decision.
  if exists (
    select 1 from public.research_artifacts a
    where a.organisation_id=new.organisation_id
      and a.programme_id=new.programme_id
      and a.research_category='ratified_dossier'
      and a.metadata->>'stage_gate_decision_id'=new.id::text
      and a.metadata->>'decision_status'=new.status
      and a.metadata->>'decided_at'=new.decided_at::text
  ) then
    return new;
  end if;

  v_snapshot := jsonb_build_object(
    'schema_version','ratified-dossier-snapshot-1.0',
    'snapshot_created_at',clock_timestamp(),
    'stage_gate_decision',to_jsonb(new),
    'programme',(select to_jsonb(p) from public.programmes p
      where p.id=new.programme_id and p.organisation_id=new.organisation_id),
    'pinned_record_versions',coalesce((
      select jsonb_agg(to_jsonb(rv) order by rv.changed_at,rv.id)
      from public.record_versions rv
      where rv.organisation_id=new.organisation_id
        and rv.id in (
          select value::uuid
          from jsonb_array_elements_text(
            coalesce(new.submitted_version_reference->'recordVersionIds','[]'::jsonb)
          )
        )
    ),'[]'::jsonb),
    'candidate_reference',new.submitted_version_reference->'compoundId',
    'decision_status',new.status,
    'decision_rationale',new.decision_rationale,
    'conditions',new.conditions,
    'gate_outcome',new.gate_outcome
  );
  v_bytes := convert_to(v_snapshot::text,'UTF8');
  v_checksum := encode(extensions.digest(v_bytes,'sha256'),'hex');
  v_artifact_id := gen_random_uuid();

  insert into public.research_artifacts(
    id,organisation_id,programme_id,artifact_type,label,description,
    checksum_sha256,provenance,metadata,created_by,research_category,
    verification_status,is_external_upload,original_filename,uploaded_mime_type
  ) values (
    v_artifact_id,new.organisation_id,new.programme_id,'candidate_report',
    'Ratified dossier snapshot · '||new.from_stage||' → '||new.to_stage,
    'Automatically generated immutable JSON snapshot of the stage-gate decision, programme context and pinned record versions.',
    v_checksum,
    jsonb_build_object('source','stage_gate_ratification_trigger','stage_gate_decision_id',new.id,
      'snapshot_schema','ratified-dossier-snapshot-1.0','hash_algorithm','SHA-256'),
    v_snapshot || jsonb_build_object('stage_gate_decision_id',new.id,'checksum_sha256',v_checksum),
    coalesce(new.ratified_by,new.reviewer_id,new.created_by),
    'ratified_dossier','approved',false,
    'ratified-dossier-'||new.id::text||'.json','application/json'
  );
  return new;
end;
$$;

drop trigger if exists trg_create_ratified_gate_dossier_snapshot on public.stage_gate_decisions;
create trigger trg_create_ratified_gate_dossier_snapshot
after update of status on public.stage_gate_decisions
for each row execute function public.create_ratified_gate_dossier_snapshot();

comment on function public.create_ratified_gate_dossier_snapshot() is
  'Creates an organisation-scoped SHA-256 checksummed research_artifacts snapshot when a stage gate reaches a final decision.';
