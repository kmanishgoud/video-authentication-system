-- Schema for the video authentication system.
-- Run once in the Supabase SQL Editor of a new project.

create table if not exists public.video_sessions (
  session_id  uuid primary key,
  final_hash  text not null check (length(final_hash) = 64),
  created_at  timestamptz not null default now()
);

create table if not exists public.video_hashes (
  session_id  uuid not null references public.video_sessions (session_id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  hash        text not null check (length(hash) = 64),
  primary key (session_id, chunk_index)
);

-- Row level security: the browser uses the public anon key, so the
-- database itself must limit what that key can do.
-- Allowed: insert new fingerprints, read them back.
-- Not allowed: update or delete, so a registered fingerprint cannot be
-- rewritten from the browser to match a tampered file.
alter table public.video_sessions enable row level security;
alter table public.video_hashes  enable row level security;

create policy "anon can register sessions" on public.video_sessions
  for insert to anon with check (true);
create policy "anon can read sessions" on public.video_sessions
  for select to anon using (true);

create policy "anon can register chunks" on public.video_hashes
  for insert to anon with check (true);
create policy "anon can read chunks" on public.video_hashes
  for select to anon using (true);
