-- Rode isto uma vez no SQL Editor do Supabase.
-- Cria a tabela onde fica o documento de cada usuário e garante que
-- cada pessoa só consegue ler e gravar a própria linha.

create table if not exists public.finance_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.finance_state enable row level security;

drop policy if exists "dono lê" on public.finance_state;
drop policy if exists "dono cria" on public.finance_state;
drop policy if exists "dono altera" on public.finance_state;

create policy "dono lê"     on public.finance_state for select using (auth.uid() = user_id);
create policy "dono cria"   on public.finance_state for insert with check (auth.uid() = user_id);
create policy "dono altera" on public.finance_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Acesso pela API só para quem está logado; visitante anônimo não enxerga a tabela.
revoke all on public.finance_state from anon;
grant select, insert, update on public.finance_state to authenticated;
