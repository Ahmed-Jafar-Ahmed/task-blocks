-- Lets the table hold notes as well as tasks, types and history. Existing rows are untouched.
-- Applied to the live project as migration `allow_notes`. schema.sql already includes it.
alter table public.records drop constraint records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('task', 'type', 'log', 'note'));
