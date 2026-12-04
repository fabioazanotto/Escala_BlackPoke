import { describe, expect, it } from "vitest";
import { escaladosDoDia } from "./escalados";
import type { Celulas } from "./tipos";

const colaboradores = [
  { id: "1", nome: "Maria", turno: "dia" as const },
  { id: "2", nome: "Alex", turno: "dia" as const },
  { id: "3", nome: "Elder", turno: "noite" as const },
  { id: "4", nome: "Bia", turno: "noite" as const },
  { id: "5", nome: "Caio", turno: "dia" as const },
  { id: "6", nome: "Ana", turno: "dia" as const },
];
const D = "2027-01-04";
const celulas: Celulas = {
  "1": { [D]: "trabalha" }, "2": { [D]: "folga" }, "3": { [D]: "trabalha" }, "4": { [D]: "dobra" }, "5": { [D]: "ferias" }, "6": { [D]: "domingo" },
};

describe("escaladosDoDia", () => {
  it("lista só quem trabalha, por turno, em ordem alfabética; dobra aparece nos dois turnos", () => {
    const r = escaladosDoDia(colaboradores, celulas, D);
    expect(r.dia.map((x) => x.nome)).toEqual(["Bia", "Maria"]);
    expect(r.noite.map((x) => x.nome)).toEqual(["Bia", "Elder"]);
    expect(r.dia.find((x) => x.nome === "Bia")?.dobra).toBe(true);
    expect(r.noite.find((x) => x.nome === "Elder")?.dobra).toBe(false);
  });
  it("folga, domingo de descanso, férias e dia sem situação ficam de fora", () => {
    const r = escaladosDoDia(colaboradores, celulas, "2027-01-05");
    expect(r).toEqual({ dia: [], noite: [] });
  });
  it("respeita o filtro de colaboradores", () => {
    const r = escaladosDoDia(colaboradores, celulas, D, new Set(["1"]));
    expect(r.dia.map((x) => x.nome)).toEqual(["Maria"]);
    expect(r.noite).toEqual([]);
  });
});
