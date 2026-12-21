// Motor de geração e avaliação de escalas mensais.
//
// Funções puras, determinísticas (mesmos dados = mesma escala) e sem acesso ao banco.
// Restrições obrigatórias: turno fixo, unidade fixa, ausências, travas do gerente e
// exigências trabalhistas VALIDADAS. Objetivos: reduzir déficits e equilibrar folgas.
// Nada é presumido: uma função só cobre outra se estiver autorizada no cadastro.

import { REGIMES_DE_TRABALHO, regimeDaSemana, type RegimeDeTrabalho } from "@/config/legislacao";
import { horaParaMinutos, inicioDaSemana, paraData, paraISO, somarDias } from "../datas";
import { descansoEntreJornadasMin, duracaoEfetivaMin, duracaoJornadaMin } from "./jornada";
import type {
  Ajuste,
  Celulas,
  ColaboradorMotor,
  Conflito,
  EntradaMotor,
  RegraMotor,
  ResultadoCobertura,
  ResultadoMotor,
  Situacao,
  Trava,
  Turno,
} from "./tipos";

// ---------------------------------------------------------------- datas

export function diasDoMes(ano: number, mes: number): string[] {
  const total = new Date(ano, mes, 0).getDate();
  return Array.from({ length: total }, (_, i) => paraISO(new Date(ano, mes - 1, i + 1)));
}

const diaDaSemana = (iso: string) => paraData(iso).getDay();
const chave = (colaboradorId: string, data: string) => `${colaboradorId}|${data}`;

/** Semanas (segunda a domingo) cuja folga pertence a este mês, com os dias candidatos dentro do mês. */
export function semanasDoMes(
  dias: string[],
  diasFolga: number[],
): { segunda: string; dias: string[]; candidatos: string[] }[] {
  const noMes = new Set(dias);
  const segundas = [...new Set(dias.map(inicioDaSemana))].sort();
  const semanas: { segunda: string; dias: string[]; candidatos: string[] }[] = [];
  for (const segunda of segundas) {
    const todos = Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
    const candidatosDaSemana = todos.filter((d) => diasFolga.includes(diaDaSemana(d)));
    const candidatos = candidatosDaSemana.filter((d) => noMes.has(d));
    // A semana pertence ao mês que contém a maior parte dos seus dias de folga.
    if (candidatos.length * 2 > candidatosDaSemana.length) {
      semanas.push({ segunda, dias: todos, candidatos });
    }
  }
  return semanas;
}

/**
 * Trecho de transição: quando o mês é o primeiro sob o regime de 2 repousos e começa no meio da semana, os dias dessa semana que estão no mês
 * (ex.: sex 01/01 a dom 03/01/2027) já seguem o regime novo. A semana toda pertence ao mês anterior (6x1), que já deu 1 repouso na parte dele;
 * este trecho precisa dar o outro. Devolve esses dias, ou null se não há transição.
 */
export function trechoDeTransicao(dias: string[], diasFolga: number[], regimes: RegimeDeTrabalho[] = REGIMES_DE_TRABALHO): string[] | null {
  const primeiro = dias[0];
  if (!primeiro || inicioDaSemana(primeiro) === primeiro) return null;
  const antes = regimeDaSemana(somarDias(primeiro, -1), regimes);
  const depois = regimeDaSemana(primeiro, regimes);
  if (antes.folgasPorSemana >= 2 || depois.folgasPorSemana < 2) return null;
  const segunda = inicioDaSemana(primeiro);
  if (semanasDoMes(dias, diasFolga).some((w) => w.segunda === segunda)) return null; // semana do próprio mês: já tem tratamento normal
  const noMes = new Set(dias);
  return Array.from({ length: 7 }, (_, i) => somarDias(segunda, i)).filter((d) => noMes.has(d));
}

// ---------------------------------------------------------------- contexto

type Exigencia = { funcaoId: string; ideal: number; minimo: number };

type RegraDobra = Extract<RegraMotor, { tipo: "dobra" }>;

type Contexto = {
  e: EntradaMotor;
  dias: string[];
  porTurno: Record<Turno, ColaboradorMotor[]>;
  colab: Map<string, ColaboradorMotor>;
  travados: Set<string>; // travas manuais do gerente
  bloqueados: Set<string>; // travas manuais + situações fixadas por regras da unidade
  fechados: Set<string>; // dias sem funcionamento
  dobras: RegraDobra[];
  folgaFixa: Map<string, number[]>; // colaborador -> dias da semana permitidos para a folga semanal
  virtual: boolean; // durante a otimização, uma dobra possível já conta na cobertura
  exigencias: (data: string, turno: Turno) => Exigencia[];
  limiteSequencia: { limite: number; peso: number };
  regimeDaSemana: (segunda: string) => RegimeDeTrabalho;
  regimeNovo: boolean; // alguma semana do mês tem 2 ou mais dias de repouso (EC 141/2026)
  diaComDoisRepousos: boolean[]; // por índice do dia do mês
  separadas: Map<string, string[]>; // colaboradorId -> pessoas com quem nunca pode folgar no mesmo dia
};

const descansa = (s: Situacao | undefined) => s === "folga" || s === "domingo";

/** Pares (A, B) que nunca folgam no mesmo dia, já expandidos pelas regras "folgas_separadas". */
function paresSeparados(regras: RegraMotor[], colaboradores: ColaboradorMotor[]): [string, string][] {
  const pares = new Map<string, [string, string]>();
  const ativos = new Set(colaboradores.map((c) => c.id));
  const juntar = (a: string, b: string) => {
    if (a === b || !ativos.has(a) || !ativos.has(b)) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    pares.set(`${x}|${y}`, [x, y]);
  };
  for (const r of regras) {
    if (r.tipo !== "folgas_separadas") continue;
    if (r.funcaoId !== undefined) {
      const daFuncao = colaboradores.filter((c) => c.funcaoPrincipalId === r.funcaoId);
      for (const a of daFuncao.filter((c) => c.turno === "dia")) for (const b of daFuncao.filter((c) => c.turno === "noite")) juntar(a.id, b.id);
    } else juntar(r.colaboradorA, r.colaboradorB);
  }
  return [...pares.values()].sort((a, b) => a.join("|").localeCompare(b.join("|")));
}

/** Folgar neste dia colocaria a pessoa de folga junto de alguém com quem ela nunca pode folgar? */
const folgaJuntaProibida = (ctx: Contexto, celulas: Celulas, id: string, d: string) =>
  (ctx.separadas.get(id) ?? []).some((outro) => descansa(celulas[outro]?.[d]));

/** Trabalha naquele dia (inclui a dobra). */
const trabalhando = (s: Situacao | undefined) => s === "trabalha" || s === "dobra";

function numeroLegal(e: EntradaMotor, chaveParametro: string): number | null {
  const p = e.parametros.legais.find((x) => x.chave === chaveParametro);
  if (!p || !p.validado || p.valor === null) return null;
  const n = Number(String(p.valor).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function criarContexto(e: EntradaMotor, travados: Set<string>, fixas: Set<string>): Contexto {
  const dias = diasDoMes(e.ano, e.mes);
  const regras = e.regras ?? [];
  const fechados = new Set(regras.flatMap((r) => (r.tipo === "dia_fechado" ? [r.data] : [])));
  const ativos = new Set(e.colaboradores.map((c) => c.id));
  const dobras = regras.filter((r): r is RegraDobra => r.tipo === "dobra" && ativos.has(r.cobreId) && ativos.has(r.cobertoId));
  const folgaFixa = new Map<string, number[]>();
  for (const r of regras) if (r.tipo === "folga_fixa" && ativos.has(r.colaboradorId)) folgaFixa.set(r.colaboradorId, r.diasSemana);
  const ordenados = [...e.colaboradores].sort(
    (a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id),
  );
  const porTurno: Record<Turno, ColaboradorMotor[]> = {
    dia: ordenados.filter((c) => c.turno === "dia"),
    noite: ordenados.filter((c) => c.turno === "noite"),
  };
  const cache = new Map<string, Exigencia[]>();
  const exigencias = (data: string, turno: Turno): Exigencia[] => {
    if (fechados.has(data)) return []; // unidade fechada: não há cobertura a cobrar
    const dow = diaDaSemana(data);
    const k = `${turno}|${dow}`;
    const guardado = cache.get(k);
    if (guardado) return guardado;
    const porFuncao = new Map<string, (typeof e.cobertura)[number]>();
    for (const c of e.cobertura) {
      if (c.turno !== turno || (c.diaSemana !== null && c.diaSemana !== dow)) continue;
      const atual = porFuncao.get(c.funcaoId);
      // A linha específica do dia vale mais que a linha "todos os dias".
      if (!atual || (atual.diaSemana === null && c.diaSemana !== null)) porFuncao.set(c.funcaoId, c);
    }
    const lista = [...porFuncao.values()]
      .map((c) => ({ funcaoId: c.funcaoId, ideal: c.ideal, minimo: c.minimoReduzido ?? c.ideal }))
      .sort((a, b) => a.funcaoId.localeCompare(b.funcaoId));
    cache.set(k, lista);
    return lista;
  };
  const regimes = e.parametros.regimes ?? REGIMES_DE_TRABALHO;
  // Semana que começa no mês anterior vale pelo regime do primeiro dia do mês; cada dia vale pelo regime da sua própria data.
  const regimeDaSemanaDoMes = (segunda: string) => regimeDaSemana(segunda < dias[0] ? dias[0] : segunda, regimes);
  const diaComDoisRepousos = dias.map((d) => regimeDaSemana(d, regimes).folgasPorSemana >= 2);
  const maxDias = numeroLegal(e, "dias_consecutivos_maximos");
  const limiteSequencia = maxDias !== null ? { limite: maxDias, peso: 5000 } : { limite: 6, peso: 20 };
  return {
    e,
    dias,
    porTurno,
    colab: new Map(e.colaboradores.map((c) => [c.id, c])),
    travados,
    bloqueados: new Set([...travados, ...fixas]),
    fechados,
    dobras,
    folgaFixa,
    virtual: false,
    exigencias,
    limiteSequencia,
    regimeDaSemana: regimeDaSemanaDoMes,
    regimeNovo: diaComDoisRepousos.some(Boolean),
    diaComDoisRepousos,
    separadas: (() => {
      const m = new Map<string, string[]>();
      for (const [a, b] of paresSeparados(regras, e.colaboradores)) {
        m.set(a, [...(m.get(a) ?? []), b]);
        m.set(b, [...(m.get(b) ?? []), a]);
      }
      return m;
    })(),
  };
}

// ---------------------------------------------------------------- situação base

const PRIORIDADE_AUSENCIA = ["afastamento", "ferias", "indisponibilidade"] as const;

/** Datas de folga de cada pessoa numa alternância (A em diaA, B em diaB; invertem a cada semana). */
export function datasDaAlternancia(
  regra: Extract<RegraMotor, { tipo: "alternancia" }>,
  dias: string[],
): { a: string[]; b: string[] } {
  const noMes = new Set(dias);
  const segundaAncora = paraData(inicioDaSemana(regra.ancora)).getTime();
  const a: string[] = [];
  const b: string[] = [];
  for (const segunda of [...new Set(dias.map(inicioDaSemana))].sort()) {
    const k = Math.round((paraData(segunda).getTime() - segundaAncora) / (7 * 86400000));
    const par = ((k % 2) + 2) % 2 === 0;
    const dataDe = (dow: number) => somarDias(segunda, (dow + 6) % 7);
    const dA = dataDe(par ? regra.diaA : regra.diaB);
    const dB = dataDe(par ? regra.diaB : regra.diaA);
    if (noMes.has(dA)) a.push(dA);
    if (noMes.has(dB)) b.push(dB);
  }
  return { a, b };
}

function celulasBase(
  e: EntradaMotor,
  dias: string[],
): { celulas: Celulas; travados: Set<string>; fixas: Set<string> } {
  const celulas: Celulas = {};
  const travados = new Set<string>();
  const fixas = new Set<string>();
  const travaPor = new Map<string, Trava["situacao"]>();
  for (const t of e.travas) travaPor.set(chave(t.colaboradorId, t.data), t.situacao);

  for (const c of e.colaboradores) {
    const linha: Record<string, Situacao> = {};
    const minhas = e.ausencias.filter((a) => a.colaboradorId === c.id);
    for (const d of dias) {
      let s: Situacao = "trabalha";
      if ((c.admissao && d < c.admissao) || (c.desligamento && d > c.desligamento)) {
        s = "fora";
      } else {
        const ativas = minhas.filter((a) => d >= a.inicio && d <= a.fim);
        const aus = PRIORIDADE_AUSENCIA.find((t) => ativas.some((a) => a.tipo === t));
        if (aus) {
          s = aus;
        } else {
          const t = travaPor.get(chave(c.id, d));
          if (t) {
            s = t;
            travados.add(chave(c.id, d));
          }
        }
      }
      linha[d] = s;
    }
    celulas[c.id] = linha;
  }

  // Situações fixadas por regras da unidade (a trava manual do gerente sempre vale mais).
  const fixar = (colaboradorId: string, data: string, situacao: Situacao) => {
    const k = chave(colaboradorId, data);
    if (celulas[colaboradorId]?.[data] !== "trabalha" || travados.has(k)) return;
    celulas[colaboradorId][data] = situacao;
    fixas.add(k);
  };
  for (const r of e.regras ?? []) {
    if (r.tipo === "dia_fechado" && r.folgaColetiva) {
      for (const c of e.colaboradores) fixar(c.id, r.data, "folga");
    }
    if (r.tipo === "alternancia") {
      const { a, b } = datasDaAlternancia(r, dias);
      for (const d of a) fixar(r.colaboradorA, d, "folga");
      for (const d of b) fixar(r.colaboradorB, d, "folga");
    }
  }
  return { celulas, travados, fixas };
}

// ---------------------------------------------------------------- cobertura

/** Quantos profissionais cobrem cada função exigida naquele dia e turno. */
function presentesPorFuncao(ctx: Contexto, celulas: Celulas, data: string, turno: Turno): Map<string, number> {
  const exig = ctx.exigencias(data, turno);
  const ideais = new Map(exig.map((x) => [x.funcaoId, x.ideal]));
  const presentes = new Map(exig.map((x) => [x.funcaoId, 0]));
  const sobra: ColaboradorMotor[] = [];
  for (const c of ctx.porTurno[turno]) {
    if (!trabalhando(celulas[c.id][data])) continue;
    const f = c.funcaoPrincipalId;
    if (presentes.has(f) && presentes.get(f)! < ideais.get(f)!) presentes.set(f, presentes.get(f)! + 1);
    else sobra.push(c);
  }
  // Quem sobrou só cobre outra função se estiver autorizado no cadastro.
  for (const c of sobra) {
    let melhor: string | null = null;
    let maiorFalta = 0;
    for (const f of [...c.funcoesAdicionais].sort()) {
      if (!presentes.has(f)) continue;
      const falta = ideais.get(f)! - presentes.get(f)!;
      if (falta > maiorFalta) {
        maiorFalta = falta;
        melhor = f;
      }
    }
    if (melhor) presentes.set(melhor, presentes.get(melhor)! + 1);
  }
  // Dobra prevista numa regra: quem trabalha os dois turnos cobre o posto de quem folgou.
  if (ctx.dobras.length > 0) {
    const usados = new Set<string>();
    for (const x of exig) {
      let p = presentes.get(x.funcaoId)!;
      for (const r of ctx.dobras) {
        if (p >= x.ideal) break;
        const a = ctx.colab.get(r.cobertoId);
        const b = ctx.colab.get(r.cobreId);
        if (!a || !b || a.turno !== turno || b.turno === turno || a.funcaoPrincipalId !== x.funcaoId) continue;
        const sa = celulas[a.id][data];
        if (sa !== "folga" && sa !== "domingo") continue;
        const sb = celulas[b.id][data];
        const pode = sb === "dobra" || (ctx.virtual && sb === "trabalha" && !ctx.bloqueados.has(chave(b.id, data)));
        if (!pode || usados.has(b.id)) continue;
        usados.add(b.id);
        p++;
      }
      presentes.set(x.funcaoId, p);
    }
  }
  return presentes;
}

function avaliarCobertura(ctx: Contexto, celulas: Celulas): ResultadoCobertura[] {
  const lista: ResultadoCobertura[] = [];
  for (const data of ctx.dias) {
    for (const turno of ["dia", "noite"] as const) {
      const exig = ctx.exigencias(data, turno);
      if (exig.length === 0) continue;
      const presentes = presentesPorFuncao(ctx, celulas, data, turno);
      for (const x of exig) {
        const p = presentes.get(x.funcaoId) ?? 0;
        lista.push({
          data,
          turno,
          funcaoId: x.funcaoId,
          ideal: x.ideal,
          minimo: x.minimo,
          presentes: p,
          estado: p >= x.ideal ? "completa" : p >= x.minimo ? "reduzida" : "deficit",
        });
      }
    }
  }
  return lista;
}

// ---------------------------------------------------------------- custo (objetivo da otimização)

function custo(ctx: Contexto, celulas: Celulas): number {
  let total = 0;
  for (const data of ctx.dias) {
    for (const turno of ["dia", "noite"] as const) {
      const exig = ctx.exigencias(data, turno);
      if (exig.length > 0) {
        const presentes = presentesPorFuncao(ctx, celulas, data, turno);
        for (const x of exig) {
          const p = presentes.get(x.funcaoId) ?? 0;
          total += 1000 * Math.max(0, x.minimo - p); // déficit não autorizado
          total += 10 * Math.max(0, x.ideal - Math.max(p, x.minimo)); // cobertura reduzida
        }
      }
      // Desempate leve: não empilhar folgas no mesmo dia e turno.
      let fora = 0;
      for (const c of ctx.porTurno[turno]) {
        const s = celulas[c.id][data];
        if (s === "folga" || s === "domingo") fora++;
      }
      total += 0.01 * fora * fora;
    }
  }
  // Regime de 2 dias de repouso (EC 141/2026): as folgas nunca são seguidas (decisão do dono). Pesa mais que um déficit de cobertura.
  if (ctx.regimeNovo) {
    for (const c of ctx.e.colaboradores) {
      for (let i = 0; i + 1 < ctx.dias.length; i++) {
        if (!ctx.diaComDoisRepousos[i]) continue;
        const a = celulas[c.id][ctx.dias[i]];
        const b = celulas[c.id][ctx.dias[i + 1]];
        if ((a === "folga" || a === "domingo") && (b === "folga" || b === "domingo")) total += 2500;
      }
    }
  }

  // Dias seguidos de trabalho acima do limite (legal validado = obrigatório; senão, preferência).
  const { limite, peso } = ctx.limiteSequencia;
  for (const c of ctx.e.colaboradores) {
    let seguidos = 0;
    for (const data of ctx.dias) {
      if (trabalhando(celulas[c.id][data])) {
        seguidos++;
        if (seguidos > limite) total += peso;
      } else {
        seguidos = 0;
      }
    }
  }
  return total;
}

// ---------------------------------------------------------------- geração

type Tarefa = { colaboradorId: string; tipo: "folga" | "domingo"; opcoes: string[]; atual: string | null };

function montarTarefas(ctx: Contexto, celulas: Celulas, avisos: string[]): Tarefa[] {
  const { e, dias } = ctx;
  const ordem = [...ctx.porTurno.dia, ...ctx.porTurno.noite];
  const tarefas: Tarefa[] = [];

  // Uma folga semanal por semana, nos dias preferidos (padrão: segunda a quarta) ou nos dias da regra "folga fixa".
  const noMes = new Set(dias);
  for (const semana of semanasDoMes(dias, e.parametros.diasFolgaSemanal)) {
    for (const c of ordem) {
      const jaTemFolga = semana.dias.some((d) => celulas[c.id][d] === "folga" && ctx.bloqueados.has(chave(c.id, d)));
      if (jaTemFolga) continue;
      const fixos = ctx.folgaFixa.get(c.id);
      const candidatos = fixos ? semana.dias.filter((d) => noMes.has(d) && fixos.includes(diaDaSemana(d))) : semana.candidatos;
      const opcoes = candidatos.filter(
        (d) => celulas[c.id][d] === "trabalha" && !ctx.bloqueados.has(chave(c.id, d)),
      );
      if (opcoes.length > 0) tarefas.push({ colaboradorId: c.id, tipo: "folga", opcoes, atual: null });
    }
  }

  tarefas.push(...tarefasDeDomingo(ctx, celulas, avisos));
  return tarefas;
}

/** Domingos de descanso por colaborador no mês (padrão: 1). No regime de 2 dias de repouso, o domingo conta como um dos 2. */
function tarefasDeDomingo(ctx: Contexto, celulas: Celulas, avisos: string[]): Tarefa[] {
  const { e, dias } = ctx;
  const nomes = new Map(e.colaboradores.map((c) => [c.id, c.nome]));
  const ordem = [...ctx.porTurno.dia, ...ctx.porTurno.noite];
  const tarefas: Tarefa[] = [];
  // Domingos de descanso adicionais.
  const domingos = dias.filter((d) => diaDaSemana(d) === 0);
  for (const c of ordem) {
    // Uma folga semanal travada (ou fixada por regra) num domingo também vale como descanso de domingo.
    const jaTem = domingos.filter(
      (d) => celulas[c.id][d] === "domingo" || (celulas[c.id][d] === "folga" && ctx.bloqueados.has(chave(c.id, d))),
    ).length;
    const precisa = e.parametros.domingosPorMes - jaTem;
    if (precisa <= 0) continue;
    const opcoes = domingos.filter((d) => celulas[c.id][d] === "trabalha" && !ctx.bloqueados.has(chave(c.id, d)));
    if (opcoes.length < precisa) {
      avisos.push(`${nomes.get(c.id)}: sem domingo disponível para o descanso do mês.`);
    }
    for (let i = 0; i < Math.min(precisa, opcoes.length); i++) {
      tarefas.push({ colaboradorId: c.id, tipo: "domingo", opcoes, atual: null });
    }
  }
  return tarefas;
}

/**
 * Regime de 2 dias de repouso por semana (EC 141/2026). Cada semana pede `folgasPorSemana` dias de repouso por pessoa, já descontados as folgas
 * travadas, as fixadas por regra e os domingos de descanso já distribuídos. A 1ª folga segue os dias preferidos (ou a regra de folga fixa);
 * a 2ª pode cair em qualquer dia da semana. Folgas seguidas são evitadas pelo custo (ver `custo`).
 */
function tarefasDeFolgaSemanalNovo(ctx: Contexto, celulas: Celulas): Tarefa[] {
  const { e, dias } = ctx;
  const noMes = new Set(dias);
  const ordem = [...ctx.porTurno.dia, ...ctx.porTurno.noite];
  const tarefas: Tarefa[] = [];
  for (const semana of semanasDoMes(dias, e.parametros.diasFolgaSemanal)) {
    const regime = ctx.regimeDaSemana(semana.segunda);
    const diasDoMes = semana.dias.filter((d) => noMes.has(d));
    for (const c of ordem) {
      const jaTem = diasDoMes.filter((d) => {
        const s = celulas[c.id][d];
        return (s === "folga" && ctx.bloqueados.has(chave(c.id, d))) || (regime.folgasPorSemana >= 2 && s === "domingo");
      }).length;
      const fixos = ctx.folgaFixa.get(c.id);
      for (let i = 0; i < regime.folgasPorSemana - jaTem; i++) {
        // As duas folgas seguem os dias de folga da casa (Regras e feriados): nada de sexta/sábado se não estiverem na lista.
        const permitidos = diasDoMes.filter((d) => e.parametros.diasFolgaSemanal.includes(diaDaSemana(d)));
        const base = fixos ? diasDoMes.filter((d) => fixos.includes(diaDaSemana(d))) : i === 0 ? semana.candidatos : permitidos;
        const opcoes = base.filter((d) => celulas[c.id][d] === "trabalha" && !ctx.bloqueados.has(chave(c.id, d)));
        if (opcoes.length > 0) tarefas.push({ colaboradorId: c.id, tipo: "folga", opcoes, atual: null });
      }
    }
  }
  // Trecho de transição (ex.: 01 a 03/01/2027): o mês anterior (6x1) já deu 1 repouso na semana; falta 1 aqui (um domingo de descanso já conta).
  const trecho = trechoDeTransicao(dias, e.parametros.diasFolgaSemanal, e.parametros.regimes);
  if (trecho) {
    const regime = ctx.regimeDaSemana(trecho[0]);
    for (const c of ordem) {
      const jaTem = trecho.filter((d) => {
        const s = celulas[c.id][d];
        return (s === "folga" && ctx.bloqueados.has(chave(c.id, d))) || s === "domingo";
      }).length;
      const fixos = ctx.folgaFixa.get(c.id);
      for (let i = 0; i < regime.folgasPorSemana - 1 - jaTem; i++) {
        const permitidos = trecho.filter((d) => e.parametros.diasFolgaSemanal.includes(diaDaSemana(d)));
        const base = fixos ? trecho.filter((d) => fixos.includes(diaDaSemana(d))) : permitidos;
        const opcoes = base.filter((d) => celulas[c.id][d] === "trabalha" && !ctx.bloqueados.has(chave(c.id, d)));
        if (opcoes.length > 0) tarefas.push({ colaboradorId: c.id, tipo: "folga", opcoes, atual: null });
      }
    }
  }
  return tarefas;
}

function otimizar(ctx: Contexto, celulas: Celulas, tarefas: Tarefa[]): number {
  const marca = (t: Tarefa): Situacao => (t.tipo === "folga" ? "folga" : "domingo");

  // 1) Construção: cada folga vai para o dia que menos piora o conjunto.
  for (const t of tarefas) {
    let melhor: string | null = null;
    let melhorCusto = Infinity;
    for (const d of t.opcoes) {
      if (celulas[t.colaboradorId][d] !== "trabalha" || folgaJuntaProibida(ctx, celulas, t.colaboradorId, d)) continue;
      celulas[t.colaboradorId][d] = marca(t);
      const c = custo(ctx, celulas);
      celulas[t.colaboradorId][d] = "trabalha";
      if (c < melhorCusto - 1e-9) {
        melhorCusto = c;
        melhor = d;
      }
    }
    if (melhor) {
      celulas[t.colaboradorId][melhor] = marca(t);
      t.atual = melhor;
    }
  }

  // 1b) Folga que ficou sem lugar porque o dia estava tomado por alguém com quem a pessoa nunca folga junto: remaneja em cadeia.
  if (tarefas.some((t) => !t.atual)) reparar(ctx, celulas, tarefas, marca, false);

  // 2) Melhoria: troca de dia enquanto o custo diminuir.
  let atual = custo(ctx, celulas);
  for (let passada = 0; passada < 40; passada++) {
    let melhorou = false;
    for (const t of tarefas) {
      if (!t.atual) continue;
      for (const d of t.opcoes) {
        if (d === t.atual || celulas[t.colaboradorId][d] !== "trabalha" || folgaJuntaProibida(ctx, celulas, t.colaboradorId, d)) continue;
        const antes = t.atual;
        celulas[t.colaboradorId][antes] = "trabalha";
        celulas[t.colaboradorId][d] = marca(t);
        const c = custo(ctx, celulas);
        if (c < atual - 1e-9) {
          atual = c;
          t.atual = d;
          melhorou = true;
        } else {
          celulas[t.colaboradorId][d] = "trabalha";
          celulas[t.colaboradorId][antes] = marca(t);
        }
      }
    }
    // Troca de dias entre duas pessoas: resolve o que uma folga sozinha não resolve (ex.: A só pode trocar para o dia que B ocupa e vice-versa).
    for (let i = 0; i < tarefas.length; i++) {
      const a = tarefas[i];
      if (!a.atual) continue;
      for (let j = i + 1; j < tarefas.length; j++) {
        const b = tarefas[j];
        if (!b.atual || !a.atual || a.tipo !== b.tipo || a.colaboradorId === b.colaboradorId || a.atual === b.atual) continue;
        if (!ctx.separadas.has(a.colaboradorId) && !ctx.separadas.has(b.colaboradorId)) continue; // as regras de "não folgam juntos" são o que prende as folgas
        const diaA: string = a.atual;
        const diaB: string = b.atual;
        if (!a.opcoes.includes(diaB) || !b.opcoes.includes(diaA)) continue;
        if (celulas[a.colaboradorId][diaB] !== "trabalha" || celulas[b.colaboradorId][diaA] !== "trabalha") continue;
        celulas[a.colaboradorId][diaA] = "trabalha";
        celulas[b.colaboradorId][diaB] = "trabalha";
        celulas[a.colaboradorId][diaB] = marca(a);
        celulas[b.colaboradorId][diaA] = marca(b);
        const c = folgaJuntaProibida(ctx, celulas, a.colaboradorId, diaB) || folgaJuntaProibida(ctx, celulas, b.colaboradorId, diaA) ? Infinity : custo(ctx, celulas);
        if (c < atual - 1e-9) {
          atual = c;
          a.atual = diaB;
          b.atual = diaA;
          melhorou = true;
        } else {
          celulas[a.colaboradorId][diaB] = "trabalha";
          celulas[b.colaboradorId][diaA] = "trabalha";
          celulas[a.colaboradorId][diaA] = marca(a);
          celulas[b.colaboradorId][diaB] = marca(b);
        }
      }
    }
    if (!melhorou) break;
  }
  // 3) Folgas seguidas que sobraram (5x2): tenta mover uma delas, em cadeia, para um dia que não encoste em outra folga da pessoa.
  if (ctx.regimeNovo && temFolgasSeguidas(ctx, celulas)) reparar(ctx, celulas, tarefas, marca, true);
  return tarefas.filter((t) => !t.atual).length;
}

/**
 * Dá lugar às folgas que a construção deixou de fora. O dia que a pessoa precisa está ocupado por alguém com quem ela nunca folga junto:
 * tira a folga desse outro, põe a da pessoa e acha novo dia para o outro (que, por sua vez, pode mover mais um). Até 3 níveis; se não der, desfaz tudo.
 * Só mexe em folgas geradas pelo motor (as travadas pelo gerente ou fixadas por regra nunca são movidas).
 * Com `soSeguidas`, faz o mesmo para folgas que ficaram coladas em outra folga da mesma pessoa (só aceita se o custo total melhorar).
 */
function reparar(ctx: Contexto, celulas: Celulas, tarefas: Tarefa[], marca: (t: Tarefa) => Situacao, soSeguidas: boolean): void {
  const diario: (() => void)[] = [];
  const definir = (id: string, d: string, v: Situacao) => {
    const antes = celulas[id][d];
    celulas[id][d] = v;
    diario.push(() => {
      celulas[id][d] = antes;
    });
  };
  const fixar = (t: Tarefa, v: string | null) => {
    const antes = t.atual;
    t.atual = v;
    diario.push(() => {
      t.atual = antes;
    });
  };
  const desfazer = (ate: number) => {
    while (diario.length > ate) diario.pop()!();
  };
  /** Quem ocupa o dia `d` com folga e nunca pode folgar junto de `t`; `null` se alguém não puder ser movido. */
  const bloqueadoresDe = (t: Tarefa, d: string): Tarefa[] | null => {
    const lista: Tarefa[] = [];
    for (const outro of ctx.separadas.get(t.colaboradorId) ?? []) {
      if (!descansa(celulas[outro]?.[d])) continue;
      const dele = tarefas.find((x) => x.colaboradorId === outro && x.atual === d);
      if (!dele) return null;
      lista.push(dele);
    }
    return lista;
  };
  /** Folgar em `d` ficaria colado em outra folga da mesma pessoa (dia anterior ou seguinte)? */
  const colada = (id: string, d: string) => {
    const i = ctx.dias.indexOf(d);
    return (i > 0 && ctx.diaComDoisRepousos[i - 1] && descansa(celulas[id][ctx.dias[i - 1]])) || (i + 1 < ctx.dias.length && ctx.diaComDoisRepousos[i] && descansa(celulas[id][ctx.dias[i + 1]]));
  };
  const colocar = (t: Tarefa, profundidade: number, emJogo: Set<Tarefa>, estrito: boolean): boolean => {
    const dono = t.colaboradorId;
    const candidatos = t.opcoes.filter((d) => celulas[dono][d] === "trabalha" && !ctx.bloqueados.has(chave(dono, d)) && !(estrito && ctx.regimeNovo && colada(dono, d)));
    const pontuados = candidatos
      .map((d) => {
        celulas[dono][d] = marca(t);
        const c = custo(ctx, celulas);
        celulas[dono][d] = "trabalha";
        return { d, c };
      })
      .sort((a, b) => a.c - b.c || a.d.localeCompare(b.d));
    for (const { d } of pontuados) {
      const bloqueadores = bloqueadoresDe(t, d);
      if (bloqueadores === null) continue;
      if (bloqueadores.length > 0 && (profundidade === 0 || bloqueadores.some((q) => emJogo.has(q)))) continue;
      const marcador = diario.length;
      for (const q of bloqueadores) {
        definir(q.colaboradorId, d, "trabalha");
        fixar(q, null);
      }
      definir(dono, d, marca(t));
      fixar(t, d);
      const novos = new Set(emJogo).add(t);
      if (bloqueadores.every((q) => colocar(q, profundidade - 1, novos, estrito))) return true;
      desfazer(marcador);
    }
    return false;
  };
  if (!soSeguidas) {
    for (const t of tarefas) if (!t.atual && !colocar(t, 3, new Set(), true)) colocar(t, 3, new Set(), false);
    return;
  }
  for (const t of tarefas) {
    if (!t.atual) continue;
    const dono = t.colaboradorId;
    const d0 = t.atual;
    // Só as folgas que estão coladas em outra.
    celulas[dono][d0] = "trabalha";
    const estavaColada = colada(dono, d0);
    celulas[dono][d0] = marca(t);
    if (!estavaColada) continue;
    const antes = custo(ctx, celulas);
    const marcador = diario.length;
    definir(dono, d0, "trabalha");
    fixar(t, null);
    if (!colocar(t, 3, new Set(), true) || custo(ctx, celulas) >= antes - 1e-9) desfazer(marcador);
  }
}

/** Depois da otimização: quem dobra passa a aparecer como "Dobra" na célula. */
function materializarDobras(ctx: Contexto, celulas: Celulas): void {
  ctx.virtual = false;
  if (ctx.dobras.length === 0) return;
  for (const data of ctx.dias) {
    for (const r of ctx.dobras) {
      const a = ctx.colab.get(r.cobertoId);
      const b = ctx.colab.get(r.cobreId);
      if (!a || !b || a.turno === b.turno) continue;
      const sa = celulas[a.id][data];
      if (sa !== "folga" && sa !== "domingo") continue;
      if (celulas[b.id][data] !== "trabalha" || ctx.bloqueados.has(chave(b.id, data))) continue;
      const exig = ctx.exigencias(data, a.turno).find((x) => x.funcaoId === a.funcaoPrincipalId);
      if (!exig) continue;
      const presentes = presentesPorFuncao(ctx, celulas, data, a.turno).get(exig.funcaoId) ?? 0;
      if (presentes < exig.ideal) celulas[b.id][data] = "dobra";
    }
  }
}

// ---------------------------------------------------------------- verificações

const LEGAIS_VERIFICADOS = [
  "dias_consecutivos_maximos",
  "jornada_maxima_diaria_horas",
  "jornada_semanal_horas",
  "descanso_entre_jornadas_horas",
  "domingo_de_descanso_periodicidade",
];

function verificar(ctx: Contexto, celulas: Celulas, avisos: string[]): { conflitos: Conflito[]; legaisNaoVerificados: number } {
  const { e, dias } = ctx;
  const conflitos: Conflito[] = [];
  const nome = (id: string) => e.colaboradores.find((c) => c.id === id)?.nome ?? id;
  let legaisNaoVerificados = 0;

  for (const p of e.parametros.legais) {
    if (!LEGAIS_VERIFICADOS.includes(p.chave)) {
      legaisNaoVerificados++;
      avisos.push(`Exigência “${p.chave}” ainda não é verificada pelo motor.`);
    } else if (!p.validado || p.valor === null || p.valor === "") {
      legaisNaoVerificados++;
      avisos.push(`Exigência “${p.chave}” sem valor validado: não foi verificada.`);
    }
  }

  const maxSeguidos = numeroLegal(e, "dias_consecutivos_maximos");
  if (maxSeguidos !== null) {
    for (const c of e.colaboradores) {
      let seguidos = 0;
      for (const d of dias) {
        seguidos = trabalhando(celulas[c.id][d]) ? seguidos + 1 : 0;
        if (seguidos === maxSeguidos + 1) {
          conflitos.push({
            codigo: "dias_consecutivos",
            mensagem: `${nome(c.id)} trabalha mais de ${maxSeguidos} dias seguidos (até ${d} ou depois).`,
            colaboradorId: c.id,
            data: d,
          });
        }
      }
    }
  }

  const maxDiaria = numeroLegal(e, "jornada_maxima_diaria_horas");
  const maxSemanal = numeroLegal(e, "jornada_semanal_horas");
  const minDescanso = numeroLegal(e, "descanso_entre_jornadas_horas");
  for (const j of e.jornadas) {
    if (maxDiaria !== null && duracaoEfetivaMin(j) > maxDiaria * 60) {
      conflitos.push({ codigo: "jornada_diaria", mensagem: `A jornada do turno ${j.turno} excede ${maxDiaria}h por dia.` });
    }
    if (minDescanso !== null && descansoEntreJornadasMin(j) < minDescanso * 60) {
      conflitos.push({
        codigo: "descanso_entre_jornadas",
        mensagem: `O descanso entre jornadas do turno ${j.turno} (${Math.floor(descansoEntreJornadasMin(j) / 60)}h${String(descansoEntreJornadasMin(j) % 60).padStart(2, "0")}) é menor que ${minDescanso}h.`,
      });
    }
  }
  if (maxSemanal !== null) {
    const noMes = new Set(dias);
    const segundas = [...new Set(dias.map(inicioDaSemana))].sort();
    for (const segunda of segundas) {
      const semana = Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
      if (!semana.every((d) => noMes.has(d))) continue; // só semanas inteiras dentro do mês
      for (const c of e.colaboradores) {
        const j = e.jornadas.find((x) => x.turno === c.turno);
        if (!j) continue;
        const trabalhados = semana.filter((d) => trabalhando(celulas[c.id][d])).length;
        if (trabalhados * duracaoEfetivaMin(j) > maxSemanal * 60) {
          conflitos.push({
            codigo: "jornada_semanal",
            mensagem: `${nome(c.id)} passa de ${maxSemanal}h na semana de ${segunda}.`,
            colaboradorId: c.id,
            data: segunda,
          });
        }
      }
    }
  }

  const periodicidade = numeroLegal(e, "domingo_de_descanso_periodicidade");
  if (periodicidade !== null && periodicidade >= 1) {
    const domingos = dias.filter((d) => diaDaSemana(d) === 0);
    for (const c of e.colaboradores) {
      for (let i = 0; i + periodicidade <= domingos.length; i++) {
        const janela = domingos.slice(i, i + periodicidade);
        const todosTrabalhados = janela.every((d) => trabalhando(celulas[c.id][d]));
        if (todosTrabalhados) {
          conflitos.push({
            codigo: "domingo_periodicidade",
            mensagem: `${nome(c.id)} não descansa em nenhum domingo de ${janela[0]} a ${janela[janela.length - 1]}.`,
            colaboradorId: c.id,
            data: janela[0],
          });
          break;
        }
      }
    }
  }

  legaisNaoVerificados += verificarRegime(ctx, celulas, conflitos, avisos);
  verificarSeparadas(ctx, celulas, conflitos);
  verificarDobras(ctx, celulas, conflitos, avisos);

  // Trava do gerente fora dos dias de folga preferidos: permitido, mas avisado.
  for (const t of e.travas) {
    if (t.situacao === "folga" && !e.parametros.diasFolgaSemanal.includes(diaDaSemana(t.data))) {
      avisos.push(`Folga de ${nome(t.colaboradorId)} em ${t.data} está fora dos dias preferidos para folga semanal.`);
    }
  }
  return { conflitos, legaisNaoVerificados };
}

/** Regra "nunca folgam no mesmo dia": o gerador evita; aqui aparece quando uma edição manual (ou trava) a contraria. */
function verificarSeparadas(ctx: Contexto, celulas: Celulas, conflitos: Conflito[]): void {
  const nome = (id: string) => ctx.e.colaboradores.find((c) => c.id === id)?.nome ?? id;
  for (const [a, b] of paresSeparados(ctx.e.regras ?? [], ctx.e.colaboradores)) {
    for (const d of ctx.dias) {
      if (ctx.fechados.has(d)) continue; // folga coletiva de dia fechado não conta
      if (descansa(celulas[a][d]) && descansa(celulas[b][d])) {
        conflitos.push({
          codigo: "folgas_juntas",
          mensagem: `${nome(a)} e ${nome(b)} estão de folga no mesmo dia (${d}), e a regra da unidade diz que nunca folgam juntos.`,
          colaboradorId: a,
          data: d,
        });
      }
    }
  }
}

/**
 * Regime de trabalho (EC 141/2026): repouso semanal de 2 dias, folgas nunca seguidas (decisão do dono) e limite de horas da semana (42 h; 40 h a partir de 16/12/2027).
 * Só confere semanas inteiras dentro do mês e sem ausência. Devolve quantas exigências ficaram sem validação jurídica (jornada diária acima de 8 h).
 */
function verificarRegime(ctx: Contexto, celulas: Celulas, conflitos: Conflito[], avisos: string[]): number {
  if (!ctx.regimeNovo) return 0;
  const { e, dias } = ctx;
  const nome = (id: string) => e.colaboradores.find((c) => c.id === id)?.nome ?? id;
  const noMes = new Set(dias);
  const descanso = (s: Situacao | undefined) => s === "folga" || s === "domingo";
  const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

  for (const segunda of [...new Set(dias.map(inicioDaSemana))].sort()) {
    const regime = ctx.regimeDaSemana(segunda);
    const semana = Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
    if (!semana.every((d) => noMes.has(d))) continue;
    for (const c of e.colaboradores) {
      const linha = semana.map((d) => celulas[c.id][d]);
      if (linha.some((s) => s === "ferias" || s === "afastamento" || s === "indisponibilidade" || s === "fora")) continue;
      const descansos = linha.filter(descanso).length;
      if (regime.folgasPorSemana >= 2 && descansos < regime.folgasPorSemana) {
        conflitos.push({
          codigo: "repouso_semanal",
          mensagem: `${nome(c.id)} tem só ${descansos} dia(s) de repouso na semana de ${segunda}; a EC 141/2026 exige ${regime.folgasPorSemana}.`,
          colaboradorId: c.id,
          data: segunda,
        });
      }
      const j = e.jornadas.find((x) => x.turno === c.turno);
      if (j && regime.horasSemanaisMax !== null) {
        const trabalhados = linha.filter(trabalhando).length;
        if (trabalhados * duracaoEfetivaMin(j) > regime.horasSemanaisMax * 60) {
          conflitos.push({
            codigo: "jornada_semanal_regime",
            mensagem: `${nome(c.id)} fica com ${hm(trabalhados * duracaoEfetivaMin(j))} na semana de ${segunda}, acima do limite de ${regime.horasSemanaisMax}h (EC 141/2026, art. 6º).`,
            colaboradorId: c.id,
            data: segunda,
          });
        }
      }
    }
  }

  // Trecho de transição: precisa de pelo menos 1 repouso (o outro foi no mês anterior, em 6x1).
  const trecho = trechoDeTransicao(dias, e.parametros.diasFolgaSemanal, e.parametros.regimes);
  // Se nenhum dia do trecho está entre os dias de folga da casa (ex.: sex/sáb/dom), não há o que exigir.
  if (trecho && trecho.some((d) => e.parametros.diasFolgaSemanal.includes(diaDaSemana(d)))) {
    for (const c of e.colaboradores) {
      const linha = trecho.map((d) => celulas[c.id][d]);
      if (linha.some((s) => s === "ferias" || s === "afastamento" || s === "indisponibilidade" || s === "fora")) continue;
      if (!linha.some(descanso)) {
        conflitos.push({
          codigo: "repouso_semanal",
          mensagem: `${nome(c.id)} não tem repouso entre ${trecho[0]} e ${trecho[trecho.length - 1]}; a semana já passa a ser 5x2 (EC 141/2026) e o mês anterior só deu 1 repouso nela.`,
          colaboradorId: c.id,
          data: trecho[0],
        });
      }
    }
  }

  // Folgas seguidas (inclusive de uma semana para a outra).
  for (const c of e.colaboradores) {
    for (let i = 0; i + 1 < dias.length; i++) {
      if (!ctx.diaComDoisRepousos[i]) continue;
      if (descanso(celulas[c.id][dias[i]]) && descanso(celulas[c.id][dias[i + 1]])) {
        conflitos.push({
          codigo: "folgas_seguidas",
          mensagem: `${nome(c.id)} tem folgas seguidas em ${dias[i]} e ${dias[i + 1]}.`,
          colaboradorId: c.id,
          data: dias[i],
        });
      }
    }
  }

  // Jornada diária acima de 8 h só com acordo ou convenção coletiva: não validado (decisão do dono pelas 42 h em 5 dias).
  let naoValidadas = 0;
  for (const j of e.jornadas) {
    if (duracaoEfetivaMin(j) > 480) {
      naoValidadas++;
      avisos.push(`Jornada do turno ${j.turno} com ${hm(duracaoEfetivaMin(j))} de trabalho por dia (acima de 8h): exige acordo ou convenção coletiva (EC 141/2026, art. 7º, XIII, e art. 7º das disposições). Valide com o contador.`);
    }
  }
  return naoValidadas;
}

/** Dobras: exceção ao turno fixo. Sempre avisadas; viram conflito quando violam um limite legal validado. */
function verificarDobras(ctx: Contexto, celulas: Celulas, conflitos: Conflito[], avisos: string[]): void {
  const { e, dias } = ctx;
  const maxDiaria = numeroLegal(e, "jornada_maxima_diaria_horas");
  const minDescanso = numeroLegal(e, "descanso_entre_jornadas_horas");
  const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

  for (const c of e.colaboradores) {
    const datas = dias.filter((d) => celulas[c.id][d] === "dobra");
    if (datas.length === 0) continue;
    avisos.push(
      `${c.nome}: ${datas.length} dobra(s) no mês. É uma exceção cadastrada: contraria o turno fixo e a regra de não abrir e fechar no mesmo dia.`,
    );
    const propria = e.jornadas.find((j) => j.turno === c.turno);
    const outra = e.jornadas.find((j) => j.turno !== c.turno);
    if (!propria || !outra) continue;

    const iniP = horaParaMinutos(propria.horaInicio);
    const fimP = iniP + duracaoJornadaMin(propria);
    const iniO = horaParaMinutos(outra.horaInicio);
    const fimO = iniO + duracaoJornadaMin(outra);
    const ini = Math.min(iniP, iniO);
    const fim = Math.max(fimP, fimO);
    const efetivas = fim - ini - propria.intervaloMinutos - outra.intervaloMinutos;

    if (maxDiaria !== null && efetivas > maxDiaria * 60) {
      conflitos.push({
        codigo: "dobra_jornada_diaria",
        mensagem: `${c.nome}: ${datas.length} dobra(s) com ${hm(efetivas)} de trabalho efetivo no dia, acima de ${maxDiaria}h (primeira em ${datas[0]}).`,
        colaboradorId: c.id,
        data: datas[0],
      });
    }
    if (minDescanso !== null) {
      let menor = Infinity;
      let quando = datas[0];
      for (const d of datas) {
        const ontem = somarDias(d, -1);
        const amanha = somarDias(d, 1);
        if (dias.includes(ontem) && trabalhando(celulas[c.id][ontem])) {
          const fimOntem = celulas[c.id][ontem] === "dobra" ? fim : fimP;
          const folga = ini - (fimOntem - 1440);
          if (folga < menor) {
            menor = folga;
            quando = d;
          }
        }
        if (dias.includes(amanha) && trabalhando(celulas[c.id][amanha])) {
          const iniAmanha = celulas[c.id][amanha] === "dobra" ? ini : iniP;
          const folga = 1440 + iniAmanha - fim;
          if (folga < menor) {
            menor = folga;
            quando = d;
          }
        }
      }
      if (menor < minDescanso * 60) {
        conflitos.push({
          codigo: "dobra_descanso",
          mensagem: `${c.nome}: descanso de ${hm(menor)} perto de uma dobra, abaixo de ${minDescanso}h (em ${quando}).`,
          colaboradorId: c.id,
          data: quando,
        });
      }
    }
  }
}

// ---------------------------------------------------------------- resultado

function montarResultado(ctx: Contexto, celulas: Celulas, avisosIniciais: string[]): ResultadoMotor {
  const { e, dias } = ctx;
  const avisos = [...avisosIniciais];
  const cobertura = avaliarCobertura(ctx, celulas);
  const { conflitos, legaisNaoVerificados } = verificar(ctx, celulas, avisos);

  const estadoDoDia = new Map<string, "completa" | "reduzida" | "deficit">();
  for (const x of cobertura) {
    const atual = estadoDoDia.get(x.data) ?? "completa";
    const ordem = { completa: 0, reduzida: 1, deficit: 2 } as const;
    if (ordem[x.estado] > ordem[atual]) estadoDoDia.set(x.data, x.estado);
    else estadoDoDia.set(x.data, atual);
  }
  let folgas = 0;
  let domingos = 0;
  const dobrasPorColaborador: Record<string, number> = {};
  for (const c of e.colaboradores) {
    for (const d of dias) {
      if (celulas[c.id][d] === "folga") folgas++;
      if (celulas[c.id][d] === "domingo") domingos++;
      if (celulas[c.id][d] === "dobra") dobrasPorColaborador[c.id] = (dobrasPorColaborador[c.id] ?? 0) + 1;
    }
  }
  const estados = dias.map((d) => estadoDoDia.get(d) ?? "completa");
  return {
    dias,
    celulas,
    travados: [...ctx.travados],
    feriados: e.feriados.filter((d) => dias.includes(d)),
    fechados: [...ctx.fechados].filter((d) => dias.includes(d)).sort(),
    dobrasPorColaborador,
    cobertura,
    conflitos,
    avisos,
    regular: conflitos.length === 0,
    resumo: {
      colaboradoresAtivos: e.colaboradores.length,
      folgasProgramadas: folgas,
      domingosDistribuidos: domingos,
      diasCompletos: estados.filter((s) => s === "completa").length,
      diasReduzidos: estados.filter((s) => s === "reduzida").length,
      diasComDeficit: estados.filter((s) => s === "deficit").length,
      conflitos: conflitos.length,
      legaisNaoVerificados,
      dobras: Object.values(dobrasPorColaborador).reduce((a, b) => a + b, 0),
    },
  };
}

/** Alguma pessoa com duas folgas (ou domingo de descanso) em dias seguidos, nos dias sob o regime de 2 repousos? */
function temFolgasSeguidas(ctx: Contexto, celulas: Celulas): boolean {
  for (const c of ctx.e.colaboradores) {
    for (let i = 0; i + 1 < ctx.dias.length; i++) {
      if (ctx.diaComDoisRepousos[i] && descansa(celulas[c.id][ctx.dias[i]]) && descansa(celulas[c.id][ctx.dias[i + 1]])) return true;
    }
  }
  return false;
}

/** Gera a proposta do mês respeitando ausências e travas. */
export function gerarEscala(entrada: EntradaMotor): ResultadoMotor {
  const dias = diasDoMes(entrada.ano, entrada.mes);
  const { celulas, travados, fixas } = celulasBase(entrada, dias);
  const ctx = criarContexto(entrada, travados, fixas);
  ctx.virtual = true; // durante a otimização, uma dobra possível já conta na cobertura
  let avisos: string[] = [];
  if (ctx.regimeNovo) {
    // 5x2: primeiro o domingo de descanso do mês, depois as folgas da semana (o domingo já conta como uma delas).
    // Várias tentativas começando por pontos diferentes (sempre as mesmas): fica a de menor custo. Isso evita ficar preso em folgas seguidas.
    const tentativas = Math.min(12, Math.max(1, entrada.colaboradores.length));
    let melhor: { cel: Celulas; av: string[]; custo: number; semLugar: number } | null = null;
    for (let k = 0; k < tentativas; k++) {
      const cel: Celulas = Object.fromEntries(Object.entries(celulas).map(([id, linha]) => [id, { ...linha }]));
      const av: string[] = [];
      const girar = <T,>(lista: T[]) => (lista.length === 0 ? lista : [...lista.slice((k * 7) % lista.length), ...lista.slice(0, (k * 7) % lista.length)]);
      let semLugar = otimizar(ctx, cel, girar(tarefasDeDomingo(ctx, cel, av)));
      semLugar += otimizar(ctx, cel, girar(tarefasDeFolgaSemanalNovo(ctx, cel)));
      const c = custo(ctx, cel);
      // Folga sem lugar (a pessoa fica sem o repouso da semana) é pior que qualquer custo de cobertura: vem primeiro.
      if (!melhor || semLugar < melhor.semLugar || (semLugar === melhor.semLugar && c < melhor.custo - 1e-9)) melhor = { cel, av, custo: c, semLugar };
      if (semLugar === 0 && !temFolgasSeguidas(ctx, cel)) break; // já está boa: não precisa tentar de novo
    }
    for (const [id, linha] of Object.entries(melhor!.cel)) celulas[id] = linha;
    avisos = melhor!.av;
  } else {
    otimizar(ctx, celulas, montarTarefas(ctx, celulas, avisos));
  }
  materializarDobras(ctx, celulas);
  return montarResultado(ctx, celulas, avisos);
}

/** Avalia uma escala já existente (por exemplo, a que foi salva ou editada à mão). */
export function avaliarEscala(entrada: EntradaMotor, celulas: Celulas): ResultadoMotor {
  const dias = diasDoMes(entrada.ano, entrada.mes);
  const base = celulasBase(entrada, dias);
  const ctx = criarContexto(entrada, base.travados, base.fixas);
  // Quem entrou depois da geração (ou dias sem registro) é tratado pela situação de base.
  const completas: Celulas = {};
  for (const c of entrada.colaboradores) completas[c.id] = { ...base.celulas[c.id], ...(celulas[c.id] ?? {}) };
  return montarResultado(ctx, completas, []);
}

/** Ajustes possíveis para um posto descoberto. Só sugere: nunca aplica. */
export function sugerirAjustes(
  entrada: EntradaMotor,
  resultado: ResultadoMotor,
  data: string,
  turno: Turno,
  funcaoId: string,
): Ajuste[] {
  const travados = new Set(resultado.travados);
  const ajustes: Ajuste[] = [];
  const ordenados = [...entrada.colaboradores].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  for (const c of ordenados) {
    const pode = c.funcaoPrincipalId === funcaoId || c.funcoesAdicionais.includes(funcaoId);
    if (!pode) continue;
    const s = resultado.celulas[c.id]?.[data];
    if (c.turno === turno && (s === "folga" || s === "domingo") && !travados.has(chave(c.id, data))) {
      ajustes.push({
        tipo: "mover_folga",
        colaboradorId: c.id,
        descricao: `Mover para outro dia a ${s === "folga" ? "folga" : "folga de domingo"} de ${c.nome}.`,
      });
    }
    if (c.turno !== turno && s === "trabalha" && c.funcaoPrincipalId === funcaoId) {
      ajustes.push({
        tipo: "dobra",
        colaboradorId: c.id,
        descricao: `${c.nome} (turno ${c.turno}) poderia dobrar. Contraria o turno fixo e exige validação trabalhista antes.`,
      });
    }
  }
  return ajustes;
}
