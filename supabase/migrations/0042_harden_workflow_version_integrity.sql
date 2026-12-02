-- 0042: tighten workflow identity, immutability and same-instance references.
-- Kept separate from 0041 so the foundation can be reviewed in small steps.

-- Pin the referenced template identity, not just its UUID.
alter table public.scientific_workflow_templates
  add constraint scientific_workflow_templates_id_key_version_unique
  unique (id,workflow_key,version);

alter table public.scientific_workflow_instances
  drop constraint if exists scientific_workflow_instances_template_id_fkey,
  drop constraint if exists scientific_workflow_instances_project_id_template_key_templ_key;

alter table public.scientific_workflow_instances
  add constraint scientific_workflow_instances_template_version_fk
  foreign key (template_id,template_key,template_version)
  references public.scientific_workflow_templates(id,workflow_key,version)
  on delete restrict;

-- An event's step must belong to the same workflow instance named by the event.
alter table public.scientific_workflow_steps
  add constraint scientific_workflow_steps_id_org_instance_unique
  unique (id,organisation_id,workflow_instance_id);

alter table public.scientific_workflow_events
  drop constraint if exists scientific_workflow_events_workflow_step_id_organisation_id_fkey;

alter table public.scientific_workflow_events
  add constraint scientific_workflow_events_step_same_instance_fk
  foreign key (workflow_step_id,organisation_id,workflow_instance_id)
  references public.scientific_workflow_steps(id,organisation_id,workflow_instance_id)
  on delete cascade;

-- Published template versions are immutable. The only permitted mutation of a
-- published template is a status transition to deprecated. New science requires
-- a new template version rather than editing a published definition.
create or replace function public.guard_scientific_workflow_template_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Published or deprecated workflow template versions cannot be deleted';
    end if;
    return old;
  end if;

  if old.status in ('published','deprecated') then
    if old.status = 'published'
       and new.status = 'deprecated'
       and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then
      return new;
    end if;
    raise exception 'Published workflow template versions are immutable; create a new version';
  end if;
  return new;
end;
$$;

create trigger scientific_workflow_templates_immutable
  before update or delete on public.scientific_workflow_templates
  for each row execute function public.guard_scientific_workflow_template_version();

-- Workflow event rows are authoritative audit history. Do not permit direct
-- client inserts: state transitions must be written atomically by a trusted
-- server-side workflow transition function. service_role bypasses RLS.
drop policy if exists scientific_workflow_events_researcher_insert on public.scientific_workflow_events;
revoke insert, update, delete on public.scientific_workflow_events from authenticated;

comment on constraint scientific_workflow_instances_template_version_fk
  on public.scientific_workflow_instances is
  'An instance pins an exact workflow template ID, key and version.';
comment on constraint scientific_workflow_events_step_same_instance_fk
  on public.scientific_workflow_events is
  'A step event must refer to a step belonging to the same workflow instance.';
