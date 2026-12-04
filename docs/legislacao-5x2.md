# Escala 5x2 (Emenda Constitucional nº 141/2026)

Análise para o gerador de escalas. **Não é parecer jurídico**: os pontos marcados "validar com o contador" precisam de confirmação antes de valer como regra da casa.

## O que a emenda muda (resumo do texto lido no Planalto)
- Passam a ser **2 dias de repouso por semana**, sendo um deles, preferencialmente, o domingo.
- Duração semanal: **42 h** a partir da vigência e **40 h a partir de 16/12/2027**.
- Jornada diária acima de 8 h só por **acordo ou convenção coletiva** (a casa não tem convenção).
- Vigência: 16/12/2026.

## Decisões do dono (Fabio)
1. O sistema passa a gerar 5x2 para meses a partir de **janeiro/2027**. Dezembro/2026 continua 6x1 (por escolha da casa, inclusive 16 a 31/12).
2. As 2 folgas da semana **nunca são seguidas**.
3. Cada pessoa tem **1 domingo de folga por mês**, e esse domingo conta como uma das 2 folgas da semana.
4. O 5x2 vale já em **sexta 01/01/2027**, sem semana de transição separada. A semana de 28/12 a 03/01 é do mês de dezembro (6x1, 1 repouso); o trecho de 01 a 03/01 recebe o 2º repouso na escala de janeiro (`trechoDeTransicao`). A partir de segunda 04/01 as semanas são 5x2 inteiras. Dezembro continua 6x1, inclusive 28 a 31/12.
5. Carga: **42 h semanais** (5 × 8h24 líquidas), 40 h a partir de 16/12/2027.
6. Regra de domingo alternado para mulheres (CLT, art. 386): **não implementada**, por decisão do dono. O texto compilado do Planalto ainda mostra o artigo em vigor. **Validar com o contador.**

## Onde está no código
- `src/config/legislacao.ts`: regimes por data (`REGIMES_DE_TRABALHO`) e `regimeDaSemana`.
- `src/lib/escala/motor.ts`: geração em duas fases (domingos, depois folgas), custo contra folgas seguidas e `verificarRegime` (conflitos `repouso_semanal`, `jornada_semanal_regime`, `folgas_seguidas` e aviso de jornada diária acima de 8 h).
- `src/lib/escala/dimensionamento.ts`: estimativa de quantas pessoas cada posto pede em 6x1 e em 5x2 (cartão na Escala do mês).

## Jornada adotada (aplicada no banco em 04/12/2026)
Dia 09:00–18:24 e noite 15:00–00:24, intervalo de 60 min, nas duas unidades: 8h24 líquidas por dia, 5 dias = 42 h. Antes eram 09:00–17:20 e 16:00–00:20 (7h20 líquidas). A tabela `jornadas` não tem data de vigência: o novo horário já vale para o ponto e para as escalas de dezembro (decisão do dono, app ainda em testes). Os horários no Secullum precisam ser atualizados à mão.

## Pontos em aberto
- Jornada diária acima de 8 h exige acordo ou convenção: o sistema avisa, não bloqueia.
- Confirmar o art. 386 da CLT com o contador.
- A partir de 16/12/2027 o limite cai para 40 h (8 h por dia): revisar os horários antes dessa data.
