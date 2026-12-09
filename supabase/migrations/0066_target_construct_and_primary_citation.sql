-- Atomic, organisation-scoped attachment of a fetched primary citation to a target.
-- Additive only: existing targets and literature records are preserved.
alter table public.targets
  add column if not exists variant_construct text;

create or replace function public.attach_target_primary_citation(
  p_target_id uuid,
  p_title text,
  p_authors text default null,
  p_journal text default null,
  p_publication_year integer default null,
  p_doi text default null,
  p_pmid text default null,
  p_source_url text default null,
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, private
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
  v_literature_id uuid;
  v_doi text := nullif(lower(trim(coalesce(p_doi,''))), '');
  v_pmid text := nullif(trim(coalesce(p_pmid,'')), '');
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select organisation_id into v_org
    from public.targets where id = p_target_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Target not found in an authorised organisation';
  end if;
  if nullif(trim(coalesce(p_title,'')), '') is null then
    raise exception 'Citation title is required';
  end if;
  if v_doi is null and v_pmid is null then
    raise exception 'A DOI or PubMed ID is required for deduplication';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || coalesce(v_doi, v_pmid), 0));

  select id into v_literature_id
    from public.literature_sources
    where organisation_id = v_org
      and ((v_doi is not null and lower(doi) = v_doi)
        or (v_pmid is not null and pmid = v_pmid))
    order by created_at
    limit 1;

  if v_literature_id is null then
    insert into public.literature_sources(
      organisation_id,title,authors,journal,publication_year,doi,pmid,
      source_url,source_classification,metadata,created_by
    ) values (
      v_org,trim(p_title),nullif(trim(coalesce(p_authors,'')), ''),
      nullif(trim(coalesce(p_journal,'')), ''),p_publication_year,
      v_doi,v_pmid,nullif(trim(coalesce(p_source_url,'')), ''),
      'published_literature',coalesce(p_metadata,'{}'::jsonb),v_user
    ) returning id into v_literature_id;
  end if;

  insert into public.literature_source_links(
    organisation_id,literature_source_id,entity_type,entity_id,note,created_by
  ) values (
    v_org,v_literature_id,'target',p_target_id,
    'Primary citation automatically retrieved from a public biological database.',v_user
  ) on conflict (organisation_id,literature_source_id,entity_type,entity_id) do nothing;

  return v_literature_id;
end;
$$;

grant execute on function public.attach_target_primary_citation(uuid,text,text,text,integer,text,text,text,jsonb) to authenticated;
