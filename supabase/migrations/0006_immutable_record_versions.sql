create table if not exists public.record_versions (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 entity_type text not null check (entity_type in ('programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results')),
 entity_id uuid not null,
 version_number integer not null check (version_number > 0),
 operation text not null check (operation in ('insert','update','delete')),
 snapshot jsonb not null,
 changed_by uuid null references auth.users(id) on delete set null,
 changed_at timestamptz not null default now(),
 unique (organisation_id,entity_type,entity_id,version_number)
);
create index if not exists record_versions_entity_history_idx on public.record_versions(organisation_id,entity_type,entity_id,version_number desc);
alter table public.record_versions enable row level security;
create policy record_versions_member_read on public.record_versions for select to authenticated using (exists(select 1 from public.organisation_memberships m where m.organisation_id=record_versions.organisation_id and m.user_id=(select auth.uid())));
create policy record_versions_no_client_insert on public.record_versions for insert to authenticated with check (false);
create policy record_versions_no_client_update on public.record_versions for update to authenticated using (false);
create policy record_versions_no_client_delete on public.record_versions for delete to authenticated using (false);

create or replace function private.capture_record_version()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare prior_row jsonb; current_row jsonb; organisation uuid; entity uuid; next_version integer; operation_name text:=lower(tg_op);
begin
 if tg_op='INSERT' then current_row:=to_jsonb(new); prior_row:=null;
 elsif tg_op='UPDATE' then current_row:=to_jsonb(new); prior_row:=to_jsonb(old);
 else current_row:=null; prior_row:=to_jsonb(old); end if;
 organisation:=coalesce((current_row->>'organisation_id')::uuid,(prior_row->>'organisation_id')::uuid);
 entity:=coalesce((current_row->>'id')::uuid,(prior_row->>'id')::uuid);
 perform pg_advisory_xact_lock(hashtextextended(organisation::text||':'||tg_table_name||':'||entity::text,0));
 select coalesce(max(v.version_number),0)+1 into next_version from public.record_versions v
 where v.organisation_id=organisation and v.entity_type=tg_table_name and v.entity_id=entity;
 insert into public.record_versions(organisation_id,entity_type,entity_id,version_number,operation,snapshot,changed_by)
 values(organisation,tg_table_name,entity,next_version,operation_name,coalesce(current_row,prior_row),auth.uid());
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function private.capture_record_version() from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['programmes','targets','compounds','evidence_sources','experiments','screening_jobs','candidate_assessments','assay_results'] loop
 execute format('drop trigger if exists capture_version_%I on public.%I',t,t);
 execute format('create trigger capture_version_%I after insert or update or delete on public.%I for each row execute function private.capture_record_version()',t,t);
 end loop;
end $$;
create index if not exists target_evidence_org_target_idx on public.target_evidence(organisation_id,target_id);
create index if not exists target_evidence_org_source_idx on public.target_evidence(organisation_id,evidence_source_id);
create index if not exists compound_evidence_org_compound_idx on public.compound_evidence(organisation_id,compound_id);
create index if not exists compound_evidence_org_source_idx on public.compound_evidence(organisation_id,evidence_source_id);
