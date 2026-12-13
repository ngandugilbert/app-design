-- Cloud copies of App Design projects. Each user sees only their own rows.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_user_id_idx on public.projects (user_id, updated_at desc);

-- One row per file. Deletions are tombstones (deleted = true, sha256 = '') so
-- other devices can tell "removed" apart from "never uploaded".
create table public.project_files (
  project_id uuid not null references public.projects (id) on delete cascade,
  path text not null check (char_length(path) between 1 and 400),
  content text not null default '' check (octet_length(content) <= 14000000),
  encoding text not null default 'utf8' check (encoding in ('utf8', 'base64')),
  sha256 text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (project_id, path)
);

alter table public.projects enable row level security;
alter table public.project_files enable row level security;

create policy "owners manage their projects" on public.projects
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "owners manage their project files" on public.project_files
  for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())));

revoke all on public.projects, public.project_files from anon, authenticated;
grant select, insert, update, delete on public.projects, public.project_files to authenticated;

create function public.touch_project() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  update public.projects set updated_at = now() where id = new.project_id;
  return new;
end;
$$;

create trigger project_files_touch
  before insert or update on public.project_files
  for each row execute function public.touch_project();
