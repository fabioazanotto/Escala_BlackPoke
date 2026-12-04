-- =====================================================================
-- Regra "Nunca folgam no mesmo dia" (folgas_separadas) em Regras da unidade.
-- Só amplia a lista de tipos aceitos em regras_unidade (sem tabela nem coluna nova).
-- Pode rodar mais de uma vez.
-- =====================================================================

alter table regras_unidade drop constraint if exists regras_unidade_tipo_check;
alter table regras_unidade add constraint regras_unidade_tipo_check
  check (tipo in ('folga_fixa', 'alternancia', 'dobra', 'dia_fechado', 'folgas_separadas'));
