// Quem está escalado para trabalhar em cada dia, por turno (visão "Escalados"). Funções puras (testadas).

import type { Celulas, Turno } from "./tipos";

export type Escalado = { id: string; nome: string; dobra: boolean };
export type EscaladosDoDia = Record<Turno, Escalado[]>;

/**
 * Trabalha no próprio turno quando a situação é "trabalha"; quem dobra aparece nos dois turnos.
 * Folga, domingo de descanso, férias, afastamento, indisponibilidade e fora do vínculo não entram. Ordem alfabética.
 */
export function escaladosDoDia(
  colaboradores: { id: string; nome: string; turno: Turno }[],
  celulas: Celulas,
  data: string,
  filtro: Set<string> | null = null,
): EscaladosDoDia {
  const lista: EscaladosDoDia = { dia: [], noite: [] };
  for (const c of colaboradores) {
    if (filtro && !filtro.has(c.id)) continue;
    const situacao = celulas[c.id]?.[data];
    if (situacao === "trabalha") lista[c.turno].push({ id: c.id, nome: c.nome, dobra: false });
    else if (situacao === "dobra") {
      lista.dia.push({ id: c.id, nome: c.nome, dobra: true });
      lista.noite.push({ id: c.id, nome: c.nome, dobra: true });
    }
  }
  for (const t of ["dia", "noite"] as const) lista[t].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id));
  return lista;
}
