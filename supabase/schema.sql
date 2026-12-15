-- Patrimonio: tabelle e regole di accesso.
-- Incolla tutto in Supabase > SQL Editor e premi Run. Si può rieseguire senza danni.

-- 1. I dati: una riga per utente, con tutto lo stato dell'app.
create table if not exists public.stato (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null,
  ver        integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 2. Le versioni precedenti, per recuperare dati sovrascritti.
create table if not exists public.stato_storia (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  data        jsonb not null,
  ver         integer not null default 0,
  salvato     timestamptz not null default now(),
  archiviato  timestamptz not null default now()
);
create index if not exists stato_storia_utente on public.stato_storia (user_id, id desc);

-- 3. Ognuno vede e modifica solo i propri dati. Nessuno può cancellarli dall'app.
alter table public.stato enable row level security;
alter table public.stato_storia enable row level security;

drop policy if exists "leggo i miei dati" on public.stato;
drop policy if exists "creo i miei dati" on public.stato;
drop policy if exists "aggiorno i miei dati" on public.stato;
drop policy if exists "leggo la mia storia" on public.stato_storia;

create policy "leggo i miei dati" on public.stato
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "creo i miei dati" on public.stato
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "aggiorno i miei dati" on public.stato
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "leggo la mia storia" on public.stato_storia
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.stato, public.stato_storia from anon, authenticated;
grant select, insert, update on public.stato to authenticated;
grant select on public.stato_storia to authenticated;

-- 4. Copia automatica: prima di ogni salvataggio tengo la versione vecchia
--    (al massimo una ogni 10 minuti, ultime 300 per utente).
create or replace function public.archivia_stato() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.stato_storia s
    where s.user_id = old.user_id and s.archiviato > now() - interval '10 minutes'
  ) then
    insert into public.stato_storia (user_id, data, ver, salvato)
    values (old.user_id, old.data, old.ver, old.updated_at);
    delete from public.stato_storia s
    where s.user_id = old.user_id
      and s.id not in (select id from public.stato_storia where user_id = old.user_id order by id desc limit 300);
  end if;
  return new;
end $$;
revoke execute on function public.archivia_stato() from public, anon, authenticated;

drop trigger if exists trg_archivia_stato on public.stato;
create trigger trg_archivia_stato
  before update on public.stato
  for each row when (old.data is distinct from new.data)
  execute function public.archivia_stato();

-- 5. Copia su richiesta dell'app (prima di importare, ripristinare o risolvere un conflitto).
create or replace function public.archivia_dati(p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or p_data is null or pg_column_size(p_data) > 2000000 then return; end if;
  insert into public.stato_storia (user_id, data, ver, salvato)
  values (uid, p_data, coalesce((select ver from public.stato where user_id = uid), 0), now());
  delete from public.stato_storia s
  where s.user_id = uid
    and s.id not in (select id from public.stato_storia where user_id = uid order by id desc limit 300);
end $$;
revoke execute on function public.archivia_dati(jsonb) from public, anon;
grant execute on function public.archivia_dati(jsonb) to authenticated;

-- 6. "Ping" usato da GitHub ogni 3 giorni per non far andare in pausa il progetto gratuito.
create or replace function public.ping() returns text
language sql stable as $$ select 'ok'::text $$;
grant execute on function public.ping() to anon, authenticated;
