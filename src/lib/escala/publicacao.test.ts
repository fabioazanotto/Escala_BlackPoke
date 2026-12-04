import { describe, expect, it } from "vitest";
import { escalaPublicada, textoConfirmarPublicacao, textoConfirmarReabertura, ultimaPublicacao } from "./publicacao";

describe("publicação da escala", () => {
  it("publicada e publicada com alterações valem como publicadas", () => {
    expect(escalaPublicada("publicada")).toBe(true);
    expect(escalaPublicada("publicada_com_alteracoes")).toBe(true);
    expect(escalaPublicada("rascunho")).toBe(false);
    expect(escalaPublicada("em_revisao")).toBe(false);
    expect(escalaPublicada(null)).toBe(false);
  });
  it("a confirmação mostra conflitos e dias abaixo do mínimo", () => {
    const t = textoConfirmarPublicacao({ mesPorExtenso: "janeiro de 2027", unidade: "Santos", conflitos: 2, diasComDeficit: 5 });
    expect(t).toContain("janeiro de 2027 · Santos");
    expect(t).toContain("2 conflito(s)");
    expect(t).toContain("5 dia(s)");
    expect(textoConfirmarPublicacao({ mesPorExtenso: "x", unidade: "y", conflitos: 0, diasComDeficit: 0 })).toContain("Sem conflitos.");
    expect(textoConfirmarReabertura({ mesPorExtenso: "janeiro de 2027", unidade: "Santos" })).toContain("rascunho");
  });
  it("acha quem publicou: a última mudança de rascunho para publicada", () => {
    const linhas = [
      { usuario_id: "u2", criado_em: "2027-01-10", antes: { status: "publicada" }, depois: { status: "publicada_com_alteracoes" } },
      { usuario_id: "u1", criado_em: "2027-01-05", antes: { status: "rascunho" }, depois: { status: "publicada" } },
      { usuario_id: "u0", criado_em: "2027-01-01", antes: null, depois: { status: "rascunho" } },
    ];
    expect(ultimaPublicacao(linhas)).toEqual({ usuarioId: "u1", quando: "2027-01-05" });
    expect(ultimaPublicacao([linhas[2]])).toBeNull();
  });
});
