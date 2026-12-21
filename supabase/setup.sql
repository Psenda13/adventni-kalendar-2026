-- Run once in the Supabase SQL Editor.
-- Replace SPRAVCE@EMAIL.CZ with the calendar manager's sign-in email first.

create table if not exists public.calendar_settings (
  id integer primary key check (id = 1),
  title text not null,
  subtitle text not null default '',
  theme jsonb not null default '{"accent":"#d59572","background":"midnight"}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.calendar_entries (
  id text primary key,
  position integer not null,
  event_date date not null,
  title text not null,
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.quiz_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null references public.calendar_entries(id) on delete cascade,
  kind text not null check (kind in ('quiz', 'task')),
  submitted_answer integer,
  is_correct boolean not null,
  points integer not null default 0 check (points >= 0),
  answered_at timestamptz not null default now(),
  primary key (user_id, entry_id, kind)
);

create table if not exists public.calendar_quiz_keys (
  entry_id text primary key references public.calendar_entries(id) on delete cascade,
  correct_index integer not null check (correct_index >= 0)
);

alter table public.calendar_settings enable row level security;
alter table public.calendar_entries enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.calendar_quiz_keys enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update on public.calendar_settings to authenticated;
grant select, insert, update, delete on public.calendar_entries to authenticated;
grant select, insert on public.quiz_attempts to authenticated;
grant select, insert, update, delete on public.calendar_quiz_keys to authenticated;

create or replace function public.is_calendar_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = lower('SPRAVCE@EMAIL.CZ')
$$;

drop policy if exists "Signed-in users can read calendar settings" on public.calendar_settings;
create policy "Signed-in users can read calendar settings"
  on public.calendar_settings for select to authenticated using (true);
drop policy if exists "Calendar admin can update settings" on public.calendar_settings;
create policy "Calendar admin can update settings"
  on public.calendar_settings for update to authenticated
  using (public.is_calendar_admin()) with check (public.is_calendar_admin());
drop policy if exists "Calendar admin can insert settings" on public.calendar_settings;
create policy "Calendar admin can insert settings"
  on public.calendar_settings for insert to authenticated
  with check (public.is_calendar_admin());

drop policy if exists "Signed-in users can read calendar entries" on public.calendar_entries;
create policy "Signed-in users can read calendar entries"
  on public.calendar_entries for select to authenticated using (true);
drop policy if exists "Calendar admin can add entries" on public.calendar_entries;
create policy "Calendar admin can add entries"
  on public.calendar_entries for insert to authenticated with check (public.is_calendar_admin());
drop policy if exists "Calendar admin can edit entries" on public.calendar_entries;
create policy "Calendar admin can edit entries"
  on public.calendar_entries for update to authenticated
  using (public.is_calendar_admin()) with check (public.is_calendar_admin());
drop policy if exists "Calendar admin can remove entries" on public.calendar_entries;
create policy "Calendar admin can remove entries"
  on public.calendar_entries for delete to authenticated using (public.is_calendar_admin());

drop policy if exists "Calendar admin can read quiz keys" on public.calendar_quiz_keys;
create policy "Calendar admin can read quiz keys"
  on public.calendar_quiz_keys for select to authenticated using (public.is_calendar_admin());
drop policy if exists "Calendar admin can add quiz keys" on public.calendar_quiz_keys;
create policy "Calendar admin can add quiz keys"
  on public.calendar_quiz_keys for insert to authenticated with check (public.is_calendar_admin());
drop policy if exists "Calendar admin can edit quiz keys" on public.calendar_quiz_keys;
create policy "Calendar admin can edit quiz keys"
  on public.calendar_quiz_keys for update to authenticated
  using (public.is_calendar_admin()) with check (public.is_calendar_admin());
drop policy if exists "Calendar admin can remove quiz keys" on public.calendar_quiz_keys;
create policy "Calendar admin can remove quiz keys"
  on public.calendar_quiz_keys for delete to authenticated using (public.is_calendar_admin());

drop policy if exists "Users can read their own results" on public.quiz_attempts;
create policy "Users can read their own results"
  on public.quiz_attempts for select to authenticated
  using (auth.uid() = user_id or public.is_calendar_admin());
drop policy if exists "Users can record their own results" on public.quiz_attempts;
create policy "Users can record their own results"
  on public.quiz_attempts for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update their own results" on public.quiz_attempts;
drop policy if exists "Users cannot change results" on public.quiz_attempts;
create policy "Users cannot change results"
  on public.quiz_attempts for update to authenticated using (false);

create or replace function public.score_calendar_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_answer integer;
begin
  if new.kind = 'quiz' then
    if new.submitted_answer is null then
      raise exception 'A quiz answer is required';
    end if;
    select correct_index into expected_answer
    from public.calendar_quiz_keys
    where entry_id = new.entry_id;
    if expected_answer is null then
      raise exception 'Quiz answer key is not configured';
    end if;
    new.is_correct := new.submitted_answer = expected_answer;
    new.points := case when new.is_correct
      then greatest(0, coalesce((
        select (content ->> 'quizPoints')::integer
        from public.calendar_entries where id = new.entry_id
      ), 10))
      else 0
    end;
  else
    if new.submitted_answer is not null then
      raise exception 'A task cannot have a quiz answer';
    end if;
    new.is_correct := true;
    new.points := greatest(0, coalesce((
      select (content ->> 'taskPoints')::integer
      from public.calendar_entries where id = new.entry_id
    ), 5));
  end if;

  new.answered_at := now();
  return new;
end;
$$;

drop trigger if exists score_calendar_attempt on public.quiz_attempts;
create trigger score_calendar_attempt
  before insert on public.quiz_attempts
  for each row execute function public.score_calendar_attempt();

insert into public.calendar_settings (id, title, subtitle, theme)
values (
  1,
  'Osm dní. Osm překvapení.',
  'Zpomal, otevři dnešní okénko a užij si malou zimní chvilku.',
  '{"accent":"#d59572","background":"midnight"}'::jsonb
)
on conflict (id) do nothing;

insert into public.calendar_entries (id, position, event_date, title, content)
values
  ('dec-24', 1, '2026-12-24', 'Štědrý večer', '{"body":"Přejeme ti klidný a kouzelný Štědrý večer. Ať je plný pohody, smíchu a lidí, které máš rád/a.","surprise":"Dnešní překvapení: udělej si chvilku jen pro sebe.","task":"Popřej krásné svátky někomu, na kom ti záleží.","taskPoints":5,"question":"Jaký den následuje po Štědrém večeru?","options":["Boží hod vánoční","Silvestr","Tři králové"],"quizPoints":10}'::jsonb),
  ('dec-25', 2, '2026-12-25', 'Boží hod', '{"body":"Dnes nikam nespěchej. Užij si sváteční ráno přesně tak, jak ho máš rád/a.","surprise":"Malé připomenutí: odpočinek je taky produktivní.","task":"Dopřej si alespoň deset minut bez telefonu.","taskPoints":5,"question":"Který stromek bývá tradiční vánoční ozdobou?","options":["Jabloň","Smrk","Oliva"],"quizPoints":10}'::jsonb),
  ('dec-26', 3, '2026-12-26', 'Druhý svátek', '{"body":"Druhý svátek vánoční je ideální na procházku, návštěvu nebo lenošení pod dekou.","surprise":"Zimní výzva: najdi venku něco, co tě potěší.","task":"Vydej se na krátkou procházku.","taskPoints":5,"question":"Jak se nazývá období čtyř neděl před Vánoci?","options":["Advent","Masopust","Dožínky"],"quizPoints":10}'::jsonb),
  ('dec-27', 4, '2026-12-27', 'Chvilka pro sebe', '{"body":"Vánoce nemusí být dokonalé, aby byly krásné. Stačí si všimnout jedné hezké chvíle.","surprise":"Pošli někomu fotku nebo vzpomínku, která ti vykouzlí úsměv.","task":"Napiš si jednu věc, za kterou jsi letos vděčný/á.","taskPoints":5,"question":"Která barva se nejčastěji pojí s vánoční cesmínou?","options":["Modrá","Červená","Fialová"],"quizPoints":10}'::jsonb),
  ('dec-28', 5, '2026-12-28', 'Zimní radost', '{"body":"I obyčejný den může být sváteční, když mu věnuješ trochu pozornosti.","surprise":"Dnešní tip: oblíbený čaj, teplé ponožky a žádný spěch.","task":"Udělej malou radost někomu ve svém okolí.","taskPoints":5,"question":"Co se tradičně schovává do vánočního cukroví?","options":["Vánoční přání","Zlaté prasátko","Kulička hrášku"],"quizPoints":10}'::jsonb),
  ('dec-29', 6, '2026-12-29', 'Malý výlet', '{"body":"Změň na chvíli prostředí. I krátká cesta může přinést nový nápad nebo příjemné překvapení.","surprise":"Zkus dnes něco, co jsi už dlouho odkládal/a.","task":"Objev místo, kudy běžně nechodíš.","taskPoints":5,"question":"Kolik měsíců má jeden rok?","options":["10","12","14"],"quizPoints":10}'::jsonb),
  ('dec-30', 7, '2026-12-30', 'Ohlédnutí', '{"body":"Rok se pomalu chýlí ke konci. Zkus si vzpomenout na jeden okamžik, který tě letos potěšil.","surprise":"Každý malý krok se počítá. Díky, že jsi letos byl/a součástí příběhu.","task":"Poděkuj někomu, kdo ti letos pomohl.","taskPoints":5,"question":"Jak se nazývá poslední den kalendářního roku?","options":["Štědrý den","Silvestr","Nový rok"],"quizPoints":10}'::jsonb),
  ('dec-31', 8, '2026-12-31', 'Šťastný nový rok', '{"body":"Děkujeme, že jsi s námi prožil/a těchto osm zimních chvilek. Ať je nový rok plný radosti a dobrých překvapení!","surprise":"Na zdraví, na nové začátky a na všechno krásné, co přijde.","task":"Popřej někomu šťastný nový rok.","taskPoints":5,"question":"Který měsíc začíná nový kalendářní rok?","options":["Prosinec","Leden","Únor"],"quizPoints":10}'::jsonb)
on conflict (id) do nothing;

insert into public.calendar_quiz_keys (entry_id, correct_index)
values
  ('dec-24', 0),
  ('dec-25', 1),
  ('dec-26', 0),
  ('dec-27', 1),
  ('dec-28', 2),
  ('dec-29', 1),
  ('dec-30', 1),
  ('dec-31', 1)
on conflict (entry_id) do nothing;
