-- ============================================================
-- TRASH / LITTER COMMUNITY FEATURE
-- Run this in your Supabase SQL Editor (project pexkoxqazawomgvhjure)
-- Adds trash reports + cleanup events + photo storage + RLS.
-- ============================================================

-- ---------- 1. Trash reports ----------
create table if not exists public.trash_reports (
  id uuid default gen_random_uuid() primary key,
  submitter_id uuid references auth.users(id) on delete set null,
  title text not null,
  description text,
  report_type text not null default 'trash_spot'
    check (report_type in ('trash_spot','littering_incident','overflowing_bin','dumped_waste','other')),
  trash_type text not null default 'mixed'
    check (trash_type in ('plastic','food_waste','paper','glass','metal','cigarette','mixed','hazardous','other')),
  severity text not null default 'moderate'
    check (severity in ('low','moderate','high','critical')),
  photo_url text not null,
  photo_path text,
  latitude double precision,
  longitude double precision,
  location_name text,
  route_name text,
  status text not null default 'reported'
    check (status in ('reported','verified','cleanup_scheduled','cleaned','dismissed')),
  share_to_community boolean not null default true,
  report_to_organization boolean not null default false,
  organization_name text,
  organization_contact text,
  photo_shows_no_people boolean not null default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.trash_reports enable row level security;

drop policy if exists "Read shared trash reports" on public.trash_reports;
create policy "Read shared trash reports"
  on public.trash_reports for select to authenticated
  using (share_to_community or submitter_id = auth.uid());

drop policy if exists "Create own trash reports" on public.trash_reports;
create policy "Create own trash reports"
  on public.trash_reports for insert to authenticated
  with check (submitter_id = auth.uid() and photo_shows_no_people);

drop policy if exists "Update own trash reports" on public.trash_reports;
create policy "Update own trash reports"
  on public.trash_reports for update to authenticated
  using (submitter_id = auth.uid()) with check (submitter_id = auth.uid());

drop policy if exists "Delete own trash reports" on public.trash_reports;
create policy "Delete own trash reports"
  on public.trash_reports for delete to authenticated
  using (submitter_id = auth.uid());

-- ---------- 2. Cleanup events ----------
create table if not exists public.cleanup_events (
  id uuid default gen_random_uuid() primary key,
  report_id uuid references public.trash_reports(id) on delete set null,
  organizer_id uuid references auth.users(id) on delete cascade,
  title text not null,
  description text,
  location_name text,
  latitude double precision,
  longitude double precision,
  event_at timestamp with time zone,
  max_participants integer check (max_participants is null or max_participants > 0),
  status text not null default 'open'
    check (status in ('open','full','completed','cancelled')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.cleanup_events enable row level security;

drop policy if exists "Cleanup events readable by authenticated" on public.cleanup_events;
create policy "Cleanup events readable by authenticated"
  on public.cleanup_events for select to authenticated using (true);

drop policy if exists "Create own cleanup events" on public.cleanup_events;
create policy "Create own cleanup events"
  on public.cleanup_events for insert to authenticated
  with check (organizer_id = auth.uid());

drop policy if exists "Update own cleanup events" on public.cleanup_events;
create policy "Update own cleanup events"
  on public.cleanup_events for update to authenticated
  using (organizer_id = auth.uid()) with check (organizer_id = auth.uid());

drop policy if exists "Delete own cleanup events" on public.cleanup_events;
create policy "Delete own cleanup events"
  on public.cleanup_events for delete to authenticated
  using (organizer_id = auth.uid());

-- ---------- 3. Event attendees ----------
create table if not exists public.cleanup_event_attendees (
  event_id uuid references public.cleanup_events(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  joined_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (event_id, user_id)
);

alter table public.cleanup_event_attendees enable row level security;

drop policy if exists "Attendees readable by authenticated" on public.cleanup_event_attendees;
create policy "Attendees readable by authenticated"
  on public.cleanup_event_attendees for select to authenticated using (true);

drop policy if exists "Join events as self" on public.cleanup_event_attendees;
create policy "Join events as self"
  on public.cleanup_event_attendees for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Leave events as self" on public.cleanup_event_attendees;
create policy "Leave events as self"
  on public.cleanup_event_attendees for delete to authenticated
  using (user_id = auth.uid());

-- ---------- 4. Storage bucket for trash photos ----------
insert into storage.buckets (id, name, public)
values ('trash-photos', 'trash-photos', true)
on conflict (id) do nothing;

drop policy if exists "Public can view trash photos" on storage.objects;
create policy "Public can view trash photos"
  on storage.objects for select using (bucket_id = 'trash-photos');

drop policy if exists "Authenticated users can upload trash photos" on storage.objects;
create policy "Authenticated users can upload trash photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'trash-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own trash photos" on storage.objects;
create policy "Users can delete own trash photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'trash-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
