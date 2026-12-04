import { describe, expect, it } from "vitest";
import { nomeCurto, rotulosDeExibicao } from "./nomes";

const p = (id: string, nome: string, nomeCompleto: string | null = null) => ({ id, nome, nomeCompleto });

describe("rotulosDeExibicao", () => {
  it("sem repetição, mantém o nome cadastrado", () => {
    const r = rotulosDeExibicao([p("1", "Maria Xavier"), p("2", "Alex")]);
    expect(r.get("1")).toBe("Maria Xavier");
    expect(r.get("2")).toBe("Alex");
  });
  it("com o mesmo primeiro nome, quem só tem o primeiro nome ganha o sobrenome do nome completo", () => {
    const r = rotulosDeExibicao([p("1", "Vitória", "Vitória Aparecida dos Santos"), p("2", "Vitória B.", "Vitória Barbosa Lima")]);
    expect(r.get("1")).toBe("Vitória Santos");
    expect(r.get("2")).toBe("Vitória B.");
  });
  it("sem nome completo cadastrado, mantém o nome cadastrado", () => {
    const r = rotulosDeExibicao([p("1", "Vitória"), p("2", "Vitória B.")]);
    expect(r.get("1")).toBe("Vitória");
  });
  it("ignora acento e maiúsculas ao comparar o primeiro nome", () => {
    const r = rotulosDeExibicao([p("1", "Vitoria", "Vitória Souza"), p("2", "VITÓRIA", "Vitória Lima")]);
    expect(r.get("1")).toBe("Vitória Souza");
    expect(r.get("2")).toBe("Vitória Lima");
  });
  it("se o primeiro e o último nome ainda coincidem, usa o nome completo inteiro", () => {
    const r = rotulosDeExibicao([p("1", "Ana", "Ana Paula Silva"), p("2", "Ana", "Ana Clara Silva")]);
    expect(r.get("1")).toBe("Ana Paula Silva");
    expect(r.get("2")).toBe("Ana Clara Silva");
  });
});

describe("nomeCurto", () => {
  it("só o primeiro nome quando é único; rótulo inteiro quando outro colaborador tem o mesmo primeiro nome", () => {
    const todos = ["Maria Xavier", "Matheus P.", "Matheus C.", "Alex"];
    expect(nomeCurto("Maria Xavier", todos)).toBe("Maria");
    expect(nomeCurto("Matheus P.", todos)).toBe("Matheus P.");
    expect(nomeCurto("Alex", todos)).toBe("Alex");
  });
});
