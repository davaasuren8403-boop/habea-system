-- =====================================================================
-- schema_attendance.sql
-- Ирцийн бүртгэл + нэмэлт зааварчилгааны төрөл.
-- Supabase дээрх бодит бүтцээс (2026-12-09) сэргээв.
--
-- Ажиллуулах дараалал (шинэ Supabase төсөл дээр):
--   schema.sql -> schema_multi.sql -> schema_groups.sql -> schema_commute.sql
--   -> schema_daily.sql -> schema_attendance.sql (энэ файл)
-- (schema_daily.sql нь schema_commute.sql-ийн нэмсэн documents.kind баганыг ашигладаг)
-- Файлыг дахин ажиллуулахад алдаа гарахгүй (IF NOT EXISTS / OR REPLACE).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Одоо байгаа хүснэгтүүдэд нэмэгдсэн баганууд
-- ---------------------------------------------------------------------
alter table public.schools
  add column if not exists work_lat double precision,
  add column if not exists work_lng double precision,
  add column if not exists work_name text,
  add column if not exists att_radius_m integer not null default 150;

alter table public.profiles
  add column if not exists staff_groups text[] not null default '{}'::text[],
  add column if not exists required_hours numeric not null default 8,
  add column if not exists att_consent_at timestamptz,
  add column if not exists schedule_id uuid,
  add column if not exists location_ids uuid[];

alter table public.documents
  add column if not exists extra_type text;

-- Зааварчилгааны төрлүүд: schema_commute.sql зөвхөн general/commute зөвшөөрдөг
-- байсан тул бүх төрлийг (өдөр тутмын, анхан шатны, урьдчилсан, давтан,
-- нэмэлт, томилолт) зөвшөөрөхөөр шинэчилнэ.
alter table public.documents drop constraint if exists documents_kind_chk;
alter table public.documents add constraint documents_kind_chk
  check (kind in ('general','daily','initial','pre','repeat','extra','trip','commute'));


-- ---------------------------------------------------------------------
-- 2. Хүснэгтүүд
-- ---------------------------------------------------------------------

-- Нэмэлт зааварчилгааны төрлүүд (жишээ нь «гар багаж ашиглах»)
create table if not exists public.extra_types (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  name      text not null,
  constraint extra_types_school_id_name_key unique (school_id, name)
);

-- Ажлын байршил (нэг сургуульд хэд хэдэн байж болно)
create table if not exists public.work_locations (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  name      text not null,
  lat       double precision not null,
  lng       double precision not null,
  radius_m  integer not null default 150
);

-- Ажлын хуваарь
create table if not exists public.att_schedules (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null,
  name       text not null,
  days       integer[] not null default '{1,2,3,4,5}'::integer[],
  start_time time not null default '09:00:00',
  end_time   time not null default '18:00:00',
  grace_min  integer not null default 5,
  is_default boolean not null default false,
  lunch_min  integer not null default 60,
  overnight  boolean not null default false,
  track_late boolean not null default true
);

-- Бүх нийтийн амралт
create table if not exists public.att_holidays (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  day       date not null,
  name      text,
  constraint att_holidays_school_id_day_key unique (school_id, day)
);

-- Ирц, гарсан/эргэж ирсэн бүртгэл
create table if not exists public.attendance_events (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null,
  user_id       uuid not null,
  kind          text not null check (kind in ('in','out_temp','back','out')),
  at            timestamptz not null default now(),
  work_date     date not null,
  distance_m    integer,
  manual        boolean not null default false,
  note          text,
  created_by    uuid,
  voided        boolean not null default false,
  location_name text
);

-- Ажилтны өдрийн төлөв (чөлөө, өвчтэй, амралт, томилолт)
create table if not exists public.att_day_status (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null,
  user_id    uuid not null,
  day        date not null,
  kind       text not null check (kind in ('leave','sick','rest','trip','other')),
  counts     boolean not null default false,
  note       text,
  voided     boolean not null default false,
  created_by uuid
);

-- Ажилтны хүсэлт (чөлөө, өвчтэй, амралт, томилолт)
create table if not exists public.att_requests (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null,
  user_id    uuid not null,
  kind       text not null check (kind in ('leave','sick','rest','trip','other')),
  from_day   date not null,
  to_day     date not null,
  note       text,
  status     text not null default 'pending'
             check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 3. Индексүүд
-- ---------------------------------------------------------------------
create index if not exists att_ds_school_day on public.att_day_status (school_id, day);
create index if not exists att_ds_user_day   on public.att_day_status (user_id, day);
create index if not exists att_ev_school_date on public.attendance_events (school_id, work_date);
create index if not exists att_ev_user_date   on public.attendance_events (user_id, work_date, at);


-- ---------------------------------------------------------------------
-- 4. Row Level Security
--    Бичих үйлдлүүд (attendance_events, att_day_status, att_requests)
--    доорх SECURITY DEFINER функцээр дамжина, шууд бичих policy байхгүй.
-- ---------------------------------------------------------------------
alter table public.extra_types       enable row level security;
alter table public.work_locations    enable row level security;
alter table public.att_schedules     enable row level security;
alter table public.att_holidays      enable row level security;
alter table public.attendance_events enable row level security;
alter table public.att_day_status    enable row level security;
alter table public.att_requests      enable row level security;

-- extra_types
drop policy if exists et_sel on public.extra_types;
create policy et_sel on public.extra_types for select
  using (school_id = public.my_school());
drop policy if exists et_ins on public.extra_types;
create policy et_ins on public.extra_types for insert
  with check (school_id = public.my_school() and public.is_admin());
drop policy if exists et_del on public.extra_types;
create policy et_del on public.extra_types for delete
  using (school_id = public.my_school() and public.is_admin());

-- work_locations
drop policy if exists wl_sel on public.work_locations;
create policy wl_sel on public.work_locations for select
  using (school_id = public.my_school());
drop policy if exists wl_ins on public.work_locations;
create policy wl_ins on public.work_locations for insert
  with check (school_id = public.my_school() and public.is_admin());
drop policy if exists wl_upd on public.work_locations;
create policy wl_upd on public.work_locations for update
  using (school_id = public.my_school() and public.is_admin());
drop policy if exists wl_del on public.work_locations;
create policy wl_del on public.work_locations for delete
  using (school_id = public.my_school() and public.is_admin());

-- att_schedules
drop policy if exists sc_sel on public.att_schedules;
create policy sc_sel on public.att_schedules for select
  using (school_id = public.my_school());
drop policy if exists sc_ins on public.att_schedules;
create policy sc_ins on public.att_schedules for insert
  with check (school_id = public.my_school() and public.is_admin());
drop policy if exists sc_upd on public.att_schedules;
create policy sc_upd on public.att_schedules for update
  using (school_id = public.my_school() and public.is_admin());
drop policy if exists sc_del on public.att_schedules;
create policy sc_del on public.att_schedules for delete
  using (school_id = public.my_school() and public.is_admin());

-- att_holidays
drop policy if exists hol_sel on public.att_holidays;
create policy hol_sel on public.att_holidays for select
  using (school_id = public.my_school());
drop policy if exists hol_ins on public.att_holidays;
create policy hol_ins on public.att_holidays for insert
  with check (school_id = public.my_school() and public.is_admin());
drop policy if exists hol_upd on public.att_holidays;
create policy hol_upd on public.att_holidays for update
  using (school_id = public.my_school() and public.is_admin());
drop policy if exists hol_del on public.att_holidays;
create policy hol_del on public.att_holidays for delete
  using (school_id = public.my_school() and public.is_admin());

-- attendance_events (зөвхөн унших: өөрийнх эсвэл админ)
drop policy if exists att_sel on public.attendance_events;
create policy att_sel on public.attendance_events for select
  using (school_id = public.my_school() and (user_id = auth.uid() or public.is_admin()));

-- att_day_status
drop policy if exists ds_sel on public.att_day_status;
create policy ds_sel on public.att_day_status for select
  using (school_id = public.my_school() and (user_id = auth.uid() or public.is_admin()));

-- att_requests
drop policy if exists rq_sel on public.att_requests;
create policy rq_sel on public.att_requests for select
  using (school_id = public.my_school() and (user_id = auth.uid() or public.is_admin()));


-- ---------------------------------------------------------------------
-- 5. Функцүүд (SECURITY DEFINER)
-- ---------------------------------------------------------------------

create or replace function public.admin_set_hours(p_user uuid, p_hours numeric)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ засна'; end if;
  if p_hours is null or p_hours <= 0 or p_hours > 16 then raise exception 'Цаг буруу байна'; end if;
  update public.profiles set required_hours = p_hours where id = p_user and school_id = public.my_school();
end $function$;

create or replace function public.admin_set_locations(p_user uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ'; end if;
  update public.profiles set location_ids = p_ids where id = p_user and school_id = public.my_school();
end $function$;

create or replace function public.admin_set_schedule(p_user uuid, p_schedule uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ'; end if;
  update public.profiles set schedule_id = p_schedule where id = p_user and school_id = public.my_school();
end $function$;

create or replace function public.admin_update_staff(p_user uuid, p_name text, p_position text)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ засна'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Нэр хоосон байна'; end if;
  update public.profiles set full_name = trim(p_name), position = nullif(trim(coalesce(p_position,'')),'') where id = p_user and school_id = public.my_school();
  if not found then raise exception 'Ажилтан олдсонгүй'; end if;
  update public.acknowledgements set full_name = trim(p_name), position = nullif(trim(coalesce(p_position,'')),'') where user_id = p_user and school_id = public.my_school();
end $function$;

create or replace function public.att_admin_add(p_user uuid, p_kind text, p_at timestamptz, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare sid uuid;
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ засна'; end if;
  if p_kind not in ('in','out_temp','back','out') then raise exception 'Буруу үйлдэл'; end if;
  select school_id into sid from public.profiles where id = p_user and school_id = public.my_school();
  if sid is null then raise exception 'Ажилтан олдсонгүй'; end if;
  insert into public.attendance_events(school_id, user_id, kind, at, work_date, manual, note, created_by)
  values (sid, p_user, p_kind, p_at, (p_at at time zone 'Asia/Ulaanbaatar')::date, true, nullif(trim(coalesce(p_note,'')),''), auth.uid());
end $function$;

create or replace function public.att_admin_void(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ засна'; end if;
  update public.attendance_events set voided = true where id = p_id and school_id = public.my_school();
end $function$;

create or replace function public.att_consent()
returns void language sql security definer set search_path to 'public' as $function$
  update public.profiles set att_consent_at = coalesce(att_consent_at, now()) where id = auth.uid();
$function$;

create or replace function public.att_punch(p_kind text, p_lat double precision, p_lng double precision, p_acc double precision default 0)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me record; sc record; d double precision; best double precision := null; bname text; brad int; lastk text; wd date; slack double precision; ev record; ok boolean; w record; cnt int := 0; yk text; yat timestamptz;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then raise exception 'Нэвтрээгүй байна'; end if;
  if me.att_consent_at is null then raise exception 'Эхлээд байршил шалгахыг зөвшөөрнө үү'; end if;
  if p_kind not in ('in','out_temp','back','out') then raise exception 'Буруу үйлдэл'; end if;
  if p_lat is null or p_lng is null then raise exception 'Байршил авагдсангүй'; end if;
  slack := least(greatest(coalesce(p_acc,0),0), 50);
  for w in select * from public.work_locations where school_id = me.school_id and (me.location_ids is null or cardinality(me.location_ids)=0 or id = any(me.location_ids)) loop
    cnt := cnt + 1;
    d := 2 * 6371000 * asin(sqrt( power(sin(radians(p_lat - w.lat)/2),2) + cos(radians(w.lat))*cos(radians(p_lat))*power(sin(radians(p_lng - w.lng)/2),2) ));
    if best is null or (d - w.radius_m) < (best - brad) then best := d; bname := w.name; brad := w.radius_m; end if;
  end loop;
  if cnt = 0 then raise exception 'Ажлын байршил тохируулагдаагүй байна. Админд хэлнэ үү'; end if;
  if best - slack > brad then
    raise exception 'Та «%» байршлаас ойролцоогоор % м зайтай байна. % м дотор байж уншуулна уу', bname, round(best), brad;
  end if;
  wd := (now() at time zone 'Asia/Ulaanbaatar')::date;
  select * into sc from public.att_schedules where school_id = me.school_id and (id = me.schedule_id or (me.schedule_id is null and is_default)) limit 1;
  if found and sc.overnight and not exists(select 1 from public.attendance_events where user_id = me.id and work_date = wd and not voided) then
    select kind, at into yk, yat from public.attendance_events where user_id = me.id and work_date = wd - 1 and not voided order by at desc limit 1;
    if yk is not null and yk <> 'out' and now() - yat < interval '16 hours' then wd := wd - 1; end if;
  end if;
  select kind into lastk from public.attendance_events where user_id = me.id and work_date = wd and not voided order by at desc limit 1;
  ok := case when lastk is null then p_kind = 'in' when lastk in ('in','back') then p_kind in ('out_temp','out') when lastk = 'out_temp' then p_kind = 'back' else false end;
  if not ok then raise exception 'Энэ үйлдлийг одоо хийх боломжгүй (сүүлийн бүртгэл: %). Алдсан бол админд хэлж засуулна уу', coalesce(lastk,'байхгүй'); end if;
  insert into public.attendance_events(school_id, user_id, kind, work_date, distance_m, created_by, location_name)
  values (me.school_id, me.id, p_kind, wd, round(best), me.id, bname) returning * into ev;
  return jsonb_build_object('id', ev.id, 'kind', ev.kind, 'at', ev.at, 'distance_m', ev.distance_m, 'location', bname);
end $function$;

create or replace function public.att_request_cancel(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  update public.att_requests set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending';
end $function$;

create or replace function public.att_request_decide(p_id uuid, p_approve boolean, p_counts boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare r record; me record; dd date;
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ'; end if;
  select * into me from public.profiles where id = auth.uid();
  select * into r from public.att_requests where id = p_id and school_id = me.school_id and status = 'pending';
  if not found then raise exception 'Хүсэлт олдсонгүй эсвэл шийдэгдсэн байна'; end if;
  if p_approve then
    for dd in select generate_series(r.from_day, r.to_day, interval '1 day')::date loop
      update public.att_day_status set voided = true where user_id = r.user_id and day = dd and not voided;
      insert into public.att_day_status(school_id,user_id,day,kind,counts,note,created_by) values (r.school_id, r.user_id, dd, r.kind, coalesce(p_counts,false), left(coalesce(r.note,''),300), me.id);
    end loop;
  end if;
  update public.att_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = me.id, decided_at = now() where id = p_id;
end $function$;

create or replace function public.att_request_submit(p_kind text, p_from date, p_to date, p_note text)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare me record; nid uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then raise exception 'Нэвтрээгүй байна'; end if;
  if p_kind not in ('leave','sick','rest','trip','other') then raise exception 'Буруу төрөл'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 60 then raise exception 'Огнооны хүрээ буруу (60 хоногоос хэтрэхгүй)'; end if;
  if p_from < (now() at time zone 'Asia/Ulaanbaatar')::date - 7 then raise exception 'Долоо хоногоос өмнөх өдрийг өөрөө бөглөх боломжгүй. Админд хэлнэ үү'; end if;
  if coalesce(trim(p_note),'') = '' then raise exception 'Шалтгаан, хаана байгаагаа товч бичнэ үү'; end if;
  insert into public.att_requests(school_id, user_id, kind, from_day, to_day, note) values (me.school_id, me.id, p_kind, p_from, p_to, left(p_note, 300)) returning id into nid;
  return nid;
end $function$;

create or replace function public.att_status_set(p_users uuid[], p_from date, p_to date, p_kind text, p_counts boolean, p_note text)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare me record; u uuid; dd date; n int := 0;
begin
  select * into me from public.profiles where id = auth.uid();
  if not public.is_admin() then raise exception 'Зөвхөн админ'; end if;
  if p_to < p_from or p_to - p_from > 366 then raise exception 'Огнооны хүрээ буруу'; end if;
  foreach u in array p_users loop
    if exists(select 1 from public.profiles where id = u and school_id = me.school_id) then
      for dd in select generate_series(p_from, p_to, interval '1 day')::date loop
        update public.att_day_status set voided = true where user_id = u and day = dd and not voided;
        insert into public.att_day_status(school_id,user_id,day,kind,counts,note,created_by) values (me.school_id,u,dd,p_kind,coalesce(p_counts,false),p_note,me.id);
        n := n + 1;
      end loop;
    end if;
  end loop;
  return n;
end $function$;

create or replace function public.att_status_void(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ'; end if;
  update public.att_day_status set voided = true where id = p_id and school_id = public.my_school();
end $function$;

create or replace function public.delete_staff(p_user uuid)
returns void language plpgsql security definer set search_path to 'public', 'auth' as $function$
declare t record;
begin
  if not public.is_admin() then raise exception 'Зөвхөн админ устгана'; end if;
  if p_user = auth.uid() then raise exception 'Өөрийгөө устгах боломжгүй'; end if;
  select * into t from public.profiles where id = p_user and school_id = public.my_school();
  if not found then raise exception 'Ажилтан олдсонгүй'; end if;
  if coalesce(t.role,'staff') in ('admin','super') then raise exception 'Админыг устгах боломжгүй'; end if;
  delete from public.acknowledgements where user_id = p_user;
  delete from public.commute_routes where user_id = p_user;
  delete from public.profiles where id = p_user;
  delete from auth.users where id = p_user;
end $function$;

create or replace function public.set_staff_groups(p_user uuid, p_groups text[])
returns void language plpgsql security definer set search_path to 'public' as $function$
declare g text[];
begin
  if auth.uid() is null then raise exception 'Нэвтрээгүй байна'; end if;
  select coalesce(array_agg(distinct trim(x)) filter (where trim(x) <> ''), '{}') into g from unnest(coalesce(p_groups,'{}')) as x;
  if p_user = auth.uid() or public.is_admin() then
    update public.profiles set staff_groups = g, staff_group = g[1]
    where id = p_user and school_id = public.my_school();
  else
    raise exception 'Эрх хүрэхгүй';
  end if;
end;
$function$;

create or replace function public.staff_emails()
returns table(id uuid, email text)
language sql security definer set search_path to 'public', 'auth' as $function$
  select p.id, u.email::text from public.profiles p join auth.users u on u.id = p.id
  where public.is_admin() and p.school_id = public.my_school()
$function$;

-- Өглөөний имэйл сануулгад (cron) ашиглагдана: өнөөдөр гарын үсэг зураагүй ажилтнууд
create or replace function public.unsigned_today_emails()
returns table(email text, full_name text)
language sql security definer set search_path to 'public', 'auth' as $function$
  select u.email::text, p.full_name
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.schools s on s.id = p.school_id and s.active
  where u.email is not null
    and coalesce(p.role,'staff') not in ('admin','super')
    and not exists (
      select 1 from public.acknowledgements a
      join public.documents d on d.id = a.document_id
      where a.user_id = p.id and d.kind <> 'extra'
        and a.sign_date = (now() at time zone 'Asia/Ulaanbaatar')::date)
$function$;

-- Cron нууц түлхүүрийг Supabase Vault-аас уншина.
-- Vault дотор 'cron_secret' нэртэй нууцыг гараар үүсгэнэ (энэ файлд түлхүүр байхгүй).
create or replace function public.get_cron_secret()
returns text language sql security definer set search_path to 'public', 'vault' as $function$
  select decrypted_secret from vault.decrypted_secrets where name='cron_secret' limit 1
$function$;

-- Эдгээр хоёр функцийг зөвхөн сервер (service_role) дуудна. Нийтэд хаана.
revoke all on function public.get_cron_secret()        from public, anon, authenticated;
revoke all on function public.unsigned_today_emails()  from public, anon, authenticated;
