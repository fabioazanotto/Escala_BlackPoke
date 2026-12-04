// Quantas pessoas cada posto pede em 6x1 e em 5x2 (EC 141/2026). Funções puras (testadas).
// Conta só a função PRINCIPAL de cada pessoa, sem férias, afastamentos nem dias de unidade fechada: é uma estimativa para planejar equipe, não a escala.

import type { CoberturaMotor, ColaboradorMotor, Turno } from "./tipos";

export type Necessidade = {
  turno: Turno;
  funcaoId: string;
  pessoasPorSemana: number; // soma, nos 7 dias da semana, do número ideal de pessoas no posto
  precisa6x1: number;
  precisa5x2: number;
  tem: number;
  falta5x2: number;
};

export function dimensionar(colaboradores: Pick<ColaboradorMotor, "turno" | "funcaoPrincipalId">[], cobertura: CoberturaMotor[]): Necessidade[] {
  const chaves = new Set(cobertura.map((c) => `${c.turno}|${c.funcaoId}`));
  const lista: Necessidade[] = [];
  for (const k of [...chaves].sort()) {
    const [turno, funcaoId] = k.split("|") as [Turno, string];
    let semana = 0;
    for (let dow = 0; dow < 7; dow++) {
      const linhas = cobertura.filter((c) => c.turno === turno && c.funcaoId === funcaoId && (c.diaSemana === dow || c.diaSemana === null));
      // A linha específica do dia vale mais que a linha "todos os dias".
      const especifica = linhas.find((c) => c.diaSemana === dow);
      semana += (especifica ?? linhas[0])?.ideal ?? 0;
    }
    const tem = colaboradores.filter((c) => c.turno === turno && c.funcaoPrincipalId === funcaoId).length;
    const precisa6x1 = Math.ceil(semana / 6);
    const precisa5x2 = Math.ceil(semana / 5);
    lista.push({ turno, funcaoId, pessoasPorSemana: semana, precisa6x1, precisa5x2, tem, falta5x2: Math.max(0, precisa5x2 - tem) });
  }
  return lista;
}
