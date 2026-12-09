-- The simulation server action uses the service-role client to create and
-- populate sandbox twins. Workspace-mode inheritance triggers call this
-- private helper while inserting the sandbox experiment.
-- Keep the schema unexposed to anon/authenticated; grant only server role.
grant usage on schema private to service_role;
grant execute on function private.active_workspace_environment(uuid) to service_role;
