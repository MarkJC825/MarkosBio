-- Correct optional cross-tenant references: retain tenant key on deletion.
alter table public.compounds drop constraint compounds_programme_id_organisation_id_fkey;
alter table public.compounds add constraint compounds_programme_org_fk foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict;
alter table public.evidence_sources drop constraint evidence_sources_programme_id_organisation_id_fkey;
alter table public.evidence_sources add constraint evidence_sources_programme_org_fk foreign key (programme_id,organisation_id) references public.programmes(id,organisation_id) on delete restrict;
alter table public.experiment_runs drop constraint experiment_runs_target_id_organisation_id_fkey;
alter table public.experiment_runs add constraint experiment_runs_target_org_fk foreign key (target_id,organisation_id) references public.targets(id,organisation_id) on delete restrict;
alter table public.experiment_runs drop constraint experiment_runs_compound_id_organisation_id_fkey;
alter table public.experiment_runs add constraint experiment_runs_compound_org_fk foreign key (compound_id,organisation_id) references public.compounds(id,organisation_id) on delete restrict;

create or replace function public.create_organisation_for_current_user(organisation_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  new_org_id uuid;
  base_slug text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if length(trim(organisation_name)) < 2 or length(trim(organisation_name)) > 120 then
    raise exception 'Invalid organisation name';
  end if;
  base_slug := trim(both '-' from regexp_replace(lower(trim(organisation_name)), '[^a-z0-9]+', '-', 'g'));
  if base_slug = '' then base_slug := 'workspace'; end if;
  insert into public.organisations(name,slug)
  values (trim(organisation_name), left(base_slug,80) || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,8))
  returning id into new_org_id;
  insert into public.organisation_memberships(organisation_id,user_id,role)
  values (new_org_id,current_user_id,'owner');
  insert into public.audit_events(organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (new_org_id,current_user_id,'organisation.created','organisation',new_org_id,jsonb_build_object('name',trim(organisation_name)));
  return new_org_id;
end;
$$;
revoke all on function public.create_organisation_for_current_user(text) from public;
grant execute on function public.create_organisation_for_current_user(text) to authenticated;
