alter table public.research_projects
  drop constraint if exists research_projects_objective_check;

alter table public.research_projects
  add constraint research_projects_objective_check
  check (length(trim(objective)) between 2 and 4000);
