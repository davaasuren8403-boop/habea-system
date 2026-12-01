-- Ажилтны бүлэг ба зааврын хамрах бүлэг
-- schema.sql, schema_multi.sql-ийн дараа ажиллуулна.

alter table public.profiles add column if not exists staff_group text;
alter table public.documents add column if not exists audience text[];  -- null/хоосон = бүх ажилтан

-- Нэгдэхдээ бүлгээ сонгоно (хуучин 3 параметртэй хувилбарыг орлоно)
drop function if exists public.join_school(text, text, text);
create or replace function public.join_school(p_code text, p_name text, p_position text, p_group text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_school public.schools%rowtype;
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'Нэвтрээгүй байна';
  end if;
  select * into v_school from public.schools where join_code = lower(trim(p_code));
  if v_school.id is null then
    raise exception 'Сургуулийн код буруу байна';
  end if;
  if not public.school_ok(v_school.id) then
    raise exception 'Сургуулийн лицензийн хугацаа дууссан эсвэл идэвхгүй байна';
  end if;
  select count(*) into v_count from public.profiles where school_id = v_school.id;
  if v_count >= v_school.staff_limit then
    raise exception 'Сургуулийн ажилтны хязгаарт хүрсэн байна';
  end if;
  insert into public.profiles (id, school_id, full_name, position, role, staff_group)
  values (auth.uid(), v_school.id, trim(p_name), nullif(trim(p_position), ''), 'staff', nullif(trim(p_group), ''))
  on conflict (id) do nothing;
end;
$$;

-- Бүлэг солих: өөрийн бүлэг, эсвэл админ өөрийн сургуулийн ажилтных
create or replace function public.set_staff_group(p_user uuid, p_group text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Нэвтрээгүй байна';
  end if;
  if p_user = auth.uid() or public.is_admin() then
    update public.profiles set staff_group = nullif(trim(p_group), '')
    where id = p_user and school_id = public.my_school();
  else
    raise exception 'Эрх хүрэхгүй';
  end if;
end;
$$;

revoke all on function public.join_school(text, text, text, text) from public, anon;
revoke all on function public.set_staff_group(uuid, text) from public, anon;
grant execute on function public.join_school(text, text, text, text) to authenticated;
grant execute on function public.set_staff_group(uuid, text) to authenticated;
