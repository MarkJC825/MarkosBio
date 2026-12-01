-- 0036: private object storage for durable scientific engine outputs.
insert into storage.buckets(id, name, public, file_size_limit)
values ('scientific-artifacts','scientific-artifacts',false,52428800)
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit;

create or replace function private.storage_object_organisation_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_segment text;
begin
  v_segment := pg_catalog.split_part(p_name, '/', 1);
  if v_segment !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_segment::uuid;
end;
$$;

drop policy if exists scientific_artifacts_member_read on storage.objects;
create policy scientific_artifacts_member_read on storage.objects
for select to authenticated
using (
  bucket_id = 'scientific-artifacts'
  and private.is_org_member(private.storage_object_organisation_id(name))
);

drop policy if exists scientific_artifacts_researcher_insert on storage.objects;
create policy scientific_artifacts_researcher_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'scientific-artifacts'
  and private.has_org_role(
    private.storage_object_organisation_id(name),
    array['owner','admin','principal_investigator','researcher']
  )
);

drop policy if exists scientific_artifacts_researcher_update on storage.objects;
create policy scientific_artifacts_researcher_update on storage.objects
for update to authenticated
using (
  bucket_id = 'scientific-artifacts'
  and private.has_org_role(
    private.storage_object_organisation_id(name),
    array['owner','admin','principal_investigator','researcher']
  )
)
with check (
  bucket_id = 'scientific-artifacts'
  and private.has_org_role(
    private.storage_object_organisation_id(name),
    array['owner','admin','principal_investigator','researcher']
  )
);

drop policy if exists scientific_artifacts_admin_delete on storage.objects;
create policy scientific_artifacts_admin_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'scientific-artifacts'
  and private.has_org_role(
    private.storage_object_organisation_id(name),
    array['owner','admin','principal_investigator']
  )
);

comment on function private.storage_object_organisation_id(text) is
  'Extracts the organisation UUID from the first segment of a private scientific-artifact object path; malformed paths return NULL.';
