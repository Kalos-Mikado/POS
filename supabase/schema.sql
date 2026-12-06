-- EasyPOS cloud schema
-- รันไฟล์นี้ครั้งเดียวใน Supabase: Dashboard → SQL Editor → New query → วางทั้งหมด → Run
--
-- แนวคิด
-- * 1 ร้าน (สาขา) = 1 บัญชี Supabase Auth (ล็อกอินด้วย "รหัสร้าน" + "รหัสผ่านร้าน")
-- * ทุกเครื่องของร้านล็อกอินด้วยบัญชีเดียวกัน → shop_id = auth.uid()
-- * RLS บังคับให้แต่ละร้านเห็น/แก้ได้เฉพาะข้อมูลของตัวเอง
-- * ข้อมูลทุกตารางของแอปเก็บในตาราง records ตัวเดียว (tbl + id + data jsonb)
--   แอปทำงานออฟไลน์ด้วย IndexedDB แล้วซิงก์ขึ้น/ลงตาราง records

-- ---------------------------------------------------------------------------
-- records: ข้อมูลทั้งหมดของร้าน
-- ---------------------------------------------------------------------------
create table if not exists public.records (
  shop_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  tbl        text        not null,
  id         bigint      not null,
  data       jsonb,
  deleted    boolean     not null default false,
  device_no  integer,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (shop_id, tbl, id)
);

create index if not exists records_shop_updated on public.records (shop_id, updated_at);

alter table public.records enable row level security;

drop policy if exists "records: own shop" on public.records;
create policy "records: own shop" on public.records
  for all to authenticated
  using (shop_id = auth.uid())
  with check (shop_id = auth.uid());

-- เวลาแก้ไขล่าสุดใช้นาฬิกาเซิร์ฟเวอร์เสมอ (นาฬิกาแต่ละเครื่องอาจไม่ตรงกัน)
create or replace function public.records_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  new.shop_id := auth.uid();
  return new;
end $$;

drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.records_touch();

-- ---------------------------------------------------------------------------
-- devices: เครื่องที่เข้าร่วมร้าน (เจ้าของถอดเครื่องออกได้)
-- ---------------------------------------------------------------------------
create table if not exists public.devices (
  shop_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  device_no  integer     not null,
  name       text        not null,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  revoked    boolean     not null default false,
  primary key (shop_id, device_no)
);

alter table public.devices enable row level security;

drop policy if exists "devices: own shop" on public.devices;
create policy "devices: own shop" on public.devices
  for all to authenticated
  using (shop_id = auth.uid())
  with check (shop_id = auth.uid());

-- ลงทะเบียนเครื่องใหม่ และให้เลขเครื่องที่ไม่ซ้ำ (ใช้สร้าง id ข้อมูลที่ไม่ชนกันข้ามเครื่อง)
create or replace function public.register_device(p_name text, p_device_no integer default null)
returns integer
language plpgsql security invoker as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  -- ป้องกันสองเครื่องลงทะเบียนพร้อมกันแล้วได้เลขซ้ำ
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if p_device_no is not null then
    n := p_device_no;
  else
    select coalesce(max(device_no), 0) + 1 into n from public.devices where shop_id = auth.uid();
  end if;
  if n > 8000 then
    raise exception 'too many devices';
  end if;
  insert into public.devices (shop_id, device_no, name) values (auth.uid(), n, p_name)
  on conflict (shop_id, device_no) do update set name = excluded.name, revoked = false, last_seen = now();
  return n;
end $$;

grant execute on function public.register_device(text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- สิทธิ์ของผู้ที่ล็อกอินแล้ว (โปรเจกต์ใหม่ของ Supabase ไม่ให้สิทธิ์อัตโนมัติ) — RLS ยังจำกัดให้เห็นแค่ร้านตัวเอง
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.records to authenticated;
grant select, insert, update, delete on public.devices to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: แจ้งเครื่องอื่นทันทีเมื่อมีข้อมูลเปลี่ยน (RLS ยังมีผล)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'records'
  ) then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- line_config: token ของ LINE Official Account ของแต่ละร้าน (ใช้โดย Edge Function "line-notify")
-- ---------------------------------------------------------------------------
create table if not exists public.line_config (
  shop_id    uuid        primary key default auth.uid() references auth.users (id) on delete cascade,
  token      text        not null,
  updated_at timestamptz not null default now()
);

alter table public.line_config enable row level security;

drop policy if exists "line_config: own shop" on public.line_config;
create policy "line_config: own shop" on public.line_config
  for all to authenticated
  using (shop_id = auth.uid())
  with check (shop_id = auth.uid());

grant select, insert, update, delete on public.line_config to authenticated;
