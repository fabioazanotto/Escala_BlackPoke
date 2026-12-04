import { describe, expect, it } from "vitest";
import { avaliarEscala, diasDoMes, gerarEscala, semanasDoMes, sugerirAjustes, trechoDeTransicao } from "./motor";
import type { ColaboradorMotor, CoberturaMotor, EntradaMotor, ResultadoMotor } from "./tipos";

// Funções fictícias, só para teste (não são dados reais).
const CAIXA = "f-caixa";
const EXP = "f-exp";
const COZ = "f-coz";
const AJD = "f-ajd";
const SUSHI = "f-sushi";
const AUXSUSHI = "f-auxsushi";

let seq = 0;
function pessoa(nome: string, turno: "dia" | "noite", funcao: string, extra: Partial<ColaboradorMotor> = {}): ColaboradorMotor {
  seq++;
  return { id: `c${seq}-${nome}`, nome, turno, funcaoPrincipalId: funcao, funcoesAdicionais: [], admissao: null, desligamento: null, ...extra };
}
const cob = (turno: "dia" | "noite", funcaoId: string, ideal: number, extra: Partial<CoberturaMotor> = {}): CoberturaMotor => ({
  turno, funcaoId, ideal, diaSemana: null, minimoReduzido: null, ...extra,
});

const JORNADAS = [
  { turno: "dia" as const, horaInicio: "09:00", horaFim: "17:20", intervaloMinutos: 60 },
  { turno: "noite" as const, horaInicio: "16:00", horaFim: "00:20", intervaloMinutos: 60 },
];

function entrada(colaboradores: ColaboradorMotor[], cobertura: CoberturaMotor[], extra: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    ano: 2026, mes: 11, colaboradores, ausencias: [], cobertura, jornadas: JORNADAS, feriados: [],
    parametros: { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: [] }, travas: [], ...extra,
  };
}

// Quadro de uma unidade com 1 pessoa por posto (equipe insuficiente para folgar sem déficit).
function quadroApertado() {
  const equipe = [
    pessoa("Ana", "dia", CAIXA), pessoa("Bia", "dia", AJD), pessoa("Caio", "dia", AJD),
    pessoa("Davi", "noite", CAIXA), pessoa("Edu", "noite", EXP), pessoa("Fabi", "noite", COZ),
    pessoa("Gil", "noite", AJD), pessoa("Hana", "noite", AJD),
  ];
  const cobertura = [
    cob("dia", CAIXA, 1), cob("dia", AJD, 2),
    cob("noite", CAIXA, 1), cob("noite", EXP, 1), cob("noite", COZ, 1), cob("noite", AJD, 2),
  ];
  return { equipe, cobertura };
}

const diaDaSemana = (iso: string) => new Date(`${iso}T12:00:00`).getDay();
const contar = (r: ResultadoMotor, id: string, s: string) => r.dias.filter((d) => r.celulas[id][d] === s).length;

describe("calendário do mês", () => {
  it("trata meses de 28, 29, 30 e 31 dias", () => {
    expect(diasDoMes(2027, 2)).toHaveLength(28);
    expect(diasDoMes(2028, 2)).toHaveLength(29);
    expect(diasDoMes(2026, 4)).toHaveLength(30);
    expect(diasDoMes(2026, 1)).toHaveLength(31);
  });

  it("a semana pertence ao mês com a maior parte de segunda a quarta", () => {
    const nov = semanasDoMes(diasDoMes(2026, 11), [1, 2, 3]).map((s) => s.segunda);
    expect(nov).toEqual(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]); // 26/10 e 30/11 ficam fora
    expect(semanasDoMes(diasDoMes(2027, 2), [1, 2, 3])).toHaveLength(4);
    expect(semanasDoMes(diasDoMes(2028, 2), [1, 2, 3])).toHaveLength(5); // inclui a semana de 31/01
  });
});

describe("regras de folga", () => {
  const { equipe, cobertura } = quadroApertado();
  const r = gerarEscala(entrada(equipe, cobertura));

  it("dá 1 folga por semana, só de segunda a quarta, e 1 domingo de descanso", () => {
    for (const c of equipe) {
      expect(contar(r, c.id, "folga")).toBe(4);
      expect(contar(r, c.id, "domingo")).toBe(1);
      for (const d of r.dias) {
        if (r.celulas[c.id][d] === "folga") expect([1, 2, 3]).toContain(diaDaSemana(d));
        if (r.celulas[c.id][d] === "domingo") expect(diaDaSemana(d)).toBe(0);
      }
    }
    expect(r.resumo.folgasProgramadas).toBe(32);
    expect(r.resumo.domingosDistribuidos).toBe(8);
  });

  it("é determinística", () => {
    expect(JSON.stringify(gerarEscala(entrada(equipe, cobertura)))).toBe(JSON.stringify(r));
  });

  it("equipe insuficiente: mostra déficits em vez de esconder", () => {
    expect(r.resumo.diasComDeficit).toBeGreaterThan(0);
    expect(r.cobertura.some((x) => x.estado === "deficit")).toBe(true);
  });

  it("funciona em fevereiro de 28 e de 29 dias", () => {
    // Regime antigo (6x1) forçado: as datas de 2027 e 2028 já caem no regime novo (5x2), testado mais abaixo.
    const antigo = { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: [], regimes: [{ desde: "2000-01-01", folgasPorSemana: 1, horasSemanaisMax: null }] };
    const f27 = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 2, parametros: antigo }));
    const f28 = gerarEscala(entrada(equipe, cobertura, { ano: 2028, mes: 2, parametros: antigo }));
    expect(f27.dias).toHaveLength(28);
    expect(f28.dias).toHaveLength(29);
    expect(contar(f27, equipe[0].id, "folga")).toBe(4);
    expect(contar(f28, equipe[0].id, "folga")).toBe(5);
    expect(contar(f27, equipe[0].id, "domingo")).toBe(1);
  });
});

describe("cobertura", () => {
  it("equipe suficiente: nenhum dia com déficit", () => {
    const equipe = [
      pessoa("A", "dia", CAIXA), pessoa("B", "dia", CAIXA),
      pessoa("C", "dia", AJD), pessoa("D", "dia", AJD), pessoa("E", "dia", AJD), pessoa("F", "dia", AJD),
    ];
    const r = gerarEscala(entrada(equipe, [cob("dia", CAIXA, 1), cob("dia", AJD, 2)]));
    expect(r.resumo.diasComDeficit).toBe(0);
    expect(r.resumo.diasCompletos).toBe(30);
  });

  it("separa cobertura reduzida autorizada de déficit", () => {
    const equipe = [pessoa("Sozinha", "dia", CAIXA)];
    const cobertura = [
      cob("dia", CAIXA, 1),
      ...[1, 2, 3].map((d) => cob("dia", CAIXA, 1, { diaSemana: d, minimoReduzido: 0 })),
    ];
    const r = gerarEscala(entrada(equipe, cobertura));
    expect(r.resumo.diasReduzidos).toBe(4); // as 4 folgas, de segunda a quarta
    expect(r.resumo.diasComDeficit).toBe(1); // o domingo de descanso
  });

  it("função adicional só cobre quando autorizada no cadastro", () => {
    const cobertura = [cob("noite", SUSHI, 1)];
    const sushiman = pessoa("Sushiman", "noite", SUSHI);
    const semAutorizacao = gerarEscala(entrada([sushiman, pessoa("Aux", "noite", AUXSUSHI)], cobertura));
    expect(semAutorizacao.resumo.diasComDeficit).toBe(5); // 4 folgas + 1 domingo do sushiman

    const comAutorizacao = gerarEscala(
      entrada([sushiman, pessoa("Aux", "noite", AUXSUSHI, { funcoesAdicionais: [SUSHI] })], cobertura),
    );
    expect(comAutorizacao.resumo.diasComDeficit).toBe(0);
  });

  it("sugere mover folga e dobra, sem aplicar nada", () => {
    const sushiDia = pessoa("SushiDia", "dia", SUSHI);
    const sushiNoite = pessoa("SushiNoite", "noite", SUSHI);
    // O sushiman do dia fica travado trabalhando de segunda a quarta; assim a folga do da noite
    // cai num dia em que o outro está trabalhando.
    const travas = ["02", "03", "04", "09", "10", "11", "16", "17", "18", "23", "24", "25"].map((d) => ({
      colaboradorId: sushiDia.id, data: `2026-11-${d}`, situacao: "trabalha" as const,
    }));
    const e = entrada([sushiDia, sushiNoite], [cob("dia", SUSHI, 1), cob("noite", SUSHI, 1)], { travas });
    const r = gerarEscala(e);
    const dia = r.dias.find((d) => r.celulas[sushiNoite.id][d] === "folga" && r.celulas[sushiDia.id][d] === "trabalha")!;
    const ajustes = sugerirAjustes(e, r, dia, "noite", SUSHI);
    expect(ajustes.map((a) => a.tipo).sort()).toEqual(["dobra", "mover_folga"]);
    expect(r.celulas[sushiDia.id][dia]).toBe("trabalha"); // nada foi alterado
  });
});

describe("ausências, admissão e travas", () => {
  const { equipe, cobertura } = quadroApertado();
  const alvo = equipe[0];

  it("semana inteira de férias dispensa a folga daquela semana", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ausencias: [{ colaboradorId: alvo.id, tipo: "ferias", inicio: "2026-11-09", fim: "2026-11-15" }] }));
    expect(contar(r, alvo.id, "ferias")).toBe(7);
    expect(contar(r, alvo.id, "folga")).toBe(3);
    expect(r.celulas[alvo.id]["2026-11-15"]).toBe("ferias"); // domingo em férias não vira descanso extra
  });

  it("afastamento no mês todo: sem folga nem domingo", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ausencias: [{ colaboradorId: alvo.id, tipo: "afastamento", inicio: "2026-11-01", fim: "2026-11-30" }] }));
    expect(contar(r, alvo.id, "afastamento")).toBe(30);
    expect(contar(r, alvo.id, "folga")).toBe(0);
    expect(contar(r, alvo.id, "domingo")).toBe(0);
  });

  it("admissão no meio do mês: dias anteriores ficam fora", () => {
    const nova = { ...alvo, admissao: "2026-11-12" };
    const r = gerarEscala(entrada([nova, ...equipe.slice(1)], cobertura));
    expect(r.celulas[alvo.id]["2026-11-11"]).toBe("fora");
    expect(contar(r, alvo.id, "folga")).toBe(2); // semanas de 16 e 23
    expect(r.dias.filter((d) => r.celulas[alvo.id][d] === "domingo").every((d) => d >= "2026-11-12")).toBe(true);
  });

  it("preserva folgas e domingos travados pelo gerente", () => {
    const travas = [
      { colaboradorId: alvo.id, data: "2026-11-04", situacao: "folga" as const },
      { colaboradorId: alvo.id, data: "2026-11-22", situacao: "domingo" as const },
    ];
    const r = gerarEscala(entrada(equipe, cobertura, { travas }));
    expect(r.celulas[alvo.id]["2026-11-04"]).toBe("folga");
    expect(r.celulas[alvo.id]["2026-11-22"]).toBe("domingo");
    expect(["2026-11-02", "2026-11-03"].every((d) => r.celulas[alvo.id][d] === "trabalha")).toBe(true);
    expect(contar(r, alvo.id, "folga")).toBe(4);
    expect(contar(r, alvo.id, "domingo")).toBe(1);
    expect(r.travados).toContain(`${alvo.id}|2026-11-04`);
  });

  it("folga semanal travada num domingo também vale como descanso de domingo", () => {
    const alvo = equipe[0];
    const domingos = ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"];
    const travas = domingos.map((data) => ({ colaboradorId: alvo.id, data, situacao: "folga" as const }));
    const r = gerarEscala(entrada(equipe, cobertura, { travas }));
    for (const d of domingos) expect(r.celulas[alvo.id][d]).toBe("folga");
    expect(contar(r, alvo.id, "domingo")).toBe(0); // não sobra outro domingo para descansar
    expect(r.avisos.some((a) => a.includes("sem domingo disponível"))).toBe(false);
    expect(contar(r, alvo.id, "folga")).toBe(5); // só as dos domingos: a semana já tem folga
  });

  it("feriado não altera a distribuição, só é informado", () => {
    const base = gerarEscala(entrada(equipe, cobertura));
    const r = gerarEscala(entrada(equipe, cobertura, { feriados: ["2026-11-02", "2026-12-25"] }));
    expect(r.feriados).toEqual(["2026-11-02"]);
    expect(r.celulas).toEqual(base.celulas);
  });

  it("nunca muda o turno nem a função de ninguém", () => {
    const r = gerarEscala(entrada(equipe, cobertura));
    expect(Object.keys(r.celulas).sort()).toEqual(equipe.map((c) => c.id).sort());
  });
});

describe("regras trabalhistas", () => {
  const { equipe, cobertura } = quadroApertado();
  const legais = (itens: [string, string | null, boolean][]) =>
    itens.map(([chave, valor, validado]) => ({ chave, valor, validado }));

  it("parâmetro legal sem validação não gera conflito, só aviso", () => {
    const r = gerarEscala(entrada(equipe, cobertura, {
      parametros: { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: legais([["descanso_entre_jornadas_horas", null, false]]) },
    }));
    expect(r.regular).toBe(true);
    expect(r.resumo.legaisNaoVerificados).toBe(1);
    expect(r.avisos.some((a) => a.includes("descanso_entre_jornadas_horas"))).toBe(true);
  });

  it("descanso entre jornadas validado: 15h40 nos dois turnos (inclusive o que passa da meia-noite)", () => {
    const parametros = (h: string) => ({ diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: legais([["descanso_entre_jornadas_horas", h, true]]) });
    expect(gerarEscala(entrada(equipe, cobertura, { parametros: parametros("11") })).regular).toBe(true);
    const r = gerarEscala(entrada(equipe, cobertura, { parametros: parametros("16") }));
    expect(r.regular).toBe(false);
    expect(r.conflitos.filter((c) => c.codigo === "descanso_entre_jornadas")).toHaveLength(2);
  });

  it("máximo de dias seguidos validado é respeitado quando há solução", () => {
    const r = gerarEscala(entrada(equipe, cobertura, {
      parametros: { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: legais([["dias_consecutivos_maximos", "6", true]]) },
    }));
    expect(r.conflitos.filter((c) => c.codigo === "dias_consecutivos")).toHaveLength(0);
    expect(r.regular).toBe(true);
  });

  it("uma regra impossível deixa a escala marcada com conflito, nunca regular", () => {
    const r = gerarEscala(entrada(equipe, cobertura, {
      parametros: { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: legais([["dias_consecutivos_maximos", "2", true]]) },
    }));
    expect(r.regular).toBe(false);
    expect(r.resumo.conflitos).toBeGreaterThan(0);
  });

  it("jornada semanal e diária validadas", () => {
    const r = gerarEscala(entrada(equipe, cobertura, {
      parametros: { diasFolgaSemanal: [1, 2, 3], domingosPorMes: 1, legais: legais([["jornada_maxima_diaria_horas", "7", true], ["jornada_semanal_horas", "44", true]]) },
    }));
    expect(r.conflitos.filter((c) => c.codigo === "jornada_diaria")).toHaveLength(2); // 7h20 efetivas > 7h
    expect(r.conflitos.filter((c) => c.codigo === "jornada_semanal")).toHaveLength(0); // 6 x 7h20 = 44h
  });

  it("avaliarEscala recalcula uma escala editada à mão", () => {
    const base = gerarEscala(entrada(equipe, cobertura));
    const editada = JSON.parse(JSON.stringify(base.celulas));
    for (const d of base.dias) editada[equipe[0].id][d] = "folga"; // absurdo: folga o mês todo
    const r = avaliarEscala(entrada(equipe, cobertura), editada);
    expect(r.resumo.folgasProgramadas).toBeGreaterThan(base.resumo.folgasProgramadas);
    expect(r.resumo.diasComDeficit).toBeGreaterThan(base.resumo.diasComDeficit);
  });
});

describe("regime 5x2 (EC 141/2026), a partir de janeiro/2027", () => {
  const equipe = [
    pessoa("Ana", "dia", CAIXA), pessoa("Bia", "dia", CAIXA), pessoa("Caio", "dia", CAIXA), pessoa("Dani", "dia", CAIXA),
    pessoa("Edu", "noite", EXP), pessoa("Fabi", "noite", EXP), pessoa("Gil", "noite", EXP), pessoa("Hana", "noite", EXP),
  ];
  const cobertura = [cob("dia", CAIXA, 2), cob("noite", EXP, 2)];
  const casa = { diasFolgaSemanal: [1, 2, 3, 4], domingosPorMes: 1, legais: [] }; // regra real da casa: folga de segunda a quinta
  const repouso = (r: ResultadoMotor, id: string, d: string) => r.celulas[id][d] === "folga" || r.celulas[id][d] === "domingo";
  const semanasInteiras = (r: ResultadoMotor) => {
    const segundas = r.dias.filter((d) => diaDaSemana(d) === 1);
    return segundas.map((s) => Array.from({ length: 7 }, (_, i) => new Date(new Date(`${s}T12:00:00`).getTime() + i * 86400000).toISOString().slice(0, 10))).filter((sem) => sem.every((d) => r.dias.includes(d)));
  };

  it("cada semana inteira de janeiro/2027 dá 2 dias de repouso a cada pessoa", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: casa }));
    const semanas = semanasInteiras(r);
    expect(semanas.length).toBeGreaterThanOrEqual(3);
    for (const c of equipe) for (const sem of semanas) expect(sem.filter((d) => repouso(r, c.id, d)).length).toBe(2);
    expect(r.conflitos.filter((x) => x.codigo === "repouso_semanal")).toEqual([]);
  });

  it("as folgas nunca são seguidas, nem entre uma semana e outra", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: casa }));
    for (const c of equipe) for (let i = 0; i + 1 < r.dias.length; i++) expect(repouso(r, c.id, r.dias[i]) && repouso(r, c.id, r.dias[i + 1])).toBe(false);
    expect(r.conflitos.filter((x) => x.codigo === "folgas_seguidas")).toEqual([]);
  });

  it("mantém 1 domingo de descanso no mês (o domingo conta como uma das 2 folgas da semana)", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: casa }));
    for (const c of equipe) expect(contar(r, c.id, "domingo")).toBe(1);
    // A semana do domingo de descanso não ganha uma 3ª folga.
    for (const c of equipe) for (const sem of semanasInteiras(r)) expect(sem.filter((d) => repouso(r, c.id, d)).length).toBe(2);
  });

  const diasLiberados = { diasFolgaSemanal: [1, 2, 3, 4, 5, 6], domingosPorMes: 1, legais: [] };

  it("as duas folgas seguem os dias de folga da casa: com segunda a quinta, nada de folga em sexta ou sábado", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: { diasFolgaSemanal: [1, 2, 3, 4], domingosPorMes: 1, legais: [] } }));
    for (const c of equipe) for (const d of r.dias) if (r.celulas[c.id][d] === "folga") expect([1, 2, 3, 4]).toContain(diaDaSemana(d));
    expect(r.conflitos.filter((x) => x.codigo === "repouso_semanal" || x.codigo === "folgas_seguidas")).toEqual([]);
  });

  it("sexta 01/01/2027 já é 5x2: cada pessoa tem 1 repouso entre 01 e 03/01 (o outro foi dado em dezembro)", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: diasLiberados }));
    for (const c of equipe) expect(["2027-01-01", "2027-01-02", "2027-01-03"].filter((d) => repouso(r, c.id, d)).length).toBe(1);
    expect(r.conflitos.filter((x) => x.codigo === "repouso_semanal")).toEqual([]);
  });

  it("trecho de transição: sem repouso entre 01 e 03/01 vira conflito; mês que começa em segunda não tem trecho", () => {
    const travas = ["2027-01-01", "2027-01-02", "2027-01-03"].map((data) => ({ colaboradorId: equipe[0].id, data, situacao: "trabalha" as const }));
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, travas, parametros: diasLiberados }));
    expect(r.conflitos.some((x) => x.codigo === "repouso_semanal" && x.colaboradorId === equipe[0].id && x.data === "2027-01-01")).toBe(true);
    expect(trechoDeTransicao(diasDoMes(2027, 2), [1, 2, 3])).toBeNull(); // 01/02/2027 é segunda
    expect(trechoDeTransicao(diasDoMes(2027, 1), [1, 2, 3, 4])).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(trechoDeTransicao(diasDoMes(2026, 12), [1, 2, 3])).toBeNull();
  });

  it("é determinística", () => {
    const a = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: casa }));
    const b = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, parametros: casa }));
    expect(a.celulas).toEqual(b.celulas);
  });

  it("antes da vigência (dezembro/2026) continua 6x1: 1 folga por semana", () => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2026, mes: 12 }));
    for (const c of equipe) for (const sem of semanasInteiras(r)) expect(sem.filter((d) => r.celulas[c.id][d] === "folga").length).toBe(1);
  });

  it("confere o que o gerente travou: semana sem 2 repousos e folgas seguidas viram conflito", () => {
    const ana = equipe[0].id;
    const travas = [
      ...["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17"].map((data) => ({ colaboradorId: ana, data, situacao: "trabalha" as const })),
      { colaboradorId: equipe[1].id, data: "2027-01-19", situacao: "folga" as const },
      { colaboradorId: equipe[1].id, data: "2027-01-20", situacao: "folga" as const },
    ];
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, travas }));
    expect(r.conflitos.some((x) => x.codigo === "repouso_semanal" && x.colaboradorId === ana)).toBe(true);
    expect(r.conflitos.some((x) => x.codigo === "folgas_seguidas" && x.colaboradorId === equipe[1].id)).toBe(true);
  });

  it("limite de horas da semana: 42 h até 15/12/2027 e 40 h depois", () => {
    const j42 = [{ turno: "dia" as const, horaInicio: "08:00", horaFim: "17:24", intervaloMinutos: 60 }, { turno: "noite" as const, horaInicio: "15:00", horaFim: "00:24", intervaloMinutos: 60 }];
    const ok = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 3, jornadas: j42 }));
    expect(ok.conflitos.filter((x) => x.codigo === "jornada_semanal_regime")).toEqual([]);
    const tarde = gerarEscala(entrada(equipe, cobertura, { ano: 2028, mes: 1, jornadas: j42 }));
    expect(tarde.conflitos.some((x) => x.codigo === "jornada_semanal_regime")).toBe(true);
  });

  it("jornada acima de 8 h por dia gera aviso de que exige acordo ou convenção", () => {
    const j42 = [{ turno: "dia" as const, horaInicio: "08:00", horaFim: "17:24", intervaloMinutos: 60 }, { turno: "noite" as const, horaInicio: "15:00", horaFim: "00:24", intervaloMinutos: 60 }];
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 3, jornadas: j42 }));
    expect(r.avisos.join("\n")).toContain("acordo ou convenção coletiva");
    expect(r.resumo.legaisNaoVerificados).toBeGreaterThan(0);
    const sem = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 3 }));
    expect(sem.avisos.join("\n")).not.toContain("acordo ou convenção coletiva");
  });
});

describe('regra "nunca folgam no mesmo dia" (folgas_separadas)', () => {
  const casa = { diasFolgaSemanal: [1, 2, 3, 4], domingosPorMes: 1, legais: [] };
  const sushiDia = pessoa("SushiDia", "dia", SUSHI);
  const sushiNoite = pessoa("SushiNoite", "noite", SUSHI);
  const leo = pessoa("Leo", "dia", COZ);
  const maria = pessoa("Maria", "dia", COZ);
  const kal = pessoa("Kal", "noite", COZ);
  const alberto = pessoa("Alberto", "noite", COZ);
  const extras = [pessoa("Ana", "dia", CAIXA), pessoa("Bia", "dia", CAIXA), pessoa("Caio", "noite", CAIXA), pessoa("Dani", "noite", CAIXA)];
  const equipe = [sushiDia, sushiNoite, leo, maria, kal, alberto, ...extras];
  const cobertura = [cob("dia", SUSHI, 1), cob("noite", SUSHI, 1), cob("dia", COZ, 1), cob("noite", COZ, 1), cob("dia", CAIXA, 1), cob("noite", CAIXA, 1)];
  const regras = [
    { tipo: "folgas_separadas" as const, funcaoId: SUSHI },
    { tipo: "folgas_separadas" as const, colaboradorA: leo.id, colaboradorB: maria.id },
    { tipo: "folgas_separadas" as const, colaboradorA: kal.id, colaboradorB: alberto.id },
  ];
  const descansa = (r: ResultadoMotor, id: string, d: string) => r.celulas[id][d] === "folga" || r.celulas[id][d] === "domingo";

  it.each([[2027, 1], [2027, 2], [2026, 12]])("nunca coloca os pares de folga no mesmo dia (%i-%i)", (ano, mes) => {
    const r = gerarEscala(entrada(equipe, cobertura, { ano, mes, regras, parametros: casa }));
    for (const [a, b] of [[sushiDia, sushiNoite], [leo, maria], [kal, alberto]]) {
      for (const d of r.dias) expect(descansa(r, a.id, d) && descansa(r, b.id, d)).toBe(false);
    }
    expect(r.conflitos.filter((x) => x.codigo === "folgas_juntas")).toEqual([]);
  });

  it("não quebra a regra nem quando a equipe é curta: o par fica sem a folga e o conflito é de repouso, não de folgas juntas", () => {
    const dois = [leo, maria];
    const r = gerarEscala(entrada(dois, [cob("dia", COZ, 1)], { ano: 2027, mes: 1, regras: [regras[1]], parametros: { diasFolgaSemanal: [1], domingosPorMes: 0, legais: [] } }));
    for (const d of r.dias) expect(descansa(r, leo.id, d) && descansa(r, maria.id, d)).toBe(false);
    expect(r.conflitos.some((x) => x.codigo === "folgas_juntas")).toBe(false);
  });

  it("edição manual que contraria a regra vira conflito folgas_juntas", () => {
    const travas = [leo, maria].map((c) => ({ colaboradorId: c.id, data: "2027-01-12", situacao: "folga" as const }));
    const r = gerarEscala(entrada(equipe, cobertura, { ano: 2027, mes: 1, regras, parametros: casa, travas }));
    expect(r.conflitos.some((x) => x.codigo === "folgas_juntas" && x.data === "2027-01-12")).toBe(true);
  });

  it("ignora a regra se alguém do par não está ativo na unidade", () => {
    const r = gerarEscala(entrada([leo, ...extras], cobertura.slice(2), { ano: 2027, mes: 1, regras: [regras[1]], parametros: casa }));
    expect(r.conflitos.some((x) => x.codigo === "folgas_juntas")).toBe(false);
  });
});

describe("unidade pequena com várias regras de não folgar juntos (caso da Praia Grande, janeiro/2027)", () => {
  const CX = "f-cx", AJ = "f-aj", EXPD = "f-exp";
  const c = (id: string, nome: string, turno: "dia" | "noite", f: string) => ({ id, nome, turno, funcaoPrincipalId: f, funcoesAdicionais: [], admissao: null, desligamento: null });
  const equipe = [c("ale", "Ale", "noite", EXPD), c("bru", "Bru", "dia", AJ), c("cle", "Cle", "noite", AJ), c("joa", "Joa", "noite", AJ), c("dav", "Dav", "dia", CX), c("raf", "Raf", "noite", CX), c("edu", "Edu", "dia", AJ), c("fel", "Fel", "noite", AJ)];
  const cb = (turno: "dia" | "noite", f: string, ideal: number, min: number | null) => ({ turno, funcaoId: f, diaSemana: null, ideal, minimoReduzido: min });
  const base = entrada(equipe, [cb("dia", CX, 1, 1), cb("dia", AJ, 2, null), cb("noite", CX, 1, 1), cb("noite", EXPD, 1, 1), cb("noite", AJ, 2, 1)], {
    ano: 2027, mes: 1, parametros: { diasFolgaSemanal: [1, 2, 3, 4], domingosPorMes: 1, legais: [] },
    regras: [
      { tipo: "folgas_separadas", colaboradorA: "bru", colaboradorB: "joa" },
      { tipo: "folgas_separadas", colaboradorA: "fel", colaboradorB: "cle" },
      { tipo: "folgas_separadas", colaboradorA: "dav", colaboradorB: "raf" },
    ],
  });

  it("nenhuma folga seguida e nenhum par folga junto", () => {
    const r = gerarEscala(base);
    expect(r.conflitos.filter((x) => x.codigo === "folgas_seguidas" || x.codigo === "folgas_juntas" || x.codigo === "repouso_semanal")).toEqual([]);
    for (const [a, b] of [["bru", "joa"], ["fel", "cle"], ["dav", "raf"]]) {
      for (const d of r.dias) expect([r.celulas[a][d], r.celulas[b][d]].every((s) => s === "folga" || s === "domingo")).toBe(false);
    }
  });
  it("continua determinística", () => {
    expect(gerarEscala(base).celulas).toEqual(gerarEscala(base).celulas);
  });
});
