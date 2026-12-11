-- Correct the idempotency key: the previous index depended on metadata.decided_at,
-- which was not populated at the top level and therefore did not protect snapshots.
drop index if exists public.research_artifacts_ratified_gate_snapshot_uq;
create unique index research_artifacts_ratified_gate_snapshot_uq
  on public.research_artifacts (
    organisation_id,
    (metadata->>'stage_gate_decision_id')
  )
  where research_category='ratified_dossier'
    and metadata ? 'stage_gate_decision_id';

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
begin
  if new.status not in ('approved','held','rejected')
     or old.status is not distinct from new.status
     or new.decided_at is null then
    return new;
  end if;

  v_snapshot := jsonb_build_object(
    'schema_version','ratified-dossier-snapshot-1.2',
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
    'decided_at',new.decided_at,
    'decision_rationale',new.decision_rationale,
    'conditions',new.conditions,
    'gate_outcome',new.gate_outcome
  );
  v_bytes := convert_to(v_snapshot::text,'UTF8');
  v_checksum := encode(extensions.digest(v_bytes,'sha256'),'hex');

  insert into public.research_artifacts(
    organisation_id,programme_id,artifact_type,label,description,
    checksum_sha256,file_size_bytes,mime_type,provenance,metadata,created_by,
    research_category,verification_status,is_external_upload,original_filename,uploaded_mime_type
  ) values (
    new.organisation_id,new.programme_id,'candidate_report',
    'Ratified dossier snapshot · '||new.from_stage||' → '||new.to_stage,
    'Immutable JSON snapshot generated atomically with the final stage-gate decision.',
    v_checksum,octet_length(v_bytes),'application/json',
    jsonb_build_object('source','stage_gate_ratification_trigger',
      'stage_gate_decision_id',new.id,'snapshot_schema','ratified-dossier-snapshot-1.2',
      'hash_algorithm','SHA-256','checksum_scope','canonical snapshot JSON before checksum field'),
    v_snapshot || jsonb_build_object('stage_gate_decision_id',new.id,'checksum_sha256',v_checksum),
    coalesce(new.ratified_by,new.reviewer_id,new.created_by),
    'ratified_dossier','approved',false,
    'ratified-dossier-'||new.id::text||'.json','application/json'
  )
  on conflict (organisation_id,( (metadata->>'stage_gate_decision_id') ))
  where research_category='ratified_dossier' and metadata ? 'stage_gate_decision_id'
  do nothing;

  return new;
end;
$$;

comment on function public.create_ratified_gate_dossier_snapshot() is
  'Atomically creates at most one organisation-scoped SHA-256 JSON snapshot per final stage-gate decision. Unique decision key prevents concurrent duplicates.';
