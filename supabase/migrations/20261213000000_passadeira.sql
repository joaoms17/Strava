-- Passadeira da secretária (rules/passos.ts): a distância do dia, escrita à
-- mão no Hoje. Os passos estimados somam-se aos do relógio (que quase não os
-- conta, com o braço parado no teclado). Coluna à parte dos passos do
-- relógio: as sincronizações (intervals.icu, Atalho) não lhe mexem. Não
-- entra nas calorias.
alter table public.health_daily add column if not exists treadmill_km numeric(5, 2)
  check (treadmill_km is null or (treadmill_km >= 0 and treadmill_km <= 40));

insert into public.schema_version (id, version) values (true, 20261213000000)
on conflict (id) do update
  set version = greatest(public.schema_version.version, excluded.version),
      applied_at = now();
