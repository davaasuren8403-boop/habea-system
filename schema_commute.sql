-- Гэр–ажлын замын ХАБЭА: маршрут, постер зураг, сургуулийн байршил
-- schema.sql, schema_multi.sql, schema_groups.sql-ийн дараа ажиллуулна.

-- 1. Сургуулийн (ажлын) байршил
alter table public.schools add column if not exists work_lat double precision;
alter table public.schools add column if not exists work_lng double precision;
alter table public.schools add column if not exists work_name text;

-- 2. Зааварт зураг, төрөл, тээврийн хэлбэр
alter table public.documents add column if not exists image_url text;
alter table public.documents add column if not exists kind text not null default 'general';
alter table public.documents add column if not exists commute_mode text;
alter table public.documents drop constraint if exists documents_kind_chk;
alter table public.documents add constraint documents_kind_chk check (kind in ('general','commute'));
alter table public.documents drop constraint if exists documents_mode_chk;
alter table public.documents add constraint documents_mode_chk
  check (commute_mode is null or commute_mode in ('walk','car','bus','bike'));

-- 3. Ажилтны маршрутын хураангуй (яг гэрийн хаяг хадгалахгүй: ~1 км-ийн нарийвчлал)
create table if not exists public.commute_routes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  mode text not null check (mode in ('walk','car','bus','bike')),
  area_lat numeric(6,2) not null,
  area_lng numeric(6,2) not null,
  distance_m int not null check (distance_m >= 0),
  duration_min int not null check (duration_min >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists idx_commute_school on public.commute_routes(school_id);
alter table public.commute_routes enable row level security;

drop policy if exists commute_select on public.commute_routes;
create policy commute_select on public.commute_routes
  for select to authenticated
  using (user_id = auth.uid() or (school_id = public.my_school() and public.is_admin()));
-- insert/update/delete policy байхгүй: зөвхөн доорх RPC-ээр бичнэ.

create or replace function public.save_my_route(
  p_mode text, p_lat double precision, p_lng double precision, p_distance int, p_duration int
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_school uuid := public.my_school();
begin
  if auth.uid() is null or v_school is null then
    raise exception 'Нэвтрээгүй эсвэл сургуульд нэгдээгүй байна';
  end if;
  if p_mode not in ('walk','car','bus','bike') then
    raise exception 'Тээврийн хэлбэр буруу байна';
  end if;
  insert into public.commute_routes (user_id, school_id, mode, area_lat, area_lng, distance_m, duration_min, updated_at)
  values (auth.uid(), v_school, p_mode, round(p_lat::numeric, 2), round(p_lng::numeric, 2),
          greatest(p_distance, 0), greatest(p_duration, 0), now())
  on conflict (user_id) do update
    set mode = excluded.mode, area_lat = excluded.area_lat, area_lng = excluded.area_lng,
        distance_m = excluded.distance_m, duration_min = excluded.duration_min, updated_at = now();
end;
$$;

create or replace function public.set_school_location(p_lat double precision, p_lng double precision, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Эрх хүрэхгүй';
  end if;
  update public.schools
    set work_lat = p_lat, work_lng = p_lng, work_name = nullif(trim(p_name), '')
  where id = public.my_school();
end;
$$;

revoke all on function public.save_my_route(text, double precision, double precision, int, int) from public, anon;
revoke all on function public.set_school_location(double precision, double precision, text) from public, anon;
grant execute on function public.save_my_route(text, double precision, double precision, int, int) to authenticated;
grant execute on function public.set_school_location(double precision, double precision, text) to authenticated;

-- 4. Постерийн зургийн сан (нийтэд харагдана, зөвхөн сургуулийн админ оруулна)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('posters', 'posters', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/png','image/jpeg','image/webp'];

drop policy if exists posters_insert on storage.objects;
create policy posters_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'posters' and public.is_admin()
              and (storage.foldername(name))[1] = public.my_school()::text);
drop policy if exists posters_delete on storage.objects;
create policy posters_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'posters' and public.is_admin()
         and (storage.foldername(name))[1] = public.my_school()::text);
