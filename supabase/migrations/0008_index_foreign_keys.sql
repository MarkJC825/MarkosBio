do $$
declare fk record; index_name text; covered boolean;
begin
 for fk in
  select c.conrelid as relation_id,c.conname as constraint_name,
   array_agg(a.attnum::integer order by k.ordinality) as attribute_numbers,
   string_agg(format('%I',a.attname),', ' order by k.ordinality) as column_list,
   rel.relname as relation_name
  from pg_constraint c join pg_class rel on rel.oid=c.conrelid
  join pg_namespace ns on ns.oid=rel.relnamespace
  cross join lateral unnest(c.conkey) with ordinality as k(attnum,ordinality)
  join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum
  where c.contype='f' and ns.nspname='public'
  group by c.conrelid,c.conname,rel.relname
 loop
  select exists(select 1 from pg_index i where i.indrelid=fk.relation_id and i.indisvalid and i.indisready and i.indpred is null and i.indexprs is null
   and (select array_agg(i.indkey[pos.n]::integer order by pos.n) from generate_series(0,cardinality(fk.attribute_numbers)-1) as pos(n))=fk.attribute_numbers) into covered;
  if not covered then
   index_name:=left(fk.relation_name||'_'||fk.constraint_name||'_idx',63);
   execute format('create index if not exists %I on %s (%s)',index_name,fk.relation_id::regclass,fk.column_list);
  end if;
 end loop;
end $$;
