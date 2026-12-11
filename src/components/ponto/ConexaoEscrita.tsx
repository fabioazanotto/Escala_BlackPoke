"use client";

import { useState } from "react";
import { enviar } from "@/components/ponto/chamar";
import type { DiagnosticoEscrita, DiagnosticoFuncionario } from "@/lib/servidor/pontoEscrita";

/** Testa a conta de ESCRITA do Secullum só com leitura: quem ela é para o Secullum e o que enxerga. Não grava nada. */
export function ConexaoEscrita() {
  const [d, setD] = useState<DiagnosticoEscrita | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [df, setDf] = useState<DiagnosticoFuncionario | null>(null);
  const [erroF, setErroF] = useState<string | null>(null);

  async function compararFuncionario() {
    setOcupado(true);
    setErroF(null);
    try {
      const r = await enviar<{ diagnosticoFuncionario?: DiagnosticoFuncionario }>("/api/ponto/escrita", { acao: "diagnostico_funcionario", funcionario: Number(codigo) });
      setDf(r.diagnosticoFuncionario ?? null);
    } catch (e) {
      setDf(null);
      setErroF((e as Error).message);
    }
    setOcupado(false);
  }

  async function testar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await enviar<{ diagnostico?: DiagnosticoEscrita }>("/api/ponto/escrita", { acao: "diagnostico_escrita" });
      setD(r.diagnostico ?? null);
    } catch (e) {
      setD(null);
      setErro((e as Error).message);
    }
    setOcupado(false);
  }

  return (
    <section className="cartao space-y-3">
      <h2 className="text-lg font-semibold">Conexão de escrita (só você)</h2>
      <p className="text-sm text-neutral-700">
        Testa a conta usada para escrever no Secullum, <strong>só lendo</strong>: mostra quem ela é para o Secullum e o que ela enxerga. Não grava nada.
      </p>
      <button type="button" className="botao" disabled={ocupado} onClick={() => void testar()}>
        {ocupado ? "Testando…" : "Testar conexão de escrita"}
      </button>
      {erro && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {d && (
        <ul className="space-y-1 text-sm">
          <li>
            Conta autenticada: <strong>{d.conta ? `${d.conta.nome || "(sem nome)"} · ${d.conta.email}` : "não consegui identificar"}</strong>
          </li>
          <li>
            Empresas que ela enxerga ({d.empresasVisiveis.length}): {d.empresasVisiveis.join(", ") || "nenhuma"}
          </li>
          <li className={d.empresasDoProjetoQueNaoEnxerga.length ? "font-medium text-red-700" : ""}>
            Empresas do projeto que ela NÃO enxerga: {d.empresasDoProjetoQueNaoEnxerga.join(", ") || "nenhuma"}
          </li>
          <li>Funcionários que ela enxerga: {d.funcionarios}</li>
          <li className={d.testeVisivel ? "" : "font-medium text-red-700"}>Funcionário “Teste” visível para ela: {d.testeVisivel ? "sim" : "não"}</li>
          <li>Justificativas que ela enxerga: {d.justificativas}</li>
        </ul>
      )}
      <div className="space-y-2 border-t border-neutral-200 pt-3">
        <h3 className="font-semibold">Comparar um funcionário com o “Teste”</h3>
        <p className="text-sm text-neutral-700">Só lê. Mostra como a conta de escrita enxerga o cadastro (sem CPF nem PIS), para achar por que um afastamento não grava.</p>
        <input className="campo" inputMode="numeric" placeholder="Código do funcionário no Secullum (ex.: 88)" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
        <button type="button" className="botao-secundario" disabled={ocupado || !codigo} onClick={() => void compararFuncionario()}>
          {ocupado ? "Comparando…" : "Comparar"}
        </button>
        {erroF && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erroF}</p>}
        {df && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="py-1 pr-2">Item</th>
                  <th className="py-1 pr-2">Funcionário</th>
                  <th className="py-1">“Teste”</th>
                </tr>
              </thead>
              <tbody>
                {LINHAS_FUNCIONARIO.map(([rotulo, valor]) => (
                  <tr key={rotulo} className="border-t border-neutral-100">
                    <td className="py-1 pr-2">{rotulo}</td>
                    <td className="py-1 pr-2 font-medium">{valor(df.funcionario)}</td>
                    <td className="py-1 font-medium">{df.teste ? valor(df.teste) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

const simNao = (b: boolean) => (b ? "sim" : "não");
const FORMATO_CPF = { so_digitos: "só dígitos", com_pontuacao: "com pontuação", ausente: "ausente", outro: "outro formato" } as const;
const LINHAS_FUNCIONARIO: [string, (s: DiagnosticoFuncionario["funcionario"]) => string][] = [
  ["Aparece na lista da conta de escrita", (s) => simNao(s.achadoPeloId)],
  ["Empresa visível para ela", (s) => simNao(s.empresaVisivel)],
  ["Tem PIS", (s) => simNao(s.temPis)],
  ["Tem nº da folha", (s) => simNao(s.temNumeroFolha)],
  ["Formato do CPF no Secullum", (s) => FORMATO_CPF[s.formatoDoCpf]],
  ["Registros achados buscando pelo CPF", (s) => (s.achadosPorCpf === null ? "—" : s.achadosPorCpf < 0 ? "erro na busca" : String(s.achadosPorCpf))],
  ["Busca por CPF só com dígitos", (s) => (s.achadosPorCpfSoDigitos === null ? "—" : s.achadosPorCpfSoDigitos < 0 ? "erro na busca" : String(s.achadosPorCpfSoDigitos))],
  ["Cadastros com o mesmo CPF na lista", (s) => String(s.cpfRepetidoNaLista)],
  ["Vínculo hoje", (s) => ({ ativo: "ativo", desligado: "desligado", admissao_futura: "admissão no futuro", sem_data: "sem data de admissão" })[s.vinculo]],
  ["Funcionários da empresa sem PIS", (s) => String(s.semPisNaEmpresa)],
];
