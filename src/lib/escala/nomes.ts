// Nome que aparece na escala. Quem tem o mesmo primeiro nome de outra pessoa da unidade passa a mostrar o sobrenome. Funções puras (testadas).

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palavras = (t: string) => t.trim().split(/\s+/).filter(Boolean);

export function primeiroNomeSemAcento(nome: string): string {
  return semAcento(palavras(nome)[0] ?? "");
}

/**
 * Rótulo de cada colaborador. Sem outra pessoa com o mesmo primeiro nome, vale o nome cadastrado.
 * Com repetição: quem já tem sobrenome no nome cadastrado (ex.: "Matheus P.") fica como está; quem tem só o primeiro nome ganha
 * "primeiro último" do nome completo (ex.: "Vitória Santos"), se o nome completo estiver cadastrado. Se ainda sobrar igual, usa o nome completo inteiro.
 */
export function rotulosDeExibicao(colaboradores: { id: string; nome: string; nomeCompleto?: string | null }[]): Map<string, string> {
  const grupos = new Map<string, typeof colaboradores>();
  for (const c of colaboradores) {
    const k = primeiroNomeSemAcento(c.nome);
    grupos.set(k, [...(grupos.get(k) ?? []), c]);
  }
  const rotulos = new Map<string, string>();
  for (const membros of grupos.values()) {
    if (membros.length === 1) {
      rotulos.set(membros[0].id, membros[0].nome);
      continue;
    }
    for (const c of membros) {
      const completo = palavras(c.nomeCompleto ?? "");
      rotulos.set(c.id, palavras(c.nome).length >= 2 || completo.length < 2 ? c.nome : `${completo[0]} ${completo[completo.length - 1]}`);
    }
    // Ainda igual a outro do grupo: usa o nome completo inteiro, quando houver.
    const repetidos = membros.filter((c) => membros.some((o) => o.id !== c.id && semAcento(rotulos.get(o.id) ?? "") === semAcento(rotulos.get(c.id) ?? "")));
    for (const c of repetidos) if (c.nomeCompleto?.trim()) rotulos.set(c.id, palavras(c.nomeCompleto).join(" "));
  }
  return rotulos;
}

/** Para as visões que mostram só o primeiro nome: mantém o rótulo inteiro quando outro colaborador tem o mesmo primeiro nome. */
export function nomeCurto(rotulo: string, todosRotulos: Iterable<string>): string {
  const primeiro = primeiroNomeSemAcento(rotulo);
  let repetidos = 0;
  for (const r of todosRotulos) if (primeiroNomeSemAcento(r) === primeiro) repetidos++;
  return repetidos > 1 ? rotulo : (palavras(rotulo)[0] ?? rotulo);
}
