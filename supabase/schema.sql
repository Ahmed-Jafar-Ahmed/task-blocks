-- Run this once in your Supabase project: SQL Editor → New query → paste → Run.
-- One table holds every task, type, history entry and note. Only its owner can see or change a row.

create table public.records (
  user_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id        text        not null check (length(id) between 1 and 200),
  kind      text        not null check (kind in ('task', 'type', 'log', 'note')),
  body      jsonb       not null,
  deleted   boolean     not null default false, -- kept as a marker, so other devices learn it is gone
  edited_at bigint      not null,               -- when a device edited it (ms)
  synced_at timestamptz not null default now(), -- when it arrived here; devices ask for what is new since then
  primary key (user_id, id)
);
create index records_by_arrival on public.records (user_id, synced_at);

-- The newest edit wins: an older one arriving late is ignored.
create function public.records_keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.edited_at <= old.edited_at then
    return null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;
create trigger records_keep_newest before insert or update on public.records
  for each row execute function public.records_keep_newest();

-- Each person reaches only their own rows. Nobody can do anything without logging in.
alter table public.records enable row level security;
create policy "own rows: read"   on public.records for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: add"    on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: change" on public.records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.records from anon, authenticated;
grant select, insert, update on public.records to authenticated;

-- Lets an open app hear about changes straight away.
alter publication supabase_realtime add table public.records;
