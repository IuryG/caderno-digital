-- Caderno digital — sincronização e backup
-- Rode isto uma vez no SQL Editor do projeto Supabase (oefinyflomvlaeqxmqzt).
-- É idempotente: pode rodar de novo sem quebrar nada.

-- ---------------------------------------------------------------------------
-- 1. Documentos (estado atual)
-- ---------------------------------------------------------------------------
-- Um "documento" é o índice de cadernos do aluno OU o conteúdo de uma matéria.
--   doc_key = 'cadernos-index'   → { cadernos: [...] }
--   doc_key = 'notebook:mat-12'  → { notes, shapes, viewport, maxZ }

create table if not exists public.documents (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  doc_key    text        not null,
  data       jsonb       not null,
  version    bigint      not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_key)
);

-- ---------------------------------------------------------------------------
-- 2. Histórico (rede de segurança)
-- ---------------------------------------------------------------------------
-- Toda vez que um documento é sobrescrito, a versão ANTERIOR cai aqui.
-- É isto que garante que o aluno não perde meses de estudo por um acidente.

create table if not exists public.document_history (
  id         bigserial   primary key,
  user_id    uuid        not null references auth.users(id) on delete cascade,
  doc_key    text        not null,
  data       jsonb       not null,
  version    bigint      not null,
  created_at timestamptz not null default now()
);

create index if not exists document_history_lookup_idx
  on public.document_history (user_id, doc_key, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Trigger: versiona e arquiva a versão antiga
-- ---------------------------------------------------------------------------

create or replace function public.archive_document_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- não arquiva salvamentos que não mudaram nada
  if old.data is not distinct from new.data then
    return old;
  end if;

  insert into public.document_history (user_id, doc_key, data, version)
  values (old.user_id, old.doc_key, old.data, old.version);

  new.version    := old.version + 1;
  new.updated_at := now();

  -- mantém só os 40 snapshots mais recentes por documento
  delete from public.document_history
  where id in (
    select id from public.document_history
    where user_id = old.user_id and doc_key = old.doc_key
    order by created_at desc
    offset 40
  );

  return new;
end;
$$;

drop trigger if exists documents_archive_version on public.documents;
create trigger documents_archive_version
  before update on public.documents
  for each row execute function public.archive_document_version();

-- ---------------------------------------------------------------------------
-- 4. RLS — cada aluno só enxerga o que é dele
-- ---------------------------------------------------------------------------

alter table public.documents        enable row level security;
alter table public.document_history enable row level security;

drop policy if exists "documents: dono lê"      on public.documents;
drop policy if exists "documents: dono escreve" on public.documents;
drop policy if exists "documents: dono altera"  on public.documents;
drop policy if exists "documents: dono apaga"   on public.documents;

create policy "documents: dono lê"      on public.documents for select using (auth.uid() = user_id);
create policy "documents: dono escreve" on public.documents for insert with check (auth.uid() = user_id);
create policy "documents: dono altera"  on public.documents for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "documents: dono apaga"   on public.documents for delete using (auth.uid() = user_id);

drop policy if exists "history: dono lê"    on public.document_history;
drop policy if exists "history: dono apaga" on public.document_history;

-- histórico é só leitura pelo cliente; quem escreve é o trigger
create policy "history: dono lê"    on public.document_history for select using (auth.uid() = user_id);
create policy "history: dono apaga" on public.document_history for delete using (auth.uid() = user_id);
