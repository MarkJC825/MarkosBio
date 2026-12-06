-- Phase 2 P1: normalized genes/proteins, target hypotheses, reusable literature, controlled links.
-- Additive migration; existing targets/evidence records remain untouched.
create table if not exists public.genes(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 gene_symbol text not null, gene_name text, ncbi_gene_id text, ensembl_id text, organism text not null,
 known_variants jsonb not null default '[]', associated_disease text, functional_annotation text, source_url text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(id,organisation_id), unique(organisation_id,gene_symbol,organism));
create unique index if not exists genes_ncbi_org_uidx on public.genes(organisation_id,ncbi_gene_id) where ncbi_gene_id is not null;
create unique index if not exists genes_ensembl_org_uidx on public.genes(organisation_id,ensembl_id) where ensembl_id is not null;
create table if not exists public.proteins(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 gene_id uuid, protein_name text not null, uniprot_id text, amino_acid_sequence text, organism text not null,
 protein_family text, biological_pathway text, relevant_domains jsonb not null default '[]', source_url text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(id,organisation_id), unique(organisation_id,uniprot_id),
 foreign key(gene_id,organisation_id) references public.genes(id,organisation_id) on delete set null(gene_id),
 check(amino_acid_sequence is null or amino_acid_sequence ~* '^[ABCDEFGHIKLMNPQRSTVWXYZUO*\s>0-9|._-]+$'));
create table if not exists public.biological_targets(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid, gene_id uuid, protein_id uuid, legacy_target_id uuid,
 target_classification text not null, therapeutic_rationale text not null, genetic_evidence text not null,
 functional_evidence text not null, pharmacological_evidence text not null, known_limitations text,
 validation_status text not null default 'unassessed' check(validation_status in('unassessed','literature_supported','computational_hypothesis','experimentally_observed','independently_replicated')),
 validation_evidence text, validation_source_url text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,organisation_id),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null(programme_id),
 foreign key(legacy_target_id,organisation_id) references public.targets(id,organisation_id) on delete set null(legacy_target_id),
 foreign key(gene_id,organisation_id) references public.genes(id,organisation_id) on delete restrict,
 foreign key(protein_id,organisation_id) references public.proteins(id,organisation_id) on delete restrict,
 check(gene_id is not null or protein_id is not null),
 check(validation_status='unassessed' or (length(trim(coalesce(validation_evidence,'')))>0 and validation_source_url ~ '^https://')));
create table if not exists public.literature_sources(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 title text not null, authors text, journal text, publication_year integer check(publication_year between 1500 and 2200),
 abstract text, doi text, pmid text, source_url text,
 source_classification text not null check(source_classification in('published_literature','external_database','imported_dataset','demonstration_data')),
 metadata jsonb not null default '{}', created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,organisation_id));
create unique index if not exists literature_doi_org_uidx on public.literature_sources(organisation_id,lower(doi)) where doi is not null and trim(doi)<>'';
create unique index if not exists literature_pmid_org_uidx on public.literature_sources(organisation_id,pmid) where pmid is not null and trim(pmid)<>'';
create table if not exists public.literature_source_links(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 literature_source_id uuid not null, entity_type text not null check(entity_type in('gene','protein','biological_target','target','compound','experiment','candidate')),
 entity_id uuid not null, note text, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 unique(organisation_id,literature_source_id,entity_type,entity_id),
 foreign key(literature_source_id,organisation_id) references public.literature_sources(id,organisation_id) on delete cascade);
create or replace function private.validate_phase2_literature_link() returns trigger language plpgsql set search_path=public,private as $$
declare tbl text; org uuid;
begin tbl:=case new.entity_type when 'gene' then 'genes' when 'protein' then 'proteins' when 'biological_target' then 'biological_targets' when 'target' then 'targets' when 'compound' then 'compounds' when 'experiment' then 'experiments' when 'candidate' then 'scientific_candidates' end;
execute format('select organisation_id from public.%I where id=$1',tbl) into org using new.entity_id;
if org is null or org<>new.organisation_id then raise exception 'Literature links must point to a record in the same organisation'; end if; return new; end $$;
create trigger literature_source_links_validate before insert or update on public.literature_source_links for each row execute function private.validate_phase2_literature_link();
create table if not exists public.scientific_evidence_links(
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 programme_id uuid, source_type text not null, source_id uuid not null, target_type text not null, target_id uuid not null,
 relationship text not null check(relationship in('investigates','encodes','represents','investigated_against','has_structure','used_as_ligand','used_as_receptor','tests','produces','analyses','supported_by','contradicted_by','contextualizes')),
 rationale text not null default '', source_reference text, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 check(source_type in('programme','gene','protein','biological_target','target','compound','evidence','experiment','assay_observation','screen_job','candidate')),
 check(target_type in('programme','gene','protein','biological_target','target','compound','evidence','experiment','assay_observation','screen_job','candidate')),
 check(source_type<>target_type or source_id<>target_id), unique(organisation_id,source_type,source_id,target_type,target_id,relationship),
 foreign key(programme_id,organisation_id) references public.programmes(id,organisation_id) on delete set null(programme_id));
create or replace function private.validate_phase2_evidence_link() returns trigger language plpgsql set search_path=public,private as $$
declare st text; tt text; so uuid; too uuid; sp uuid; tp uuid;
begin
st:=case new.source_type when 'programme' then 'programmes' when 'gene' then 'genes' when 'protein' then 'proteins' when 'biological_target' then 'biological_targets' when 'target' then 'targets' when 'compound' then 'compounds' when 'evidence' then 'evidence_sources' when 'experiment' then 'experiments' when 'assay_observation' then 'assay_results' when 'screen_job' then 'screening_jobs' when 'candidate' then 'scientific_candidates' end;
tt:=case new.target_type when 'programme' then 'programmes' when 'gene' then 'genes' when 'protein' then 'proteins' when 'biological_target' then 'biological_targets' when 'target' then 'targets' when 'compound' then 'compounds' when 'evidence' then 'evidence_sources' when 'experiment' then 'experiments' when 'assay_observation' then 'assay_results' when 'screen_job' then 'screening_jobs' when 'candidate' then 'scientific_candidates' end;
if new.source_type='programme' then select organisation_id into so from public.programmes where id=new.source_id; sp:=new.source_id; elsif new.source_type in('biological_target','target','compound','evidence','experiment','assay_observation','screen_job','candidate') then execute format('select organisation_id,programme_id from public.%I where id=$1',st) into so,sp using new.source_id; else execute format('select organisation_id from public.%I where id=$1',st) into so using new.source_id; end if;
if new.target_type='programme' then select organisation_id into too from public.programmes where id=new.target_id; tp:=new.target_id; elsif new.target_type in('biological_target','target','compound','evidence','experiment','assay_observation','screen_job','candidate') then execute format('select organisation_id,programme_id from public.%I where id=$1',tt) into too,tp using new.target_id; else execute format('select organisation_id from public.%I where id=$1',tt) into too using new.target_id; end if;
if so is null or too is null or so<>new.organisation_id or too<>new.organisation_id then raise exception 'Evidence endpoints must belong to the same organisation'; end if;
if sp is not null and tp is not null and sp<>tp then raise exception 'Cross-programme links are prohibited'; end if;
if new.programme_id is not null and ((sp is not null and sp<>new.programme_id) or (tp is not null and tp<>new.programme_id)) then raise exception 'Programme scope mismatch'; end if; return new; end $$;
create trigger scientific_evidence_links_validate before insert or update on public.scientific_evidence_links for each row execute function private.validate_phase2_evidence_link();
do $$ declare t text; begin foreach t in array array['genes','proteins','biological_targets','literature_sources','literature_source_links','scientific_evidence_links'] loop
execute format('alter table public.%I enable row level security',t);
execute format('create policy %I on public.%I for select to authenticated using(private.is_org_member(organisation_id))',t||'_member_read',t);
execute format('create policy %I on public.%I for insert to authenticated with check(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_insert',t);
execute format('create policy %I on public.%I for update to authenticated using(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher''])) with check(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'',''researcher'']))',t||'_member_update',t);
execute format('create policy %I on public.%I for delete to authenticated using(private.has_org_role(organisation_id,array[''owner'',''admin'',''principal_investigator'']))',t||'_member_delete',t);
execute format('grant select,insert,update,delete on public.%I to authenticated',t); end loop; end $$;
create trigger genes_updated_at before update on public.genes for each row execute function public.set_updated_at();
create trigger proteins_updated_at before update on public.proteins for each row execute function public.set_updated_at();
create trigger biological_targets_updated_at before update on public.biological_targets for each row execute function public.set_updated_at();
create trigger literature_sources_updated_at before update on public.literature_sources for each row execute function public.set_updated_at();

create index if not exists literature_source_links_entity_idx on public.literature_source_links(organisation_id,entity_type,entity_id);
create index if not exists scientific_evidence_links_source_idx on public.scientific_evidence_links(organisation_id,source_type,source_id);
create index if not exists scientific_evidence_links_target_idx on public.scientific_evidence_links(organisation_id,target_type,target_id);
