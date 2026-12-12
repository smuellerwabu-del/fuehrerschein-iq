-- =====================================================================
-- Führerschein IQ – Ulrich Müller GmbH
-- Schema im bestehenden Supabase-Projekt "inventur-iq" (Präfix fs_)
-- Einmalig im Supabase SQL-Editor ausführen. Skript ist wiederholbar.
-- =====================================================================

-- ---------- Tabellen -------------------------------------------------

create table if not exists public.fs_rollen (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  rolle      text not null default 'verwaltung' check (rolle in ('verwaltung')),
  name       text,
  created_at timestamptz not null default now()
);

create table if not exists public.fs_fahrer (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid unique references auth.users(id) on delete set null,
  email              text not null unique,
  vorname            text not null,
  nachname           text not null,
  personalnr         text,
  geschaeftsstelle   text not null default 'Waldenburg'
                     check (geschaeftsstelle in ('Waldenburg','Altdorf','Rüsselsheim')),
  aktiv              boolean not null default true,
  intervall_monate   int not null default 6 check (intervall_monate between 1 and 24),
  klassen            text,
  karte_gueltig_bis  date,
  letzte_kontrolle   date,
  naechste_kontrolle date,
  qr_token           uuid not null unique default gen_random_uuid(),
  notiz              text,
  created_at         timestamptz not null default now()
);

create table if not exists public.fs_kontrollen (
  id                 uuid primary key default gen_random_uuid(),
  fahrer_id          uuid not null references public.fs_fahrer(id) on delete cascade,
  art                text not null check (art in ('handy','vor_ort')),
  status             text not null default 'eingereicht'
                     check (status in ('eingereicht','freigegeben','abgelehnt')),
  eingereicht_am     timestamptz not null default now(),
  geprueft_am        timestamptz,
  geprueft_von       uuid references auth.users(id) on delete set null,
  geprueft_von_name  text,
  klassen            text,
  karte_gueltig_bis  date,
  checks             jsonb not null default '{}'::jsonb,
  bemerkung          text,
  ablehnungsgrund    text,
  foto_pfade         text[] not null default '{}',
  fotos_geloescht    boolean not null default false
);

create index if not exists fs_kontrollen_fahrer_idx on public.fs_kontrollen(fahrer_id, eingereicht_am desc);
-- nur eine offene Einreichung je Fahrer
create unique index if not exists fs_kontrollen_eine_offene
  on public.fs_kontrollen(fahrer_id) where status = 'eingereicht';

-- ---------- Hilfsfunktionen -----------------------------------------

-- Verwaltung = Eintrag in fs_rollen UND mit 2FA (aal2) angemeldet
create or replace function public.fs_ist_verwaltung()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.fs_rollen r where r.user_id = auth.uid())
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

-- Rolle ohne 2FA-Prüfung (damit die App weiß, dass 2FA verlangt werden muss)
create or replace function public.fs_hat_verwaltungsrolle()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.fs_rollen r where r.user_id = auth.uid());
$$;

create or replace function public.fs_eigene_fahrer_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select f.id from public.fs_fahrer f where f.user_id = auth.uid() and f.aktiv;
$$;

-- Beim ersten Login: Benutzerkonto über E-Mail mit Fahrer-Datensatz verknüpfen
create or replace function public.fs_verknuepfen()
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null then return null; end if;
  update public.fs_fahrer
     set user_id = auth.uid()
   where user_id is null
     and lower(email) = lower(auth.jwt() ->> 'email')
     and not exists (select 1 from public.fs_fahrer x where x.user_id = auth.uid());
  select id into v_id from public.fs_fahrer where user_id = auth.uid();
  return v_id;
end $$;

-- Bei Freigabe: Fahrer-Stammdaten fortschreiben, Prüfer stempeln
create or replace function public.fs_kontrolle_trigger()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_int int;
begin
  if new.status in ('freigegeben','abgelehnt')
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    new.geprueft_am  := coalesce(new.geprueft_am, now());
    new.geprueft_von := coalesce(new.geprueft_von, auth.uid());
    if new.geprueft_von_name is null then
      select r.name into new.geprueft_von_name from public.fs_rollen r where r.user_id = new.geprueft_von;
    end if;
  end if;
  if new.status = 'freigegeben'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select intervall_monate into v_int from public.fs_fahrer where id = new.fahrer_id;
    update public.fs_fahrer
       set letzte_kontrolle   = (new.geprueft_am at time zone 'Europe/Berlin')::date,
           naechste_kontrolle = ((new.geprueft_am at time zone 'Europe/Berlin')::date
                                 + make_interval(months => v_int))::date,
           klassen            = coalesce(nullif(new.klassen,''), klassen),
           karte_gueltig_bis  = coalesce(new.karte_gueltig_bis, karte_gueltig_bis)
     where id = new.fahrer_id;
  end if;
  return new;
end $$;

drop trigger if exists fs_kontrolle_trg on public.fs_kontrollen;
create trigger fs_kontrolle_trg before insert or update on public.fs_kontrollen
  for each row execute function public.fs_kontrolle_trigger();

revoke all on function public.fs_kontrolle_trigger() from public, anon, authenticated;
grant execute on function public.fs_ist_verwaltung(), public.fs_hat_verwaltungsrolle(),
  public.fs_eigene_fahrer_id(), public.fs_verknuepfen() to authenticated;
revoke execute on function public.fs_ist_verwaltung(), public.fs_hat_verwaltungsrolle(),
  public.fs_eigene_fahrer_id(), public.fs_verknuepfen() from anon;

-- ---------- Row Level Security --------------------------------------

alter table public.fs_rollen     enable row level security;
alter table public.fs_fahrer     enable row level security;
alter table public.fs_kontrollen enable row level security;

drop policy if exists fs_rollen_lesen on public.fs_rollen;
create policy fs_rollen_lesen on public.fs_rollen for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fs_ist_verwaltung()));

drop policy if exists fs_fahrer_lesen on public.fs_fahrer;
create policy fs_fahrer_lesen on public.fs_fahrer for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fs_ist_verwaltung()));

drop policy if exists fs_fahrer_verwaltung on public.fs_fahrer;
create policy fs_fahrer_verwaltung on public.fs_fahrer for all to authenticated
  using ((select public.fs_ist_verwaltung())) with check ((select public.fs_ist_verwaltung()));

drop policy if exists fs_kontrollen_lesen on public.fs_kontrollen;
create policy fs_kontrollen_lesen on public.fs_kontrollen for select to authenticated
  using (fahrer_id = (select public.fs_eigene_fahrer_id()) or (select public.fs_ist_verwaltung()));

drop policy if exists fs_kontrollen_einreichen on public.fs_kontrollen;
create policy fs_kontrollen_einreichen on public.fs_kontrollen for insert to authenticated
  with check (
    ((select public.fs_ist_verwaltung()))
    or (fahrer_id = (select public.fs_eigene_fahrer_id()) and art = 'handy' and status = 'eingereicht'
        and geprueft_von is null and geprueft_am is null)
  );

drop policy if exists fs_kontrollen_verwaltung on public.fs_kontrollen;
create policy fs_kontrollen_verwaltung on public.fs_kontrollen for update to authenticated
  using ((select public.fs_ist_verwaltung())) with check ((select public.fs_ist_verwaltung()));

drop policy if exists fs_kontrollen_loeschen on public.fs_kontrollen;
create policy fs_kontrollen_loeschen on public.fs_kontrollen for delete to authenticated
  using ((select public.fs_ist_verwaltung()));

grant select, insert, update, delete on public.fs_fahrer, public.fs_kontrollen, public.fs_rollen to authenticated;
revoke all on public.fs_fahrer, public.fs_kontrollen, public.fs_rollen from anon;

-- ---------- Storage: privater Bucket für Führerscheinfotos ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fs-belege', 'fs-belege', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

-- Pfad: <fahrer_id>/<kontrolle_id>/<datei>.jpg
drop policy if exists fs_belege_hochladen on storage.objects;
create policy fs_belege_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'fs-belege'
              and (storage.foldername(name))[1] = (select public.fs_eigene_fahrer_id())::text);

drop policy if exists fs_belege_verwaltung_lesen on storage.objects;
create policy fs_belege_verwaltung_lesen on storage.objects for select to authenticated
  using (bucket_id = 'fs-belege' and (select public.fs_ist_verwaltung()));

drop policy if exists fs_belege_verwaltung_loeschen on storage.objects;
create policy fs_belege_verwaltung_loeschen on storage.objects for delete to authenticated
  using (bucket_id = 'fs-belege' and (select public.fs_ist_verwaltung()));

-- =====================================================================
-- DANACH (einmalig, Werte anpassen):
-- 1) Benutzer in Authentication > Users anlegen (wie bei Inventur IQ).
-- 2) Verwaltung berechtigen:
--    insert into public.fs_rollen (user_id, name)
--    select id, 'Vorname Nachname' from auth.users where email = 'buero@u-mueller.de';
-- 3) Fahrer anlegen geht danach bequem in der App (Verwaltung > Fahrer).
-- =====================================================================
