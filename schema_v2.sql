-- روبابيكيا: تحديث 2 (إحصائيات + عداد مشاهدات)
-- شغّل الملف ده مرة واحدة بعد schema.sql

-- عداد مشاهدات لكل إعلان
alter table public.listings add column if not exists views integer not null default 0;

-- تسجيل زيارات الموقع (بدون بيانات شخصية: معرف جهاز عشوائي + الصفحة)
create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  visitor_id text not null,
  path text,
  user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.site_visits enable row level security;

drop policy if exists "visits_insert_all" on public.site_visits;
create policy "visits_insert_all" on public.site_visits
  for insert with check (true);

drop policy if exists "visits_admin_select" on public.site_visits;
create policy "visits_admin_select" on public.site_visits
  for select using (public.is_admin());

create index if not exists site_visits_created_idx on public.site_visits (created_at desc);

-- زيادة عداد المشاهدات لإعلان معتمد (أي زائر يقدر يستدعيها)
create or replace function public.increment_listing_view(lid uuid)
returns void language sql security definer set search_path = public as $$
  update public.listings set views = views + 1 where id = lid and status = 'approved';
$$;
grant execute on function public.increment_listing_view(uuid) to anon, authenticated;

-- كل الإحصائيات للأدمن في دالة واحدة
create or replace function public.admin_stats()
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return json_build_object(
    'users_total', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'listings_pending', (select count(*) from public.listings where status = 'pending'),
    'listings_approved', (select count(*) from public.listings where status = 'approved'),
    'listings_rejected', (select count(*) from public.listings where status = 'rejected'),
    'requests_pending', (select count(*) from public.contact_requests where status = 'pending'),
    'visits_today', (select count(distinct visitor_id) from public.site_visits where created_at >= date_trunc('day', now())),
    'visits_7d', (select count(distinct visitor_id) from public.site_visits where created_at > now() - interval '7 days'),
    'views_total', (select coalesce(sum(views), 0) from public.listings),
    'top_listings', (select coalesce(json_agg(t), '[]'::json) from (
        select id, title, views from public.listings
        where status = 'approved' order by views desc limit 5) t),
    'categories', (select coalesce(json_agg(c), '[]'::json) from (
        select category, count(*) as n from public.listings
        where status = 'approved' group by category order by n desc) c),
    'daily', (select coalesce(json_agg(d order by d.day), '[]'::json) from (
        select g::date as day,
               (select count(distinct v.visitor_id) from public.site_visits v
                where v.created_at::date = g::date) as visitors
        from generate_series(current_date - 13, current_date, interval '1 day') g) d)
  );
end;
$$;
grant execute on function public.admin_stats() to authenticated;
