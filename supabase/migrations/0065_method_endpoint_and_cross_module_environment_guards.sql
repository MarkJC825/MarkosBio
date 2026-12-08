-- Complete method links and enforce workspace isolation across all programme-scoped tables.
alter table public.experiments add column if not exists assay_method_version_id uuid;
alter table public.assay_results add column if not exists assay_method_version_id uuid;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='experiments_assay_method_version_fk') then
  alter table public.experiments add constraint experiments_assay_method_version_fk foreign key(assay_method_version_id) references public.assay_method_versions(id) on delete set null;
 end if;
 if not exists(select 1 from pg_constraint where conname='assay_results_assay_method_version_fk') then
  alter table public.assay_results add constraint assay_results_assay_method_version_fk foreign key(assay_method_version_id) references public.assay_method_versions(id) on delete set null;
 end if;
end $$;

create or replace function private.enforce_assay_method_endpoint()
returns trigger language plpgsql set search_path=''
as $$ declare method_id uuid; definitions jsonb; matched boolean;
begin
 select e.assay_method_version_id into method_id from public.experiments e where e.id=new.experiment_id and e.organisation_id=new.organisation_id;
 if method_id is null then new.assay_method_version_id:=null; return new; end if;
 select m.endpoint_definitions into definitions from public.assay_method_versions m where m.id=method_id and m.organisation_id=new.organisation_id;
 if definitions is null then raise exception 'Linked assay method version is unavailable'; end if;
 select exists(select 1 from jsonb_array_elements(definitions) item where lower(coalesce(item->>'key',''))=lower(coalesce(new.endpoint_key,new.endpoint)) or lower(coalesce(item->>'label',''))=lower(new.endpoint)) into matched;
 if not matched then raise exception 'Endpoint "%" is not defined by the experiment assay method version',new.endpoint; end if;
 new.assay_method_version_id:=method_id;
 return new;
end $$;
drop trigger if exists assay_method_endpoint_guard on public.assay_results;
create trigger assay_method_endpoint_guard before insert or update of experiment_id,endpoint,endpoint_key on public.assay_results for each row execute function private.enforce_assay_method_endpoint();
revoke all on function private.enforce_assay_method_endpoint() from public,anon,authenticated;

-- Restrictive programme scoping is layered on top of existing tenant and role policies.
do $$
declare r record;
begin
 for r in
  select distinct c.table_name
  from information_schema.columns c
  join information_schema.columns o on o.table_schema=c.table_schema and o.table_name=c.table_name and o.column_name='organisation_id'
  join pg_class pc on pc.relname=c.table_name
  join pg_namespace pn on pn.oid=pc.relnamespace and pn.nspname='public'
  where c.table_schema='public' and c.column_name='programme_id'
    and pc.relrowsecurity
    and c.table_name not in('programmes','experiments','assay_results','dose_response_curves','programme_research_tracks','assay_method_versions','assay_observation_reviews','assay_analysis_runs','assay_publication_exports')
 loop
  execute format('drop policy if exists workspace_programme_environment_guard on public.%I',r.table_name);
  execute format('create policy workspace_programme_environment_guard on public.%I as restrictive for all to authenticated using(programme_id is null or private.programme_in_active_environment(organisation_id,programme_id)) with check(programme_id is null or private.programme_in_active_environment(organisation_id,programme_id))',r.table_name);
 end loop;
end $$;

-- Evidence and audit records inherit the environment from their programme snapshot.
alter table public.record_versions add column if not exists workspace_mode text not null default 'live';
update public.record_versions rv set workspace_mode=coalesce(
 rv.snapshot->>'workspace_mode',
 (select p.workspace_mode from public.programmes p where p.id=nullif(rv.snapshot->>'programme_id','')::uuid),
 'live'
);
drop policy if exists record_versions_environment_guard on public.record_versions;
create policy record_versions_environment_guard on public.record_versions as restrictive for all to authenticated using(workspace_mode=private.active_workspace_environment(organisation_id)) with check(workspace_mode=private.active_workspace_environment(organisation_id));
