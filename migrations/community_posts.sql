-- ============================================================
-- SOCIAL COMMUNITY FEATURE
-- Posts + optional photos + questions + replies + likes + members
-- Run in Supabase SQL Editor. Members list exposes display_name only.
-- ============================================================

-- ---------- Community posts ----------
create table if not exists public.community_posts (
  id uuid default gen_random_uuid() primary key,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null default '',
  image_url text,
  image_path text,
  post_type text not null default 'post'
    check (post_type in ('post','question')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.community_posts enable row level security;

drop policy if exists "Community posts readable by authenticated" on public.community_posts;
create policy "Community posts readable by authenticated"
  on public.community_posts for select to authenticated using (true);

drop policy if exists "Create own community posts" on public.community_posts;
create policy "Create own community posts"
  on public.community_posts for insert to authenticated
  with check (author_id = auth.uid());

drop policy if exists "Update own community posts" on public.community_posts;
create policy "Update own community posts"
  on public.community_posts for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "Delete own community posts" on public.community_posts;
create policy "Delete own community posts"
  on public.community_posts for delete to authenticated
  using (author_id = auth.uid());

-- ---------- Comments / answers ----------
create table if not exists public.community_comments (
  id uuid default gen_random_uuid() primary key,
  post_id uuid references public.community_posts(id) on delete cascade not null,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.community_comments enable row level security;

drop policy if exists "Community comments readable by authenticated" on public.community_comments;
create policy "Community comments readable by authenticated"
  on public.community_comments for select to authenticated using (true);

drop policy if exists "Create own community comments" on public.community_comments;
create policy "Create own community comments"
  on public.community_comments for insert to authenticated
  with check (author_id = auth.uid());

drop policy if exists "Update own community comments" on public.community_comments;
create policy "Update own community comments"
  on public.community_comments for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "Delete own community comments" on public.community_comments;
create policy "Delete own community comments"
  on public.community_comments for delete to authenticated
  using (author_id = auth.uid());

-- ---------- Likes ----------
create table if not exists public.community_likes (
  post_id uuid references public.community_posts(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (post_id, user_id)
);

alter table public.community_likes enable row level security;

drop policy if exists "Community likes readable by authenticated" on public.community_likes;
create policy "Community likes readable by authenticated"
  on public.community_likes for select to authenticated using (true);

drop policy if exists "Like as self" on public.community_likes;
create policy "Like as self"
  on public.community_likes for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Remove own like" on public.community_likes;
create policy "Remove own like"
  on public.community_likes for delete to authenticated
  using (user_id = auth.uid());

-- ---------- Storage: community photos ----------
insert into storage.buckets (id, name, public)
values ('community-photos', 'community-photos', true)
on conflict (id) do nothing;

drop policy if exists "Public can view community photos" on storage.objects;
create policy "Public can view community photos"
  on storage.objects for select using (bucket_id = 'community-photos');

drop policy if exists "Authenticated users can upload community photos" on storage.objects;
create policy "Authenticated users can upload community photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'community-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can update own community photos" on storage.objects;
create policy "Users can update own community photos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'community-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own community photos" on storage.objects;
create policy "Users can delete own community photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'community-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Ensure profiles created automatically have a safe public display name.
update public.profiles
set display_name = coalesce(nullif(trim(display_name), ''), 'Trekker')
where display_name is null or trim(display_name) = '';
