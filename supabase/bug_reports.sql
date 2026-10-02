-- Caderno digital — reporte de bugs
-- Rode no SQL Editor do Supabase, depois de schema.sql. É idempotente.

-- ---------------------------------------------------------------------------
-- 1. Os reportes
-- ---------------------------------------------------------------------------

create table if not exists public.bug_reports (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  description text        not null,
  attachments jsonb       not null default '[]'::jsonb,  -- [{path, name, type, size}]
  diagnostics jsonb       not null default '{}'::jsonb,  -- navegador, tela, versão
  status      text        not null default 'aberto',
  created_at  timestamptz not null default now()
);

create index if not exists bug_reports_recentes_idx
  on public.bug_reports (created_at desc);

alter table public.bug_reports enable row level security;

drop policy if exists "bug: aluno cria o seu"  on public.bug_reports;
drop policy if exists "bug: aluno vê o seu"    on public.bug_reports;

-- O aluno só cria e lê os próprios reportes. Para ver todos, use o painel do
-- Supabase (service role), que ignora RLS.
create policy "bug: aluno cria o seu" on public.bug_reports
  for insert with check (auth.uid() = user_id);
create policy "bug: aluno vê o seu"   on public.bug_reports
  for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2. Bucket dos anexos (prints e vídeos do bug)
-- ---------------------------------------------------------------------------
-- Privado: quem lê os anexos é você, pelo painel. O caminho de cada arquivo
-- começa com o id do aluno, e é isso que as policies abaixo checam.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bug-reports', 'bug-reports', false,
  26214400,   -- 25 MB por arquivo
  array['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
)
on conflict (id) do update
  set file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "bug anexos: aluno envia no seu" on storage.objects;
drop policy if exists "bug anexos: aluno lê o seu"     on storage.objects;

create policy "bug anexos: aluno envia no seu" on storage.objects
  for insert with check (
    bucket_id = 'bug-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "bug anexos: aluno lê o seu" on storage.objects
  for select using (
    bucket_id = 'bug-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
