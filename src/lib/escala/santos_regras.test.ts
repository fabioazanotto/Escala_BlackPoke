// Caso real de Santos (janeiro/2027): 15 pessoas, 9 regras de "nunca folgam no mesmo dia" (Elder, Vitória B., Allan...). Antes, Elder e Vitória B. ficavam com 1 folga só na semana.
import { describe, expect, it } from "vitest";
import { gerarEscala } from "./motor";
import type { EntradaMotor, ColaboradorMotor } from "./tipos";

const SUSHI = "f3308e5e-1d8f-459d-b687-285f9eb9b38a", AJC = "264941a4-36a5-4c1c-a2f8-63d5e5e69134", EXP = "4af48e0d-0b14-4b22-ad49-d7d77656ba2c", COZ = "9449e81e-a616-4844-b819-788796bd6b6e", COZ2 = "abe7f4fc-5cff-4eea-98bb-ee7687a6b57c", ASUS = "e242dfba-e915-406f-bea3-74182cd6e982", CX = "b54d8d6a-f3d4-4671-bde3-4602cf0f4694";
const col = (id: string, nome: string, turno: "dia" | "noite", f: string, adm: string | null = null): ColaboradorMotor => ({ id, nome, turno, funcaoPrincipalId: f, funcoesAdicionais: [], admissao: adm, desligamento: null });
const colaboradores = [
  col("9a00e351-56aa-4f27-a554-1318d0be54ef", "Elder", "noite", SUSHI), col("32ab1720-8b78-42a3-b5da-c9de82b1de83", "Kallany", "dia", COZ), col("e67720a0-1b93-44eb-83a9-04aa2518058f", "Lenilton", "noite", COZ),
  col("4c873c79-2984-464d-8cb7-9ed08ad4ecd0", "Maria Xavier", "dia", COZ2), col("d12e68e3-2343-4065-8198-ca9b2c38f639", "Matheus P.", "dia", CX), col("3789d8fa-c6b4-49be-8942-085010b4bb16", "Sergio", "noite", AJC),
  col("d4daba07-96d6-48ad-b897-86ab4b19e314", "Vitória B.", "noite", CX), col("76d0596d-b74d-4ad7-b06b-5b4a1485d15c", "Alberto", "noite", COZ), col("56e30818-4689-40e3-9e9a-02a5f77ec607", "Myrian Braga", "noite", AJC, "2026-12-04"),
  col("1734f697-d414-48c0-b1f1-850f54c2c2ea", "Alexsandra", "noite", AJC, "2026-12-04"), col("ea012aaa-8b87-42a2-b4b0-ba716c2d1123", "Allan Cleber", "noite", EXP, "2026-12-21"), col("532f433e-7f36-4d86-9767-a633b063f3bf", "Celso Patrick", "dia", SUSHI, "2026-12-01"),
  col("e136f412-1aa7-4fa6-9b79-b5d475389205", "Aux de Cozinha (manhã)", "dia", AJC), col("8ecd2b40-c702-450f-aa83-4038de41112f", "Aux de sushi (à contratar)", "noite", ASUS), col("6ee95275-80a2-4bd5-a3dd-22d6ee5b2c17", "Aux Expedição (à contratar)", "dia", EXP),
];
const par = (a: string, b: string) => ({ tipo: "folgas_separadas" as const, colaboradorA: a, colaboradorB: b });
const cob = (turno: "dia" | "noite", funcaoId: string, ideal: number) => ({ turno, funcaoId, diaSemana: null, ideal, minimoReduzido: null });
const entrada = (mes = 1): EntradaMotor => ({
  ano: 2027, mes, colaboradores, ausencias: [], feriados: [], travas: [],
  cobertura: [cob("dia", CX, 1), cob("dia", EXP, 1), cob("dia", SUSHI, 1), cob("dia", COZ2, 1), cob("dia", AJC, 2), cob("noite", CX, 1), cob("noite", EXP, 1), cob("noite", SUSHI, 1), cob("noite", COZ2, 1), cob("noite", AJC, 2), cob("noite", COZ, 1)],
  jornadas: [{ turno: "dia", horaInicio: "09:00", horaFim: "18:24", intervaloMinutos: 60 }, { turno: "noite", horaInicio: "15:00", horaFim: "00:24", intervaloMinutos: 60 }],
  parametros: { diasFolgaSemanal: [1, 2, 3, 4], domingosPorMes: 1, legais: [] },
  regras: [
    { tipo: "folgas_separadas", funcaoId: SUSHI }, par("e67720a0-1b93-44eb-83a9-04aa2518058f", "4c873c79-2984-464d-8cb7-9ed08ad4ecd0"), par("d12e68e3-2343-4065-8198-ca9b2c38f639", "d4daba07-96d6-48ad-b897-86ab4b19e314"),
    par("32ab1720-8b78-42a3-b5da-c9de82b1de83", "76d0596d-b74d-4ad7-b06b-5b4a1485d15c"), par("56e30818-4689-40e3-9e9a-02a5f77ec607", "1734f697-d414-48c0-b1f1-850f54c2c2ea"),
    par("8ecd2b40-c702-450f-aa83-4038de41112f", "9a00e351-56aa-4f27-a554-1318d0be54ef"), par("e136f412-1aa7-4fa6-9b79-b5d475389205", "32ab1720-8b78-42a3-b5da-c9de82b1de83"),
    par("ea012aaa-8b87-42a2-b4b0-ba716c2d1123", "d4daba07-96d6-48ad-b897-86ab4b19e314"), par("6ee95275-80a2-4bd5-a3dd-22d6ee5b2c17", "ea012aaa-8b87-42a2-b4b0-ba716c2d1123"),
  ],
});

describe("Santos, janeiro/2027 (caso real com as regras de folgas separadas)", () => {
  it("todo mundo fecha 2 repousos por semana, sem folgas seguidas e sem pares folgando juntos", () => {
    const r = gerarEscala(entrada(1));
    expect(r.conflitos.map((c) => c.mensagem)).toEqual([]);
  }, 60000);
  it("continua determinística", () => {
    expect(gerarEscala(entrada(1)).celulas).toEqual(gerarEscala(entrada(1)).celulas);
  }, 60000);
});
