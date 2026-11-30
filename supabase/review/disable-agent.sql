-- Preferred reversible rollback: preserves usage audit and every business row.
begin;
update atlas_ai.configuration set enabled=false where id;
revoke execute on function public.migo_reserve(uuid,uuid,text,text,text) from service_role;
commit;
-- Also set MIGO_ENABLED=false and restore the frontend to Mock mode.
-- Do not drop schema/tables: outstanding/uncertain requests remain auditable.
