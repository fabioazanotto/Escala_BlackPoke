// Publicação da escala do mês: regras e textos (funções puras, testadas).

/** "Publicada" e "Publicada com alterações" valem como publicadas. */
export const escalaPublicada = (status: string | null | undefined): boolean => status === "publicada" || status === "publicada_com_alteracoes";

type Resumo = { mesPorExtenso: string; unidade: string; conflitos: number; diasComDeficit: number };

export function textoConfirmarPublicacao({ mesPorExtenso, unidade, conflitos, diasComDeficit }: Resumo): string {
  const linhas = [`Publicar a escala de ${mesPorExtenso} · ${unidade}?`, ""];
  linhas.push(conflitos > 0 ? `Atenção: ainda há ${conflitos} conflito(s).` : "Sem conflitos.");
  linhas.push(diasComDeficit > 0 ? `Atenção: ${diasComDeficit} dia(s) com cobertura abaixo do mínimo.` : "Sem dias com cobertura abaixo do mínimo.");
  linhas.push("", "Depois de publicada, não dá para gerar de novo (só reabrindo como rascunho). Você ainda poderá ajustar dias na grade ou no calendário; cada alteração fica no histórico.");
  return linhas.join("\n");
}

export function textoConfirmarReabertura({ mesPorExtenso, unidade }: Pick<Resumo, "mesPorExtenso" | "unidade">): string {
  return `Reabrir a escala de ${mesPorExtenso} · ${unidade} como rascunho?\n\nEla deixa de valer como publicada e pode ser gerada de novo (as folgas travadas à mão são mantidas).`;
}

/** Quem e quando publicou, a partir das linhas da auditoria (mais recente primeiro). Devolve null se não achar. */
export function ultimaPublicacao(
  linhas: { usuario_id: string | null; criado_em: string; antes: { status?: string } | null; depois: { status?: string } | null }[],
): { usuarioId: string | null; quando: string } | null {
  const l = linhas.find((x) => x.depois?.status === "publicada" && !escalaPublicada(x.antes?.status));
  return l ? { usuarioId: l.usuario_id, quando: l.criado_em } : null;
}
