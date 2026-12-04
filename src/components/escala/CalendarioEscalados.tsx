"use client";

import { dataBR, paraData } from "@/lib/datas";
import { escaladosDoDia, type Escalado } from "@/lib/escala/escalados";
import type { ResultadoMotor, Turno } from "@/lib/escala/tipos";

const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function Bloco({ rotulo, pessoas }: { rotulo: string; pessoas: Escalado[] }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{rotulo} · {pessoas.length}</p>
      {pessoas.length === 0 ? (
        <p className="text-neutral-400">—</p>
      ) : (
        <ul className="leading-snug text-neutral-900">
          {pessoas.map((p) => (
            <li key={p.id}>
              {p.nome}
              {p.dobra && <span className="ml-1 rounded bg-pink-100 px-1 text-[10px] font-medium text-pink-900">dobra</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Calendário do mês com os nomes de quem está escalado para trabalhar em cada dia, separados em Dia e Noite. */
export function CalendarioEscalados({
  dias,
  resultado,
  colaboradores,
  filtro,
  diaSelecionado,
  aoClicarDia,
}: {
  dias: string[];
  resultado: ResultadoMotor;
  colaboradores: { id: string; nome: string; turno: Turno }[];
  filtro: Set<string> | null; // null = todos
  diaSelecionado: string | null;
  aoClicarDia: (data: string) => void;
}) {
  const deslocamento = (paraData(dias[0]).getDay() + 6) % 7; // semana começa na segunda

  return (
    <div className="rolagem overflow-x-auto">
      <div className="larg-impressao min-w-[860px]">
        <div className="grid grid-cols-7 gap-px rounded-t-xl border border-b-0 border-neutral-200 bg-neutral-200 text-center text-xs font-semibold text-neutral-600">
          {SEMANA.map((s) => (
            <div key={s} className="bg-neutral-50 py-2">{s}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px rounded-b-xl border border-neutral-200 bg-neutral-200">
          {Array.from({ length: deslocamento }, (_, i) => (
            <div key={`v${i}`} className="min-h-28 bg-neutral-50" />
          ))}
          {dias.map((d) => {
            const fechado = resultado.fechados.includes(d);
            const feriado = resultado.feriados.includes(d);
            const e = escaladosDoDia(colaboradores, resultado.celulas, d, filtro);
            const selecionado = diaSelecionado === d;
            return (
              <button
                key={d}
                onClick={() => aoClicarDia(d)}
                aria-label={`${dataBR(d)}: ${fechado ? "unidade sem funcionamento" : `${e.dia.length} no dia e ${e.noite.length} na noite`}`}
                className={`cel-imp flex min-h-28 flex-col gap-2 bg-white p-2 text-left text-xs hover:bg-neutral-50 ${selecionado ? "outline outline-2 -outline-offset-2 outline-neutral-900" : ""}`}
              >
                <span className="flex items-center justify-between">
                  <span className={`text-sm font-semibold ${paraData(d).getDay() === 0 ? "text-purple-800" : ""}`}>{d.slice(8)}</span>
                  <span className="flex gap-1">
                    {feriado && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">feriado</span>}
                    {fechado && <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">fechada</span>}
                  </span>
                </span>
                {!fechado && (
                  <>
                    <Bloco rotulo="Dia" pessoas={e.dia} />
                    <Bloco rotulo="Noite" pessoas={e.noite} />
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
