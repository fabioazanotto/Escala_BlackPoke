import { describe, expect, it } from "vitest";
import { dimensionar } from "./dimensionamento";
import type { CoberturaMotor } from "./tipos";

const cob = (turno: "dia" | "noite", funcaoId: string, ideal: number, diaSemana: number | null = null): CoberturaMotor => ({ turno, funcaoId, ideal, diaSemana, minimoReduzido: null });
const pessoas = (n: number, turno: "dia" | "noite", funcaoPrincipalId: string) => Array.from({ length: n }, () => ({ turno, funcaoPrincipalId }));

describe("dimensionar", () => {
  it("2 pessoas por dia, 7 dias: 14 pessoas-dia por semana; 6x1 pede 3 e 5x2 pede 3", () => {
    const [r] = dimensionar(pessoas(3, "dia", "caixa"), [cob("dia", "caixa", 2)]);
    expect(r).toMatchObject({ pessoasPorSemana: 14, precisa6x1: 3, precisa5x2: 3, tem: 3, falta5x2: 0 });
  });
  it("3 por dia: 21 pessoas-dia; 6x1 pede 4 e 5x2 pede 5", () => {
    const [r] = dimensionar(pessoas(4, "noite", "coz"), [cob("noite", "coz", 3)]);
    expect(r).toMatchObject({ pessoasPorSemana: 21, precisa6x1: 4, precisa5x2: 5, tem: 4, falta5x2: 1 });
  });
  it("a linha do dia específico vale mais que a de todos os dias", () => {
    const [r] = dimensionar([], [cob("dia", "caixa", 1), cob("dia", "caixa", 3, 0), cob("dia", "caixa", 3, 6)]);
    expect(r.pessoasPorSemana).toBe(5 * 1 + 3 + 3);
  });
  it("separa por turno e função, em ordem estável", () => {
    const r = dimensionar([], [cob("noite", "b", 1), cob("dia", "a", 1)]);
    expect(r.map((x) => `${x.turno}|${x.funcaoId}`)).toEqual(["dia|a", "noite|b"]);
  });
});
