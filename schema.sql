-- روبابيكيا: قاعدة بيانات Supabase
-- شغّل الملف ده مرة واحدة في SQL Editor بتاع مشروع Supabase

create extension if not exists "pgcrypto";

-- ===== الجداول =====

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  birth_date date,
  terms_version text,
  terms_accepted_at timestamptz,
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  description text check (char_length(description) <= 3000),
  price numeric check (price >= 0),
  category text not null,
  condition text not null check (condition in ('new', 'used')),
  area text,
  lat double precision,
  lng double precision,
  images text[] not null default '{}',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'removed')),
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.contact_requests(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);

-- ===== دوال مساعدة =====

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- إنشاء بروفايل تلقائي أول تسجيل دخول بحساب Google
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.email));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- تحديث وقت التعديل للإعلانات
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists listings_touch on public.listings;
create trigger listings_touch
  before update on public.listings
  for each row execute function public.touch_updated_at();

-- ===== RLS =====

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.contact_requests enable row level security;
alter table public.messages enable row level security;
alter table public.activity_log enable row level security;

-- البروفايلات: كل عضو يشوف بروفاته، والأدمن يشوف الكل
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
-- الطرفين بس يشوفوا رقم بعض بعد موافقة الإدارة على طلب التواصل
drop policy if exists "profiles_select_counterpart_approved" on public.profiles;
create policy "profiles_select_counterpart_approved" on public.profiles
  for select using (
    exists (select 1 from public.contact_requests r
            where r.status = 'approved'
              and ((r.buyer_id = auth.uid() and r.seller_id = profiles.id)
                or (r.seller_id = auth.uid() and r.buyer_id = profiles.id)))
  );
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid() and is_banned = false)
  with check (id = auth.uid() and is_admin = (select p.is_admin from public.profiles p where p.id = auth.uid()));
drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update using (public.is_admin());

-- الإعلانات: المنشور والمعتمد يشوفه الكل، وصاحب الإعلان والأدمن يشوفوا كل حاجة
drop policy if exists "listings_select" on public.listings;
create policy "listings_select" on public.listings
  for select using (status = 'approved' or user_id = auth.uid() or public.is_admin());
drop policy if exists "listings_insert_own" on public.listings;
create policy "listings_insert_own" on public.listings
  for insert with check (
    user_id = auth.uid() and status = 'pending'
    and exists (select 1 from public.profiles p where p.id = auth.uid()
                and p.is_banned = false and p.phone is not null and p.birth_date is not null
                and p.terms_version is not null)
  );
drop policy if exists "listings_update_own" on public.listings;
create policy "listings_update_own" on public.listings
  for update using (user_id = auth.uid() and status in ('pending', 'approved'))
  with check (user_id = auth.uid() and status = 'pending');
drop policy if exists "listings_admin_all" on public.listings;
create policy "listings_admin_all" on public.listings
  for all using (public.is_admin()) with check (public.is_admin());

-- طلبات التواصل: المشتري والبائع فقط
drop policy if exists "requests_select" on public.contact_requests;
create policy "requests_select" on public.contact_requests
  for select using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());
drop policy if exists "requests_insert_buyer" on public.contact_requests;
create policy "requests_insert_buyer" on public.contact_requests
  for insert with check (
    buyer_id = auth.uid() and status = 'pending'
    and seller_id <> auth.uid()
    and exists (select 1 from public.listings l where l.id = listing_id
                and l.status = 'approved' and l.user_id = seller_id)
  );
drop policy if exists "requests_admin_update" on public.contact_requests;
create policy "requests_admin_update" on public.contact_requests
  for update using (public.is_admin());

-- الرسايل: الطرفين بس، ولازم الطلب يكون متوافق عليه من الإدارة
drop policy if exists "messages_select" on public.messages;
create policy "messages_select" on public.messages
  for select using (
    exists (select 1 from public.contact_requests r where r.id = request_id
            and (r.buyer_id = auth.uid() or r.seller_id = auth.uid()))
    or public.is_admin()
  );
drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert" on public.messages
  for insert with check (
    sender_id = auth.uid()
    and exists (select 1 from public.contact_requests r where r.id = request_id
                and r.status = 'approved'
                and (r.buyer_id = auth.uid() or r.seller_id = auth.uid()))
  );

-- سجل النشاط: العضو يضيف ويشوف نشاطه، والأدمن يشوف الكل
drop policy if exists "activity_insert_own" on public.activity_log;
create policy "activity_insert_own" on public.activity_log
  for insert with check (user_id = auth.uid());
drop policy if exists "activity_select" on public.activity_log;
create policy "activity_select" on public.activity_log
  for select using (user_id = auth.uid() or public.is_admin());

-- ===== رقم الواتس بيظهر بعد موافقة الإدارة فقط =====
-- security_invoker = true عشان الـ RLS يتطبق على الـ view كمان
create or replace view public.approved_contacts with (security_invoker = true) as
  select r.id as request_id, r.listing_id, r.buyer_id, r.seller_id,
         ps.phone as seller_phone, pb.phone as buyer_phone
  from public.contact_requests r
  join public.profiles ps on ps.id = r.seller_id
  join public.profiles pb on pb.id = r.buyer_id
  where r.status = 'approved';

-- ===== صور الإعلانات (Storage) =====
-- من لوحة Supabase: Storage ← New bucket ← اسمه listings ← Public bucket: ✔
-- وبعدين شغّل السياسات دي:
insert into storage.buckets (id, name, public) values ('listings', 'listings', true)
  on conflict (id) do nothing;
drop policy if exists "listings_images_read" on storage.objects;
create policy "listings_images_read" on storage.objects
  for select using (bucket_id = 'listings');
drop policy if exists "listings_images_upload" on storage.objects;
create policy "listings_images_upload" on storage.objects
  for insert with check (
    bucket_id = 'listings' and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "listings_images_delete_own" on storage.objects;
create policy "listings_images_delete_own" on storage.objects
  for delete using (
    bucket_id = 'listings' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ===== فهارس =====
create index if not exists listings_status_idx on public.listings (status, created_at desc);
create index if not exists listings_category_idx on public.listings (category);
create index if not exists activity_user_idx on public.activity_log (user_id, created_at desc);

-- ===== أول أدمن =====
-- بعد ما تسجل دخول بالإيميل بتاع الإدارة بـ Google مرة واحدة، شغّل السطر ده
-- مع تغيير الإيميل:
-- update public.profiles set is_admin = true where email = 'eng.mohamed.elsify@gmail.com';
