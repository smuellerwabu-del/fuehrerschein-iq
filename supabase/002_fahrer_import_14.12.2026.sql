-- =====================================================================
-- Führerschein IQ – Import Fahrer aus FuhrparkListe_14.12.2026 (22 Personen)
-- Legt fehlende Logins mit einheitlichem Startkennwort an (Kennwortwechsel
-- bei der ersten Anmeldung ist Pflicht) und trägt alle als Fahrer ein.
-- Bestehende Logins (z. B. aus Inventur IQ) behalten ihr Kennwort.
-- Ohne Geschäftsstelle und Kennzeichen (werden nicht benötigt).
-- Skript ist wiederholbar. Im SQL Editor von inventur-iq komplett ausführen.
-- =====================================================================

begin;

-- 0) Geschäftsstelle optional machen (wird nicht genutzt)
alter table public.fs_fahrer alter column geschaeftsstelle drop not null;
alter table public.fs_fahrer alter column geschaeftsstelle drop default;
alter table public.fs_fahrer drop constraint if exists fs_fahrer_geschaeftsstelle_check;

create temp table _import (vorname text, nachname text, personalnr text, email text) on commit drop;
insert into _import values
  ('Dirk', 'Drescher', null, 'd.drescher@u-mueller.de'),
  ('Enrico', 'Fiebig', '00001810', 'e.fiebig@u-mueller.de'),
  ('Christian', 'Goetz', '00002520', 'c.goetz@u-mueller.de'),
  ('Timo', 'Herr', '00002680', 't.herr@u-mueller.de'),
  ('Roland', 'Kubla', '00001360', 'r.kubla@u-mueller.de'),
  ('Thorsten', 'Kuhn', '00001550', 't.kuhn@u-mueller.de'),
  ('Andreas', 'Lück', '00002660', 'a.lueck@u-mueller.de'),
  ('Kai', 'Merkel', '00001955', 'k.merkel@u-mueller.de'),
  ('Torsten', 'Mix', '00001285', 't.mix@u-mueller.de'),
  ('Ulrich', 'Müller', '00002000', 'umconsult1@gmail.com'),
  ('Waltraud', 'Müller', '00002010', 'w.mueller@u-mueller.de'),
  ('Steffen', 'Müller', '00002030', 's.mueller@u-mueller.de'),
  ('Hans', 'Nägele', '00001010', 'h.naegele@u-mueller.de'),
  ('Dimitrios', 'Nestoras', '00000002', 'd.nestoras@u-mueller.de'),
  ('Abdelmoughit', 'Ouahbi Saghir', '00002860', 'a.saghir@u-mueller.de'),
  ('Hansjörg', 'Reschke', '00002740', 'h.reschke@u-mueller.de'),
  ('Abdelmonaim', 'Ribba', '00002840', 'a.ribba@u-mueller.de'),
  ('Uwe', 'Stolle', '00001275', 'u.stolle@u-mueller.de'),
  ('Ronny', 'Tietze', '00001255', 'r.tietze@u-mueller.de'),
  ('Valentin', 'Van Lier', '00001966', 'v.vanlier@u-mueller.de'),
  ('Jörg', 'Wille', '00001150', 'j.wille@u-mueller.de'),
  ('Achim', 'Wöhrle', '00002780', 'a.woehrle@u-mueller.de');

-- 1) Fehlende Logins anlegen – Startkennwort: UM-Fahrer-2026!
create temp table _neu on commit drop as
select gen_random_uuid() as id, i.email from _import i
where not exists (select 1 from auth.users u where lower(u.email) = i.email);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', n.id, 'authenticated', 'authenticated', n.email,
  extensions.crypt('UM-Fahrer-2026!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{"pw_aendern":true}'::jsonb, now(), now(),
  '', '', '', '', '', '', ''
from _neu n;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), n.id, n.id::text,
  jsonb_build_object('sub', n.id::text, 'email', n.email, 'email_verified', true),
  'email', now(), now(), now()
from _neu n;

-- 2) Fahrer anlegen bzw. Stammdaten ergänzen und mit Login verknüpfen
insert into public.fs_fahrer (vorname, nachname, personalnr, email, user_id)
select i.vorname, i.nachname, i.personalnr, i.email, u.id
from _import i left join auth.users u on lower(u.email) = i.email
on conflict (email) do update
  set personalnr = coalesce(excluded.personalnr, public.fs_fahrer.personalnr),
      user_id    = coalesce(public.fs_fahrer.user_id, excluded.user_id);

-- 3) Geschäftsstellen und Kennzeichen (falls früher importiert) entfernen
update public.fs_fahrer set geschaeftsstelle = null where geschaeftsstelle is not null;
update public.fs_fahrer set notiz = null where notiz like 'Kfz: %';

-- 4) Ergebnis anzeigen
select i.nachname, i.vorname, i.email,
       case when n.id is not null then 'neu – Startkennwort' else 'bestand schon – eigenes Kennwort' end as login,
       f.user_id is not null as verknuepft
from _import i
left join _neu n on n.email = i.email
join public.fs_fahrer f on f.email = i.email
order by i.nachname, i.vorname;

commit;
