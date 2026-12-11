// Regras da ESCRITA no Secullum (justificar falta, afastamentos). Funções puras (testadas): decidem o que pode e o que será enviado.
// Nada aqui fala com a rede.

import { AFASTAMENTO_MAX_DIAS, DIAS_PARA_FRENTE_MAX, DIAS_PARA_TRAS_MAX, PALAVRA_DO_FUNCIONARIO_TESTE } from "@/config/escrita";
import { valorDoCampo } from "@/lib/integracoes/secullum";
import { somarDiasData } from "@/lib/vendas/datas";

const HORA = /^\d{1,2}[:.]\d{2}/;
const texto = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const DATA = /^\d{4}-\d{2}-\d{2}$/;
export const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** No modo teste só escreve para quem tem "Teste" como primeira palavra do nome. */
export function liberadoParaEscrita(nome: string, modoTeste: boolean, palavra = PALAVRA_DO_FUNCIONARIO_TESTE): string | null {
  if (!modoTeste) return null;
  const primeira = semAcento(nome.trim()).split(/\s+/)[0] ?? "";
  return primeira === palavra ? null : "Modo teste: por enquanto o app só escreve no Secullum para o funcionário de teste (nome começando com “Teste”).";
}

// ---------------------------------------------------------------- o dia no Secullum

export type EstadoDoDia = {
  batidas: { coluna: string; hora: string }[]; // valores que parecem horário
  justificativas: { grupo: number; coluna: string; texto: string }[]; // texto que não é horário
};

/** Lê a linha agrupada do dia (Entrada1..5/Saida1..5): o que é batida e o que é justificativa (texto). */
export function estadoDoDia(linha: unknown): EstadoDoDia {
  const e: EstadoDoDia = { batidas: [], justificativas: [] };
  if (!linha) return e;
  for (let g = 1; g <= 5; g++) {
    for (const nome of [`Entrada${g}`, `Saida${g}`]) {
      const v = texto(valorDoCampo(linha, nome));
      if (!v) continue;
      if (HORA.test(v)) e.batidas.push({ coluna: nome, hora: v.slice(0, 5) });
      else e.justificativas.push({ grupo: g, coluna: nome, texto: v });
    }
  }
  return e;
}

/** Grupos de colunas (1..5) que o horário do dia usa. folga: o horário do dia é de folga. */
export function gruposDoHorarioDoDia(horario: unknown, diaSemanaSecullum: number): { grupos: number[]; folga: boolean } {
  const dias = valorDoCampo(horario, "Dias");
  const d = Array.isArray(dias) ? dias.find((x) => Number(valorDoCampo(x, "DiaSemana")) === diaSemanaSecullum) : undefined;
  if (!d) return { grupos: [], folga: false };
  const folga = Number(valorDoCampo(d, "TipoDia")) === 2;
  const grupos: number[] = [];
  for (let g = 1; g <= 5; g++) if (HORA.test(texto(valorDoCampo(d, `Entrada${g}`))) || HORA.test(texto(valorDoCampo(d, `Saida${g}`)))) grupos.push(g);
  return { grupos, folga };
}

/** 0 = segunda ... 6 = domingo (como no resto do app). */
export const diaSemanaSecullum = (dia: string) => (new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7;

// ---------------------------------------------------------------- validações

export function validarData(dia: string, hoje: string): string | null {
  if (!DATA.test(dia)) return "Data inválida.";
  if (dia < somarDiasData(hoje, -DIAS_PARA_TRAS_MAX)) return `Só dá para mexer em datas dos últimos ${DIAS_PARA_TRAS_MAX} dias.`;
  if (dia > somarDiasData(hoje, DIAS_PARA_FRENTE_MAX)) return "Data distante demais no futuro.";
  return null;
}

/** Justificar falta de um dia: só dia que já passou (hoje e futuro seguem em aberto). */
export function validarDiaDaFalta(dia: string, hoje: string): string | null {
  const base = validarData(dia, hoje);
  if (base) return base;
  if (dia >= hoje) return "Só dá para justificar falta de um dia que já passou.";
  return null;
}

export function validarPeriodo(inicio: string, fim: string, hoje: string): string | null {
  const a = validarData(inicio, hoje);
  if (a) return a;
  const b = validarData(fim, hoje);
  if (b) return b;
  if (fim < inicio) return "A data final não pode ser antes da inicial.";
  const dias = (Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86400000 + 1;
  if (dias > AFASTAMENTO_MAX_DIAS) return `Afastamento de mais de ${AFASTAMENTO_MAX_DIAS} dias: confira as datas.`;
  return null;
}

export const NOME_ABREVIADO = /^[\p{L}\p{N}._ -]{1,7}$/u;

export type Justificativa = { abreviada: string; completa: string };

/** Justificativas ativas do Secullum, na ordem do nome. */
export function listarJustificativas(brutas: unknown): Justificativa[] {
  if (!Array.isArray(brutas)) return [];
  return brutas
    .filter((j) => valorDoCampo(j, "Desativar") !== true)
    .map((j) => ({ abreviada: texto(valorDoCampo(j, "NomeAbreviado")), completa: texto(valorDoCampo(j, "NomeCompleto")) }))
    .filter((j) => j.abreviada !== "")
    .sort((a, b) => (a.completa || a.abreviada).localeCompare(b.completa || b.abreviada, "pt-BR"));
}

// ---------------------------------------------------------------- corpos enviados

export const corpoJustificar = (cpf: string, dia: string, grupo: number, abreviada: string) => ({ Cpf: cpf, Data: dia, Grupo: grupo, Justificativa: abreviada });
export const corpoApagarColuna = (cpf: string, dia: string, coluna: string, motivo: string) => ({ Cpf: cpf, Data: dia, Coluna: coluna, Motivo: motivo.slice(0, 150) });
export const corpoAfastamento = (cpf: string, inicio: string, fim: string, abreviada: string, motivo: string, dataInclusao: string) => ({ Cpf: cpf, Inicio: inicio, Fim: fim, JustificativaNome: abreviada, DataInclusao: dataInclusao, ...(motivo ? { Motivo: motivo.slice(0, 100) } : {}) });

/**
 * O Secullum exige o campo DataInclusao no afastamento (não está na tabela do manual) e não diz o formato.
 * Tenta data e hora (AAAA-MM-DDTHH:mm:ss, horário do Brasil) e, se ele reclamar desse campo, só a data. Pedido recusado não grava nada.
 */
export function formatosDataInclusao(agora: { data: string; minutos: number }): string[] {
  const hh = String(Math.floor(agora.minutos / 60)).padStart(2, "0");
  const mm = String(agora.minutos % 60).padStart(2, "0");
  return [`${agora.data}T${hh}:${mm}:00`, agora.data];
}
export const paramsApagarAfastamento = (cpf: string, inicio: string, fim: string) => ({ dataInicio: inicio, dataFim: fim, funcionarioCpf: cpf });

// ---------------------------------------------------------------- afastamentos já existentes

export type AfastamentoLido = { inicio: string; fim: string; justificativa: string; motivo: string };

const CAMPOS_CPF = ["Cpf", "FuncionarioCpf", "CpfFuncionario"];
const cpfDe = (a: unknown) => (CAMPOS_CPF.map((c) => texto(valorDoCampo(a, c))).find((v) => v !== "") ?? "").replace(/\D/g, "");

/**
 * Afastamentos de UM funcionário. O Secullum nem sempre respeita o filtro por CPF (já devolveu afastamentos de outras pessoas),
 * então conferimos o CPF de cada registro. Se NENHUM registro traz CPF não há como saber de quem são: no modo estrito (escrita)
 * nada é aceito; no modo leitura (tela do mês) vale o filtro do servidor.
 */
export function afastamentosDoFuncionario(brutos: unknown, cpf: string, estrito = true): unknown[] {
  const lista = Array.isArray(brutos) ? brutos : [];
  if (!lista.some((a) => cpfDe(a) !== "")) return estrito ? [] : lista;
  return lista.filter((a) => cpfDe(a) === cpf);
}

export function lerAfastamentos(brutos: unknown, cpf?: string): AfastamentoLido[] {
  const lista = cpf ? afastamentosDoFuncionario(brutos, cpf) : Array.isArray(brutos) ? brutos : [];
  return lista
    .map((a) => ({ inicio: texto(valorDoCampo(a, "Inicio")).slice(0, 10), fim: texto(valorDoCampo(a, "Fim")).slice(0, 10), justificativa: texto(valorDoCampo(a, "JustificativaNome")), motivo: texto(valorDoCampo(a, "Motivo")) }))
    .filter((a) => DATA.test(a.inicio) && DATA.test(a.fim))
    .sort((a, b) => b.inicio.localeCompare(a.inicio));
}

/** Afastamentos de OUTRAS pessoas com exatamente as mesmas datas (apagar por datas poderia atingir o errado). */
export function afastamentosDeOutrosComAsMesmasDatas(brutos: unknown, cpf: string, inicio: string, fim: string): number {
  const lista = Array.isArray(brutos) ? brutos : [];
  return lista.filter((a) => cpfDe(a) !== cpf && texto(valorDoCampo(a, "Inicio")).slice(0, 10) === inicio && texto(valorDoCampo(a, "Fim")).slice(0, 10) === fim).length;
}

export const periodosSeSobrepoem = (a: { inicio: string; fim: string }, b: { inicio: string; fim: string }) => a.inicio <= b.fim && b.inicio <= a.fim;

/** O dia tem que estar dentro do vínculo: nem antes da admissão nem depois da demissão. */
export function validarVinculo(dia: string, admissao: string | null, demissao: string | null): string | null {
  const br = (d: string) => d.split("-").reverse().join("/");
  if (admissao && dia < admissao) return `Este dia (${br(dia)}) é antes da admissão do funcionário (${br(admissao)}).`;
  if (demissao && dia > demissao) return `Este dia (${br(dia)}) é depois da demissão do funcionário (${br(demissao)}).`;
  return null;
}

// ---------------------------------------------------------------- diagnóstico da conta de escrita (só leitura)

export type Visibilidade = { empresasVisiveis: string[]; empresasDoProjetoQueNaoEnxerga: string[]; funcionarios: number; testeVisivel: boolean };

/** O que a conta de escrita enxerga: compara as empresas do projeto com as empresas e funcionários que ela lê. */
export function analisarVisibilidade(empresasDoProjeto: { empresaId: number; nome: string }[], empresasApi: unknown, funcionariosApi: unknown, palavraTeste = PALAVRA_DO_FUNCIONARIO_TESTE): Visibilidade {
  const empresas = Array.isArray(empresasApi) ? empresasApi : [];
  const ids = new Set(empresas.map((e) => Number(valorDoCampo(e, "Id"))));
  const funcs = Array.isArray(funcionariosApi) ? funcionariosApi : [];
  return {
    empresasVisiveis: empresas.map((e) => texto(valorDoCampo(e, "Nome"))).filter(Boolean),
    empresasDoProjetoQueNaoEnxerga: empresasDoProjeto.filter((e) => !ids.has(e.empresaId)).map((e) => e.nome),
    funcionarios: funcs.length,
    testeVisivel: funcs.some((f) => semAcento(texto(valorDoCampo(f, "Nome"))).split(/\s+/)[0] === palavraTeste),
  };
}

// ---------------------------------------------------------------- batida manual

export const COLUNAS_BATIDA = Array.from({ length: 5 }, (_, i) => [`Entrada${i + 1}`, `Saida${i + 1}`]).flat();
export const rotuloColuna = (c: string) => c.replace(/^Entrada(\d)$/, "Entrada $1").replace(/^Saida(\d)$/, "Saída $1");

export const MOTIVOS_BATIDA = ["Esqueceu de bater", "Erro no relógio", "Outro"] as const;

/** Motivo enviado ao Secullum (obrigatório, até 150 caracteres): a opção escolhida mais o texto livre. "Outro" exige o texto. */
export function montarMotivo(escolha: string, livre: string): { motivo: string } | { erro: string } {
  const texto = livre.trim();
  if (!(MOTIVOS_BATIDA as readonly string[]).includes(escolha)) return { erro: "Escolha o motivo." };
  if (escolha === "Outro" && !texto) return { erro: "Escreva o motivo." };
  return { motivo: (escolha === "Outro" ? texto : texto ? `${escolha}: ${texto}` : escolha).slice(0, 150) };
}

export const horaValida = (h: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);

export type TipoDaColuna = "vazia" | "original" | "manual" | "pre_assinalada" | "justificativa";
export type ColunaDoDia = { coluna: string; tipo: TipoDaColuna; valor: string };

/** As 10 colunas do cartão do dia: o que há em cada uma e de que tipo (batida original, manual, pré-assinalada ou justificativa). */
export function colunasDoDia(linha: unknown): ColunaDoDia[] {
  return COLUNAS_BATIDA.map((coluna) => {
    const valor = texto(valorDoCampo(linha, coluna));
    if (!valor) return { coluna, tipo: "vazia" as const, valor: "" };
    if (!HORA.test(valor)) return { coluna, tipo: "justificativa" as const, valor };
    const t = Number(valorDoCampo(valorDoCampo(linha, `FonteDados${coluna}`), "Tipo"));
    return { coluna, tipo: t === 1 ? ("manual" as const) : t === 2 ? ("pre_assinalada" as const) : ("original" as const), valor: valor.slice(0, 5) };
  });
}

const minutosDoDia = (h: string) => {
  const [hh, mm] = h.split(":").map(Number);
  const m = hh * 60 + mm;
  return hh < 5 ? m + 1440 : m; // o dia de trabalho só vira às 05:00: 00:20 é depois de 23:00
};

export type PlanoBatidaManual = { acao: "incluir" | "editar" | "substituir"; avisos: string[] };

/** Decide o que acontece ao colocar `hora` na `coluna`; ou devolve o erro (coluna com batida original, hora inválida). */
export function planoBatidaManual(colunas: ColunaDoDia[], coluna: string, hora: string): PlanoBatidaManual | { erro: string } {
  if (!COLUNAS_BATIDA.includes(coluna)) return { erro: "Escolha a coluna." };
  if (!horaValida(hora)) return { erro: "Informe a hora no formato HH:mm." };
  const alvo = colunas.find((c) => c.coluna === coluna)!;
  if (alvo.tipo === "original") return { erro: `A coluna ${rotuloColuna(coluna)} já tem uma batida original (${alvo.valor}). O Secullum não deixa trocar batida original; apague a batida errada primeiro.` };
  const avisos: string[] = [];
  const i = COLUNAS_BATIDA.indexOf(coluna);
  const m = minutosDoDia(hora);
  const antes = [...colunas.slice(0, i)].reverse().find((c) => c.tipo !== "vazia" && c.tipo !== "justificativa");
  const depois = colunas.slice(i + 1).find((c) => c.tipo !== "vazia" && c.tipo !== "justificativa");
  if (antes && minutosDoDia(antes.valor) > m) avisos.push(`Fora de ordem: ${rotuloColuna(antes.coluna)} é ${antes.valor}, depois de ${hora}.`);
  if (depois && minutosDoDia(depois.valor) < m) avisos.push(`Fora de ordem: ${rotuloColuna(depois.coluna)} é ${depois.valor}, antes de ${hora}.`);
  for (const v of [antes, depois]) if (v && Math.abs(minutosDoDia(v.valor) - m) <= 10) avisos.push(`${hora} fica a ${Math.abs(minutosDoDia(v.valor) - m)} min de ${rotuloColuna(v.coluna)} (${v.valor}): pode ser batida duplicada.`);
  if (alvo.tipo === "justificativa") avisos.push(`A coluna tem a justificativa ${alvo.valor}: o Secullum apaga a justificativa e a coluna par dela ao incluir a batida.`);
  return { acao: alvo.tipo === "manual" ? "editar" : alvo.tipo === "justificativa" ? "substituir" : "incluir", avisos };
}

export const corpoBatidaManual = (cpf: string, dia: string, coluna: string, hora: string, motivo: string) => ({ Cpf: cpf, Data: dia, Coluna: coluna, Hora: hora, Motivo: motivo });


// ---------------------------------------------------------------- diagnóstico de UM funcionário (só leitura, sem dados pessoais)

export type SituacaoDoFuncionario = {
  achadoPeloId: boolean;
  empresaVisivel: boolean;
  temPis: boolean;
  temNumeroFolha: boolean;
  /** Como o CPF está guardado no Secullum: só dígitos, com pontuação, ausente ou outro. Nunca o número. */
  formatoDoCpf: "so_digitos" | "com_pontuacao" | "ausente" | "outro";
  /** Quantos registros o Secullum devolve ao buscar por CPF (a rota que a gravação costuma usar para achar a pessoa). */
  achadosPorCpf: number | null;
  /** Situação do vínculo hoje, segundo o cadastro: ativo, desligado ou com admissão ainda no futuro. */
  vinculo: "ativo" | "desligado" | "admissao_futura" | "sem_data";
  /** Quantos cadastros da lista têm o mesmo CPF (mais de 1 = CPF repetido, o que confunde a busca). */
  cpfRepetidoNaLista: number;
  /** Mesma busca por CPF, mas mandando só os dígitos. */
  achadosPorCpfSoDigitos: number | null;
  /** Quantos funcionários visíveis têm o PIS vazio (se a busca for por PIS vazio, todos eles "batem"). */
  semPisNaEmpresa: number;
};

export function situacaoDoFuncionario(funcionariosApi: unknown, id: number, empresasApi: unknown, achadosPorCpf: number | null, achadosPorCpfSoDigitos: number | null = null, hoje = ""): SituacaoDoFuncionario {
  const funcs = Array.isArray(funcionariosApi) ? funcionariosApi : [];
  const f = funcs.find((x) => Number(valorDoCampo(x, "Id")) === id);
  const cpf = texto(valorDoCampo(f, "Cpf")).trim();
  const empresaId = Number(valorDoCampo(f, "EmpresaId"));
  const empresas = Array.isArray(empresasApi) ? empresasApi : [];
  const pisDe = (x: unknown) => texto(valorDoCampo(x, "NumeroPis")).replace(/\D/g, "");
  return {
    achadoPeloId: !!f,
    empresaVisivel: !!f && empresas.some((e) => Number(valorDoCampo(e, "Id")) === empresaId),
    temPis: !!f && pisDe(f) !== "",
    temNumeroFolha: !!f && texto(valorDoCampo(f, "NumeroFolha")).trim() !== "",
    formatoDoCpf: !cpf ? "ausente" : /^\d{11}$/.test(cpf) ? "so_digitos" : /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(cpf) ? "com_pontuacao" : "outro",
    achadosPorCpf,
    achadosPorCpfSoDigitos,
    cpfRepetidoNaLista: cpf ? funcs.filter((x) => texto(valorDoCampo(x, "Cpf")).replace(/\D/g, "") === cpf.replace(/\D/g, "")).length : 0,
    vinculo: !f ? "sem_data" : texto(valorDoCampo(f, "Demissao")).slice(0, 10) ? "desligado" : hoje && texto(valorDoCampo(f, "Admissao")).slice(0, 10) > hoje ? "admissao_futura" : texto(valorDoCampo(f, "Admissao")).slice(0, 10) ? "ativo" : "sem_data",
    semPisNaEmpresa: f ? funcs.filter((x) => Number(valorDoCampo(x, "EmpresaId")) === empresaId && pisDe(x) === "").length : 0,
  };
}


// ---------------------------------------------------------------- varredura da busca por CPF (só leitura, sem dados pessoais)

export type ResumoBuscaPorCpf = { empresa: string; total: number; achados: number; naoAchados: number; naoAchadosSemPis: number; naoAchadosDesligados: number; erros: number };

/** Junta o resultado da busca por CPF de cada funcionário em uma linha por empresa. `resultados`: id do funcionário → registros achados (-1 = erro). */
export function resumirBuscaPorCpf(funcionariosApi: unknown, empresasApi: unknown, resultados: Map<number, number>): ResumoBuscaPorCpf[] {
  const funcs = Array.isArray(funcionariosApi) ? funcionariosApi : [];
  const empresas = Array.isArray(empresasApi) ? empresasApi : [];
  return empresas.map((e) => {
    const id = Number(valorDoCampo(e, "Id"));
    const meus = funcs.filter((f) => Number(valorDoCampo(f, "EmpresaId")) === id && resultados.has(Number(valorDoCampo(f, "Id"))));
    const nao = meus.filter((f) => resultados.get(Number(valorDoCampo(f, "Id"))) === 0);
    return {
      empresa: texto(valorDoCampo(e, "Nome")),
      total: meus.length,
      achados: meus.filter((f) => (resultados.get(Number(valorDoCampo(f, "Id"))) ?? 0) > 0).length,
      naoAchados: nao.length,
      naoAchadosSemPis: nao.filter((f) => texto(valorDoCampo(f, "NumeroPis")).replace(/\D/g, "") === "").length,
      naoAchadosDesligados: nao.filter((f) => texto(valorDoCampo(f, "Demissao")).slice(0, 10) !== "").length,
      erros: meus.filter((f) => (resultados.get(Number(valorDoCampo(f, "Id"))) ?? 0) < 0).length,
    };
  });
}


// ---------------------------------------------------------------- diferenças entre dois cadastros (só nomes de campos e sim/não)

export type DiferencaDeCampo = { campo: string; a: string; b: string };

const CAMPOS_PESSOAIS = /cpf|pis|nome|rg|identificador|folha|email|telefone|celular|endereco|cep|bairro|cidade|mae|pai|nascimento|senha|foto|carteira|ctps|cartao|matricula|codigo|numero/i;

function resumoDoValor(v: unknown): string {
  if (v === null || v === undefined || v === "") return "vazio";
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (Array.isArray(v)) return v.length ? "lista preenchida" : "vazio";
  if (typeof v === "object") return "preenchido";
  return "preenchido";
}

/** Campos do cadastro que diferem entre dois funcionários, só em termos de vazio/preenchido/sim/não. Campos que parecem dado pessoal nunca mostram valor. */
export function diferencasDeCadastro(a: unknown, b: unknown): DiferencaDeCampo[] {
  const oa = a && typeof a === "object" ? (a as Record<string, unknown>) : {};
  const ob = b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  const campos = [...new Set([...Object.keys(oa), ...Object.keys(ob)])].filter((c) => !["Id", "EmpresaId", "HorarioId", "FuncaoId", "DepartamentoId", "Empresa", "Horario", "Funcao", "Departamento"].includes(c));
  return campos
    .map((campo) => ({ campo, a: resumoDoValor(oa[campo]), b: resumoDoValor(ob[campo]) }))
    .filter((d) => d.a !== d.b && !(CAMPOS_PESSOAIS.test(d.campo) && d.a !== "vazio" && d.b !== "vazio"))
    .sort((x, y) => x.campo.localeCompare(y.campo));
}
