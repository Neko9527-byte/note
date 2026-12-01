begin;

create table if not exists public.gator_study_notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  note_id uuid not null,
  note jsonb,
  deleted boolean not null default false,
  revision integer not null default 1 check (revision > 0),
  mutation_id uuid not null,
  primary key (user_id, note_id),
  check (
    (deleted and note is null) or
    (not deleted and note is not null and jsonb_typeof(note) = 'object'
      and pg_column_size(note) <= 262144
      and coalesce(note->>'id', '') = note_id::text
      and coalesce(note->>'chapterId', '') <> '')
  )
);

alter table public.gator_study_notes enable row level security;
revoke all on public.gator_study_notes from public, anon, authenticated;
grant select, insert, update on public.gator_study_notes to authenticated;

drop policy if exists gator_read_own_notes on public.gator_study_notes;
create policy gator_read_own_notes on public.gator_study_notes
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists gator_insert_own_notes on public.gator_study_notes;
create policy gator_insert_own_notes on public.gator_study_notes
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists gator_update_own_notes on public.gator_study_notes;
create policy gator_update_own_notes on public.gator_study_notes
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.gator_apply_note(
  p_user_id uuid,
  p_note_id uuid,
  p_note jsonb,
  p_deleted boolean,
  p_expected_revision integer,
  p_mutation_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result public.gator_study_notes;
begin
  if auth.uid() is distinct from p_user_id or p_user_id is null then
    raise exception 'The account changed' using errcode = '42501';
  end if;

  insert into public.gator_study_notes as saved (user_id, note_id, note, deleted, mutation_id)
  values (p_user_id, p_note_id, p_note, p_deleted, p_mutation_id)
  on conflict (user_id, note_id) do update set
    note = excluded.note,
    deleted = excluded.deleted,
    mutation_id = excluded.mutation_id,
    revision = saved.revision + 1
  where saved.mutation_id <> excluded.mutation_id
    and not saved.deleted
    and (p_deleted or saved.revision = p_expected_revision)
  returning * into result;

  if not found then
    select * into strict result from public.gator_study_notes
    where user_id = p_user_id and note_id = p_note_id;
  end if;

  return to_jsonb(result);
end;
$$;

revoke all on function public.gator_apply_note(uuid, uuid, jsonb, boolean, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.gator_apply_note(uuid, uuid, jsonb, boolean, integer, uuid)
  to authenticated;

commit;
