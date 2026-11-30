do $$
declare t text;
begin
 foreach t in array array['programme_governance_charters','programme_milestones'] loop
  execute format('drop trigger if exists %I on public.%I',t||'_set_updated_at',t);
  execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',t||'_set_updated_at',t);
 end loop;
end $$;