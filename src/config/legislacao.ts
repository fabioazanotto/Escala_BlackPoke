// Regime de trabalho da escala (dias de repouso e limite de horas por semana), por data.
//
// Fonte: Emenda Constitucional nº 141, de 16/10/2026 (texto lido no Planalto): art. 7º, XIII e XV; arts. 6º e 10; docs/legislacao-5x2.md.
//  - repouso semanal remunerado de 2 dias (um preferencialmente aos domingos): a emenda manda valer 2 meses após a publicação (16/12/2026);
//  - duração semanal máxima de 42 h nesse início e de 40 h um ano depois (16/12/2027).
// DECISÃO DO DONO: a escala passa ao regime novo em janeiro de 2027, já na sexta 01/01/2027. A regra vale por DATA; a semana que atravessa a virada
// (28/12 a 03/01) tem o trecho de 01 a 03/01 em 5x2 (1 repouso ali, porque dezembro já deu 1 em 6x1): ver `trechoDeTransicao` no motor.
// Os 16 dias entre 16/12/2026 e a virada ficam em 6x1 por decisão do dono: validar com o contador.
// Estes números NÃO são regra a validar na aba "Regras e feriados": vêm do texto da emenda. Confirme as datas com o contador.

export type RegimeDeTrabalho = {
  desde: string; // a partir da semana que começa nesta data (aaaa-mm-dd)
  folgasPorSemana: number;
  horasSemanaisMax: number | null; // null = o motor não confere
};

export const REGIMES_DE_TRABALHO: RegimeDeTrabalho[] = [
  { desde: "2000-01-01", folgasPorSemana: 1, horasSemanaisMax: null }, // 6x1, como até hoje
  { desde: "2027-01-01", folgasPorSemana: 2, horasSemanaisMax: 42 }, // 5x2, decisão do dono (EC 141/2026, art. 6º, I)
  { desde: "2027-12-16", folgasPorSemana: 2, horasSemanaisMax: 40 }, // EC 141/2026, art. 6º, II
];

/** Regime que vale na data informada (a segunda-feira de uma semana ou um dia qualquer). */
export function regimeDaSemana(segunda: string, regimes: RegimeDeTrabalho[] = REGIMES_DE_TRABALHO): RegimeDeTrabalho {
  let atual = regimes[0];
  for (const r of regimes) if (r.desde <= segunda) atual = r;
  return atual;
}
