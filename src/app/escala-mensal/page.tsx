"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CabecalhoPagina } from "@/components/CabecalhoPagina";
import { CalendarioEscala } from "@/components/escala/CalendarioEscala";
import { DialogoEdicao, type PedidoEdicao } from "@/components/escala/DialogoEdicao";
import { CalendarioEscalados } from "@/components/escala/CalendarioEscalados";
import { GradeEscala } from "@/components/escala/GradeEscala";
import { HistoricoEscala } from "@/components/escala/HistoricoEscala";
import { PainelDia } from "@/components/escala/PainelDia";
import { CELULA } from "@/components/escala/rotulos";
import { Icone } from "@/components/Icones";
import { useSessao } from "@/components/Sessao";
import { SeletorUnidade, useUnidades } from "@/components/SeletorUnidade";
import { DIAS_SEMANA_CURTO, dataBR, hojeISO, paraData } from "@/lib/datas";
import { ehRH } from "@/lib/acesso";
import { rotuloFuncao } from "@/lib/funcoes";
import { carregarDados, ROTULO_STATUS, type Dados } from "@/lib/escala/carregar";
import { dimensionar } from "@/lib/escala/dimensionamento";
import { avaliarEscala, diasDoMes, gerarEscala } from "@/lib/escala/motor";
import { escalaPublicada, textoConfirmarPublicacao, textoConfirmarReabertura, ultimaPublicacao } from "@/lib/escala/publicacao";
import type { Celulas, Situacao, Trava } from "@/lib/escala/tipos";


// Impressão da escala (grade, calendário ou escalados): só a área da escala, em A4 paisagem. Pode ocupar mais de uma página; dias e linhas não são cortados ao meio.
const CSS_IMPRESSAO = `
@media print {
  @page { size: A4 landscape; margin: 8mm; }
  body * { visibility: hidden !important; }
  .area-impressao, .area-impressao * { visibility: visible !important; }
  .area-impressao { position: absolute; left: 0; top: 0; width: 100%; background: #fff; }
  .area-impressao, .area-impressao * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .area-impressao .so-impressao { display: block !important; }
  .area-impressao .rolagem { overflow: visible !important; border-radius: 0 !important; }
  .area-impressao .larg-impressao { min-width: 0 !important; }
  .area-impressao table { width: 100%; font-size: 9px; }
  .area-impressao thead { display: table-header-group; }
  .area-impressao tr, .area-impressao .cel-imp { break-inside: avoid; page-break-inside: avoid; }
  .area-impressao tbody button { height: 22px !important; min-width: 0 !important; }
  .area-impressao tbody td:first-child { position: static !important; }
  .area-impressao .cel-imp { min-height: 70px !important; font-size: 9px !important; }
}`;

type Visao = "grade" | "calendario" | "escalados";

export default function EscalaMensal() {
  const { perfil } = useSessao();
  const { unidades, unidadeId, setUnidadeId, erro: erroUnidades } = useUnidades();
  const [mesAno, setMesAno] = useState(() => hojeISO().slice(0, 7));
  const [dados, setDados] = useState<Dados | null>(null);
  const [celulas, setCelulas] = useState<Celulas | null>(null);
  const [travas, setTravas] = useState<Trava[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [visao, setVisao] = useState<Visao>("grade");
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<PedidoEdicao | null>(null);
  const [historico, setHistorico] = useState(false);
  const [publicacao, setPublicacao] = useState<{ quando: string; quem: string | null } | null>(null);
  const [mudandoEstado, setMudandoEstado] = useState(false);

  const [ano, mes] = mesAno.split("-").map(Number);
  const mesValido = Number.isInteger(ano) && Number.isInteger(mes) && mes >= 1 && mes <= 12;

  // Lembra a visão escolhida neste aparelho.
  useEffect(() => {
    try {
      const v = localStorage.getItem("escala.visao");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v === "grade" || v === "calendario" || v === "escalados") setVisao(v);
    } catch {
      /* sem armazenamento: segue com a grade */
    }
  }, []);
  function mudarVisao(v: Visao) {
    setVisao(v);
    try {
      localStorage.setItem("escala.visao", v);
    } catch {
      /* ignora */
    }
  }

  const carregar = useCallback(async () => {
    if (!unidadeId || !mesValido) return;
    setCarregando(true);
    try {
      const d = await carregarDados(unidadeId, ano, mes);
      setDados(d);
      setCelulas(d.celulasSalvas);
      setTravas(d.entrada.travas);
      setErro(null);
    } catch (ex) {
      setDados(null);
      setCelulas(null);
      const msg = (ex as { message?: string }).message ?? String(ex);
      setErro(`${msg}. Se a tabela não existe, rode o SQL 05_escala_mensal.sql.`);
    }
    setCarregando(false);
  }, [unidadeId, ano, mes, mesValido]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
  }, [carregar]);

  // Quem publicou e quando (vem da auditoria; se não der para ler, só não mostra).
  const escalaId = dados?.escala?.id ?? null;
  const statusEscala = dados?.escala?.status ?? null;
  useEffect(() => {
    if (!escalaId || !escalaPublicada(statusEscala)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPublicacao(null);
      return;
    }
    let cancelado = false;
    (async () => {
      try {
        const db = supabase();
        const { data } = await db.from("auditoria").select("usuario_id, criado_em, antes, depois").eq("tabela", "escalas_mensais").eq("registro_id", escalaId).order("criado_em", { ascending: false }).limit(50);
        const p = ultimaPublicacao((data ?? []) as Parameters<typeof ultimaPublicacao>[0]);
        if (!p) {
          if (!cancelado) setPublicacao(null);
          return;
        }
        let quem: string | null = null;
        if (p.usuarioId) quem = (await db.from("perfis").select("nome").eq("id", p.usuarioId).maybeSingle()).data?.nome ?? null;
        if (!cancelado) setPublicacao({ quando: p.quando, quem });
      } catch {
        if (!cancelado) setPublicacao(null);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [escalaId, statusEscala]);

  const entrada = useMemo(() => (dados ? { ...dados.entrada, travas } : null), [dados, travas]);
  const resultado = useMemo(() => (entrada && celulas ? avaliarEscala(entrada, celulas) : null), [entrada, celulas]);
  const travados = useMemo(() => new Set(resultado?.travados ?? []), [resultado]);
  const dias = useMemo(() => (mesValido ? diasDoMes(ano, mes) : []), [ano, mes, mesValido]);

  // Ajuste manual vale em qualquer estado, inclusive depois de publicada (fica registrado no histórico). Gerar de novo só antes de publicar.
  const podeEditar = !!dados?.escala;
  const publicada = !!dados?.escala && escalaPublicada(dados.escala.status);
  const podePublicar = ehRH(perfil); // RH e administradores; a gerência só consulta
  const bloqueada = publicada;

  const funcaoNome = useCallback(
    (id: string) => {
      const f = dados?.funcoes.get(id);
      return f ? rotuloFuncao(f) : id;
    },
    [dados],
  );

  const colaboradoresFiltrados = useMemo(
    () => (dados?.entrada.colaboradores ?? []).filter((c) => c.nome.toLowerCase().includes(busca.toLowerCase())),
    [dados, busca],
  );
  const transferidosFiltrados = useMemo(() => (dados?.transferidos ?? []).filter((t) => t.nome.toLowerCase().includes(busca.toLowerCase())), [dados, busca]);
  const filtroIds = useMemo(() => (busca.trim() ? new Set(colaboradoresFiltrados.map((c) => c.id)) : null), [busca, colaboradoresFiltrados]);

  const necessidades = useMemo(() => (dados ? dimensionar(dados.entrada.colaboradores, dados.entrada.cobertura) : []), [dados]);

  const diasComProblema = useMemo(
    () => (resultado ? dias.filter((d) => resultado.cobertura.some((x) => x.data === d && x.estado !== "completa")) : []),
    [resultado, dias],
  );

  async function gerar() {
    if (!dados) return;
    setGerando(true);
    setErro(null);
    setAviso(null);
    try {
      const db = supabase();
      const r = gerarEscala(dados.entrada);
      const { data: u } = await db.auth.getUser();
      let escalaId = dados.escala?.id;
      if (escalaId) {
        const { error } = await db.from("escalas_mensais").update({ gerada_em: new Date().toISOString(), gerada_por: u.user?.id ?? null }).eq("id", escalaId);
        if (error) throw error;
      } else {
        const { data, error } = await db.from("escalas_mensais").insert({ unidade_id: unidadeId, ano, mes, gerada_em: new Date().toISOString(), gerada_por: u.user?.id ?? null }).select("id").single();
        if (error) throw error;
        escalaId = data.id as string;
      }
      const tr = new Set(r.travados);
      const linhas = dados.entrada.colaboradores.flatMap((c) =>
        r.dias.map((d) => ({ escala_id: escalaId, colaborador_id: c.id, data: d, situacao: r.celulas[c.id][d], travado: tr.has(`${c.id}|${d}`) })),
      );
      for (let i = 0; i < linhas.length; i += 400) {
        const { error } = await db.from("escala_dias").upsert(linhas.slice(i, i + 400), { onConflict: "escala_id,colaborador_id,data" });
        if (error) throw error;
      }
      setAviso("Escala gerada como rascunho. Ela só vale como fixa depois de publicada: use “Publicar escala”.");
      await carregar();
    } catch (ex) {
      setErro(`Não foi possível gerar: ${(ex as { message?: string }).message ?? String(ex)}`);
    }
    setGerando(false);
  }

  /** Publica (rascunho/em revisão → publicada) ou reabre (publicada → rascunho). Só muda o status; a escala em si não é tocada. */
  async function mudarEstado(publicar: boolean) {
    if (!dados?.escala || !resultado) return;
    const resumo = { mesPorExtenso, unidade: nomeUnidade };
    const diasComDeficit = new Set(resultado.cobertura.filter((x) => x.estado === "deficit").map((x) => x.data)).size;
    const texto = publicar ? textoConfirmarPublicacao({ ...resumo, conflitos: resultado.conflitos.length, diasComDeficit }) : textoConfirmarReabertura(resumo);
    if (!window.confirm(texto)) return;
    setMudandoEstado(true);
    setErro(null);
    setAviso(null);
    const { data, error } = await supabase()
      .from("escalas_mensais")
      .update({ status: publicar ? "publicada" : "rascunho" })
      .eq("id", dados.escala.id)
      .in("status", publicar ? ["rascunho", "em_revisao"] : ["publicada", "publicada_com_alteracoes"])
      .select("id");
    setMudandoEstado(false);
    if (error) return setErro(`Não foi possível ${publicar ? "publicar" : "reabrir"}: ${error.message}`);
    if (!data || data.length === 0) {
      setErro("O estado da escala já tinha mudado. Atualizei a tela.");
    } else {
      setAviso(publicar ? "Escala publicada. Ela agora vale como a escala fixa do mês." : "Escala reaberta como rascunho. Você pode gerá-la de novo.");
    }
    await carregar();
  }

  async function salvarEdicao(nova: Situacao, motivo: string, travar: boolean) {
    if (!edicao || !dados?.escala || !celulas || !resultado) return;
    const { colaboradorId, data } = edicao;
    const anterior = resultado.celulas[colaboradorId]?.[data] ?? "trabalha";
    const travadaAntes = travados.has(`${colaboradorId}|${data}`);
    const db = supabase();
    const escalaId = dados.escala.id;

    const { error: e1 } = await db.from("escala_dias").upsert(
      { escala_id: escalaId, colaborador_id: colaboradorId, data, situacao: nova, travado: travar, motivo: motivo || null },
      { onConflict: "escala_id,colaborador_id,data" },
    );
    if (e1) throw e1;

    // Primeira alteração depois de publicada: a escala passa a "Publicada com alterações".
    if (dados.escala.status === "publicada") {
      const { error: e3 } = await db.from("escalas_mensais").update({ status: "publicada_com_alteracoes" }).eq("id", escalaId);
      if (!e3) setDados({ ...dados, escala: { ...dados.escala, status: "publicada_com_alteracoes" } });
    }

    const { error: e2 } = await db.from("escala_alteracoes").insert({
      escala_id: escalaId,
      colaborador_id: colaboradorId,
      data,
      situacao_anterior: anterior,
      situacao_nova: nova,
      travada_antes: travadaAntes,
      travada_depois: travar,
      motivo: motivo || null,
      usuario_id: (await db.auth.getUser()).data.user?.id ?? null,
      usuario_nome: perfil.nome,
    });

    setCelulas({ ...celulas, [colaboradorId]: { ...celulas[colaboradorId], [data]: nova } });
    setTravas([
      ...travas.filter((t) => !(t.colaboradorId === colaboradorId && t.data === data)),
      ...(travar ? [{ colaboradorId, data, situacao: nova as Trava["situacao"] }] : []),
    ]);
    setEdicao(null);
    if (e2) {
      setErro(`A alteração foi salva, mas o histórico falhou: ${e2.message}. Se a tabela não existe, rode o SQL 06_historico_alteracoes.sql.`);
    } else {
      setErro(null);
      setAviso(`Alteração salva: ${dados.nomes.get(colaboradorId)}, ${dataBR(data).slice(0, 5)}.`);
    }
  }

  const nomeUnidade = unidades.find((u) => u.id === unidadeId)?.nome ?? "";
  const mesPorExtenso = mesValido ? new Date(ano, mes - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : mesAno;
  const rotuloVisao = visao === "grade" ? "Grade" : visao === "calendario" ? "Calendário" : "Escalados";

  /** Abre a impressão do navegador. O título da página vira o nome sugerido do PDF. */
  function imprimir(comoPdf: boolean) {
    if (comoPdf) window.alert("Na janela que vai abrir, escolha “Salvar como PDF” em Destino (ou Impressora).");
    const antes = document.title;
    document.title = `Escala ${nomeUnidade} ${mesAno} ${rotuloVisao}`;
    const restaurar = () => {
      document.title = antes;
      window.removeEventListener("afterprint", restaurar);
    };
    window.addEventListener("afterprint", restaurar);
    window.print();
  }

  const mudarUnidadeOuMes = () => {
    setAviso(null);
    setDiaAberto(null);
    setEdicao(null);
  };

  return (
    <div className="space-y-4">
      <style>{CSS_IMPRESSAO}</style>
      <CabecalhoPagina titulo="Escala do mês">
        <SeletorUnidade filtro unidades={unidades} valor={unidadeId} aoMudar={(id) => { mudarUnidadeOuMes(); setUnidadeId(id); }} />
        <input aria-label="Mês" className="filtro" type="month" value={mesAno} onChange={(e) => { mudarUnidadeOuMes(); setMesAno(e.target.value); }} />
      </CabecalhoPagina>

      {(erro || erroUnidades) && <p className="rounded-xl bg-red-50 p-3 text-red-700">{erro ?? erroUnidades}</p>}
      {aviso && <p className="rounded-xl bg-green-50 p-3 text-green-800">{aviso}</p>}
      {carregando && <p className="text-neutral-600">Carregando…</p>}

      {dados && (
        <>
          <div className="cartao flex flex-wrap items-center justify-between gap-3">
            <p>
              <strong>{dados.entrada.colaboradores.length}</strong> colaboradores ativos.{" "}
              {dados.escala ? <>Estado: <strong>{ROTULO_STATUS[dados.escala.status]}</strong>.</> : "Ainda não há escala para este mês."}
              {publicacao && <span className="text-neutral-700"> Publicada em {new Date(publicacao.quando).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}{publicacao.quem ? ` por ${publicacao.quem}` : ""}.</span>}
              {bloqueada && <span className="text-amber-800"> Já publicada: não pode ser gerada de novo, mas você pode ajustar dias na grade ou no calendário; cada alteração fica no histórico.</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              {!bloqueada && (
                <button className="botao" onClick={gerar} disabled={gerando || dados.entrada.colaboradores.length === 0}>
                  {gerando ? "Gerando…" : dados.escala ? "Gerar novamente (mantém as folgas travadas)" : "Gerar escala do mês"}
                </button>
              )}
              {dados.escala && !bloqueada && podePublicar && (
                <button className="botao" onClick={() => mudarEstado(true)} disabled={mudandoEstado || gerando}>
                  {mudandoEstado ? "Publicando…" : "Publicar escala"}
                </button>
              )}
              {bloqueada && podePublicar && (
                <button className="botao-secundario" onClick={() => mudarEstado(false)} disabled={mudandoEstado}>
                  {mudandoEstado ? "Reabrindo…" : "Reabrir como rascunho"}
                </button>
              )}
            </div>
          </div>

          {necessidades.length > 0 && (
            <details className="cartao">
              <summary className="cursor-pointer font-semibold">Quantas pessoas cada posto pede (5x2)</summary>
              <div className="mt-3 space-y-2">
                <p className="text-sm text-neutral-700">
                  Estimativa pela cobertura ideal: cada pessoa trabalha 5 dias por semana. Conta só a função principal e não desconta férias nem dias de unidade fechada.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-sm">
                    <thead className="text-left text-xs text-neutral-500">
                      <tr>
                        <th className="py-1 pr-3 font-medium">Turno · função</th>
                        <th className="py-1 pr-3 font-medium">Tem</th>
                        <th className="py-1 pr-3 font-medium">Pede</th>
                        <th className="py-1 font-medium">Faltam</th>
                      </tr>
                    </thead>
                    <tbody>
                      {necessidades.map((n) => (
                        <tr key={`${n.turno}|${n.funcaoId}`} className="border-t border-neutral-100">
                          <td className="py-1.5 pr-3">{n.turno === "dia" ? "Dia" : "Noite"} · {funcaoNome(n.funcaoId)}</td>
                          <td className="py-1.5 pr-3 tabular-nums">{n.tem}</td>
                          <td className="py-1.5 pr-3 tabular-nums">{n.pede}</td>
                          <td className={`py-1.5 tabular-nums ${n.falta > 0 ? "font-semibold text-red-700" : "text-green-800"}`}>{n.falta > 0 ? n.falta : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}

          {resultado && entrada && celulas && (
            <>
              <section className="cartao space-y-3">
                <p className={`text-lg font-bold ${resultado.regular ? "text-green-700" : "text-red-700"}`}>
                  {resultado.regular ? "Sem conflitos com as regras verificadas" : `${resultado.conflitos.length} conflito(s) trabalhista(s)`}
                </p>
                {resultado.resumo.legaisNaoVerificados > 0 && (
                  <p className="text-amber-800">
                    {resultado.resumo.legaisNaoVerificados} exigência(s) trabalhista(s) ainda não validada(s): a escala não pôde ser conferida contra elas (aba Regras e feriados).
                  </p>
                )}
                <ul className="grid grid-cols-2 gap-2 lg:grid-cols-6">
                  {[
                    ["Folgas programadas", resultado.resumo.folgasProgramadas],
                    ["Domingos de descanso", resultado.resumo.domingosDistribuidos],
                    ["Dias com cobertura completa", resultado.resumo.diasCompletos],
                    ["Dias com cobertura reduzida autorizada", resultado.resumo.diasReduzidos],
                    ["Dias com déficit", resultado.resumo.diasComDeficit],
                    ["Conflitos trabalhistas", resultado.resumo.conflitos],
                  ].map(([rotulo, valor]) => (
                    <li key={rotulo} className="rounded-xl border border-neutral-200 p-3">
                      <p className="text-2xl font-semibold tabular-nums">{valor}</p>
                      <p className="text-sm text-neutral-700">{rotulo}</p>
                    </li>
                  ))}
                </ul>
                {resultado.resumo.dobras > 0 && (
                  <p className="text-sm text-pink-900">
                    <strong>{resultado.resumo.dobras} dobra(s) no mês</strong> (regras da unidade):{" "}
                    {Object.entries(resultado.dobrasPorColaborador).map(([id, n]) => `${dados.nomes.get(id) ?? "?"} ${n}`).join(" · ")}
                  </p>
                )}
                {resultado.fechados.length > 0 && (
                  <p className="text-sm text-neutral-700">Sem funcionamento: {resultado.fechados.map((d) => dataBR(d).slice(0, 5)).join(", ")}.</p>
                )}
                {resultado.conflitos.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-red-700">
                    {resultado.conflitos.map((c, i) => <li key={i}>{c.mensagem}</li>)}
                  </ul>
                )}
                {resultado.avisos.length > 0 && (
                  <details>
                    <summary className="cursor-pointer font-semibold">Avisos ({resultado.avisos.length})</summary>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {resultado.avisos.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </details>
                )}
              </section>

              {diasComProblema.length > 0 && (
                <section aria-label="Dias com cobertura abaixo do ideal" className="flex flex-wrap items-center gap-2">
                  <h2 className="mr-1 text-sm font-semibold">Dias com cobertura abaixo do ideal:</h2>
                  {diasComProblema.map((d) => {
                    const deficit = resultado.cobertura.some((x) => x.data === d && x.estado === "deficit");
                    return (
                      <button
                        key={d}
                        onClick={() => setDiaAberto(d)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-50"
                      >
                        <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: deficit ? "var(--viz-deficit)" : "var(--viz-reduzida)" }} />
                        {DIAS_SEMANA_CURTO[paraData(d).getDay()]} {dataBR(d).slice(0, 5)}
                        <span className="sr-only">{deficit ? " com déficit" : " com cobertura reduzida"}</span>
                      </button>
                    );
                  })}
                </section>
              )}

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div role="group" aria-label="Visualização" className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5">
                    {([["grade", "Grade"], ["calendario", "Calendário"], ["escalados", "Escalados"]] as const).map(([v, rotulo]) => (
                      <button
                        key={v}
                        aria-pressed={visao === v}
                        onClick={() => mudarVisao(v)}
                        className={`rounded-md px-4 py-1.5 text-sm font-medium ${visao === v ? "bg-neutral-900 text-white" : "text-neutral-700 hover:bg-neutral-100"}`}
                      >
                        {rotulo}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="filtro w-56" placeholder="Filtrar colaborador" aria-label="Filtrar colaborador" value={busca} onChange={(e) => setBusca(e.target.value)} />
                    <button className="botao-secundario !py-2" onClick={() => imprimir(false)}>Imprimir</button>
                    <button className="botao-secundario !py-2" onClick={() => imprimir(true)}>Exportar PDF</button>
                    {dados.escala && (
                      <button className="botao-secundario !py-2" onClick={() => setHistorico(true)}>
                        <Icone nome="historico" tamanho={16} className="mr-1.5" />
                        Histórico
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {(Object.keys(CELULA) as Situacao[]).filter((s) => s !== "trabalha").map((s) => (
                    <span key={s} className={`rounded px-2 py-1 ${CELULA[s].classe}`}>{CELULA[s].letra} {CELULA[s].nome}</span>
                  ))}
                  <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-1"><Icone nome="cadeado" tamanho={12} /> Travada</span>
                  {podeEditar && <span className="text-neutral-600">{visao === "grade" ? "Clique numa célula para alterar." : "Clique num dia para ver e alterar."}</span>}
                </div>

                <div className="area-impressao space-y-3">
                <div className="so-impressao hidden">
                  <p className="text-lg font-bold capitalize">Escala {mesPorExtenso} · {nomeUnidade}</p>
                  <p className="text-xs text-neutral-600">Visão: {rotuloVisao} · impresso em {new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>
                  {visao !== "escalados" && (
                    <p className="mt-1 flex flex-wrap gap-1 text-[10px]">
                      {(Object.keys(CELULA) as Situacao[]).filter((x) => x !== "trabalha").map((x) => (
                        <span key={x} className={`rounded px-1.5 py-0.5 ${CELULA[x].classe}`}>{CELULA[x].letra} {CELULA[x].nome}</span>
                      ))}
                    </p>
                  )}
                </div>
                {visao === "grade" ? (
                  <GradeEscala
                    dias={dias}
                    colaboradores={colaboradoresFiltrados}
                    resultado={resultado}
                    travados={travados}
                    funcaoRotulo={funcaoNome}
                    diaSelecionado={diaAberto}
                    aoClicarCelula={(colaboradorId, data) => setEdicao({ colaboradorId, data })}
                    aoClicarDia={setDiaAberto}
                    transferidos={transferidosFiltrados}
                  />
                ) : visao === "escalados" ? (
                  <CalendarioEscalados dias={dias} resultado={resultado} colaboradores={dados.entrada.colaboradores} filtro={filtroIds} diaSelecionado={diaAberto} aoClicarDia={setDiaAberto} />
                ) : (
                  <CalendarioEscala dias={dias} resultado={resultado} nomes={dados.nomes} filtro={filtroIds} diaSelecionado={diaAberto} aoClicarDia={setDiaAberto} />
                )}
                </div>
              </section>

              {diaAberto && (
                <PainelDia
                  data={diaAberto}
                  entrada={entrada}
                  resultado={resultado}
                  travados={travados}
                  funcaoNome={funcaoNome}
                  nomes={dados.nomes}
                  podeEditar={podeEditar}
                  aoEditar={(colaboradorId) => setEdicao({ colaboradorId, data: diaAberto })}
                  aoFechar={() => setDiaAberto(null)}
                  transferidos={dados.transferidos}
                />
              )}
              {edicao && (
                <DialogoEdicao
                  pedido={edicao}
                  entrada={entrada}
                  celulas={celulas}
                  resultado={resultado}
                  travados={travados}
                  nomes={dados.nomes}
                  funcaoNome={funcaoNome}
                  podeEditar={podeEditar}
                  aoSalvar={salvarEdicao}
                  aoFechar={() => setEdicao(null)}
                />
              )}
              {historico && dados.escala && <HistoricoEscala escalaId={dados.escala.id} nomes={dados.nomes} aoFechar={() => setHistorico(false)} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
