-- EasyPOS: ส่วนเพิ่มสำหรับแจ้งเตือน LINE (รันครั้งเดียวใน SQL Editor ถ้าเคยรัน schema.sql ไปก่อนแล้ว)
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
