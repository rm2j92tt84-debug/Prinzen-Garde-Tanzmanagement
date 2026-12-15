import { describe, it, expect } from "vitest";
import { allocateDay, type AllocInput, type AllocResult, type AllocDancer } from "./engine";
import { FORMATIONS, defaultRules, positionOf, type Group } from "@/lib/formations";

const DANCES = [
  { id: 1, key: "regimentstochter" },
  { id: 2, key: "korps" },
  { id: 3, key: "fusskorps" },
  { id: 4, key: "garde" },
  { id: 5, key: "exerzieren" },
];
const ALL = DANCES.map((d) => d.id);
const keyOf = (id: number) => DANCES.find((d) => d.id === id)!.key;

let counter = 0;
function people(n: number, group: Group, extra: Partial<AllocDancer> = {}): AllocDancer[] {
  return Array.from({ length: n }, () => ({ id: `${group}-${++counter}`, group, eligible: ALL, ...extra }));
}

function input(ds: AllocDancer[], extra: Partial<AllocInput> = {}): AllocInput {
  return { dances: DANCES, dancers: ds, present: ds.map((d) => d.id), rules: defaultRules(), defaultMaxPerDay: 5, seed: 7, ...extra };
}

const of = (res: AllocResult, key: string) => res.assignments.filter((a) => keyOf(a.danceId) === key);

/** Prüft alle harten Regeln gegen das Ergebnis. */
function assertHardRules(inp: AllocInput, res: AllocResult) {
  const d = new Map(inp.dancers.map((x) => [x.id, x]));
  const seenPos = new Set<string>();
  const seenDancer = new Set<string>();
  const perDay = new Map<string, number>();
  for (const a of res.assignments) {
    const p = positionOf(keyOf(a.danceId), a.position)!;
    expect(p, "Position existiert").toBeTruthy();
    const dancer = d.get(a.dancerId)!;
    if (!a.locked) {
      expect(inp.present.includes(a.dancerId), "anwesend").toBe(true);
      expect(dancer.eligible.includes(a.danceId), "berechtigt").toBe(true);
      expect(inp.rules[keyOf(a.danceId)][p.role], `Gruppe ${dancer.group} auf ${p.label}`).toContain(dancer.group);
      if (p.tiefschritt) expect(dancer.tiefschritt, "Tiefschritt").toBe(true);
    }
    expect(seenPos.has(`${a.danceId}|${a.position}`), "Position doppelt").toBe(false);
    seenPos.add(`${a.danceId}|${a.position}`);
    expect(seenDancer.has(`${a.danceId}|${a.dancerId}`), "Person doppelt im Tanz").toBe(false);
    seenDancer.add(`${a.danceId}|${a.dancerId}`);
    perDay.set(a.dancerId, (perDay.get(a.dancerId) ?? 0) + 1);
  }
  for (const [id, n] of perDay) expect(n, "max pro Tag").toBeLessThanOrEqual(d.get(id)!.maxPerDay ?? inp.defaultMaxPerDay ?? 2);
}

describe("allocateDay mit Formationen", () => {
  it("besetzt bei genug Tänzern alle Formationen vollständig", () => {
    const ds = [...people(30, "fk_goldhelm", { tiefschritt: true }), ...people(12, "reiterkorps"), ...people(3, "suite"), ...people(3, "fk_dreispitz")];
    const inp = input(ds);
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    expect(res.shortages).toEqual([]);
    for (const f of Object.values(FORMATIONS)) expect(of(res, f.danceKey).length, f.danceKey).toBe(f.positions.length);
  });

  it("Regimentstochter: abwechselnd Fußkorps und Reiterkorps", () => {
    const ds = [...people(10, "fk_goldhelm"), ...people(6, "reiterkorps")];
    const inp = input(ds);
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const group = new Map(ds.map((d) => [d.id, d.group]));
    for (const a of of(res, "regimentstochter")) {
      const p = positionOf("regimentstochter", a.position)!;
      expect(group.get(a.dancerId)).toBe(p.role === "fk" ? "fk_goldhelm" : "reiterkorps");
    }
    expect(of(res, "regimentstochter")).toHaveLength(8);
  });

  it("Korpstanz: hinten Fußkorps, vorne Suite/Reiter/Dreispitz – Dreispitz nirgends sonst", () => {
    const ds = [...people(20, "fk_goldhelm"), ...people(4, "fk_dreispitz"), ...people(2, "suite")];
    const inp = input(ds);
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const dreispitz = new Set(ds.filter((d) => d.group === "fk_dreispitz").map((d) => d.id));
    for (const a of res.assignments.filter((x) => dreispitz.has(x.dancerId)))
      expect(keyOf(a.danceId) === "korps" && a.position.startsWith("v")).toBe(true);
  });

  it("Exerzieren: mit 10 Fußkorps entfällt der mittlere Block komplett", () => {
    const ds = people(10, "fk_goldhelm");
    const inp = input(ds, { dances: DANCES.filter((d) => d.key === "exerzieren") });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const ex = of(res, "exerzieren");
    expect(ex).toHaveLength(8);
    expect(ex.some((a) => positionOf("exerzieren", a.position)!.block === "Mitte")).toBe(false);
    expect(res.shortages).toEqual([]);
  });

  it("Exerzieren: mit 12 Fußkorps alle drei Blöcke", () => {
    const inp = input(people(12, "fk_goldhelm"), { dances: DANCES.filter((d) => d.key === "exerzieren") });
    expect(of(allocateDay(inp), "exerzieren")).toHaveLength(12);
  });

  it("Fußkorpstanz: wird von vorne aufgefüllt, hinten bleibt leer", () => {
    const ds = [...people(2, "fk_goldhelm", { tiefschritt: true }), ...people(9, "fk_goldhelm")];
    const inp = input(ds, { dances: DANCES.filter((d) => d.key === "fusskorps") });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const fk = of(res, "fusskorps").map((a) => positionOf("fusskorps", a.position)!);
    expect(fk).toHaveLength(11);
    const maxFill = Math.max(...fk.map((p) => p.fill));
    expect(maxFill).toBe(10); // genau die ersten 11 Positionen
  });

  it("Fußkorpstanz: Tiefschritt-Positionen nur mit Tiefschritt-Tänzern", () => {
    const ds = [...people(1, "fk_goldhelm", { tiefschritt: true }), ...people(15, "fk_goldhelm")];
    const inp = input(ds, { dances: DANCES.filter((d) => d.key === "fusskorps") });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const ts = of(res, "fusskorps").filter((a) => positionOf("fusskorps", a.position)!.tiefschritt);
    expect(ts).toHaveLength(1);
    expect(res.shortages[0]?.missing).toBe(1); // eine Tiefschritt-Position bleibt offen
  });

  it("Gardetanz: gleich viele Reiterkorps quer wie Fußkorps an den Seiten", () => {
    for (const [rk, fk] of [[6, 20], [9, 5], [3, 3], [0, 8]]) {
      const ds = [...people(rk, "reiterkorps"), ...people(fk, "fk_goldhelm")];
      const inp = input(ds, { dances: DANCES.filter((d) => d.key === "garde") });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      const g = of(res, "garde").map((a) => positionOf("garde", a.position)!);
      const quer = g.filter((p) => p.role === "quer").length;
      const seite = g.filter((p) => p.role === "seite").length;
      expect(quer, `${rk} RK / ${fk} FK`).toBe(seite);
      expect(quer).toBe(Math.min(rk, fk, 8));
    }
  });

  it("Reservekorps tanzt nur mit Abweichung 'tanzt als'", () => {
    const ds = [...people(16, "fk_goldhelm"), { id: "reserve", group: null, eligible: ALL }];
    const inp = input(ds);
    const res = allocateDay(inp);
    expect(res.assignments.some((a) => a.dancerId === "reserve")).toBe(false);
  });

  it("hält die Höchstzahl pro Tag ein und verteilt fair", () => {
    const ds = [...people(26, "fk_goldhelm", { tiefschritt: true }), ...people(10, "reiterkorps"), ...people(3, "suite")];
    const inp = input(ds, { defaultMaxPerDay: 2 });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const loads = ds.filter((d) => d.group === "fk_goldhelm").map((d) => res.dayLoad[d.id] ?? 0);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
  });

  it("gesperrte Einträge bleiben, auch bei Neuauslosung", () => {
    const ds = [...people(20, "fk_goldhelm"), ...people(8, "reiterkorps")];
    const pinned = { danceId: 5, dancerId: ds[3].id, position: "mitte1", locked: true };
    const inp = input(ds, { existing: [pinned] });
    for (const seed of [1, 2, 3]) {
      const res = allocateDay({ ...inp, seed });
      assertHardRules(inp, res);
      expect(res.assignments).toContainEqual(pinned);
    }
  });

  it("nicht anwesende Personen werden nie eingeteilt, auch nicht gesperrt", () => {
    const ds = people(14, "fk_goldhelm");
    const inp = input(ds, {
      present: ds.slice(1).map((d) => d.id),
      existing: [{ danceId: 5, dancerId: ds[0].id, position: "mitte1", locked: true }],
    });
    const res = allocateDay(inp);
    expect(res.assignments.some((a) => a.dancerId === ds[0].id)).toBe(false);
  });

  it("ist mit gleichem Seed reproduzierbar", () => {
    const ds = [...people(20, "fk_goldhelm"), ...people(8, "reiterkorps")];
    const a = allocateDay(input(ds, { seed: 42 }));
    const b = allocateDay(input(ds, { seed: 42 }));
    expect(a.assignments).toEqual(b.assignments);
  });

  it("geänderte Regeln wirken sofort (z. B. Reiterkorps auch hinten im Korpstanz)", () => {
    const ds = [...people(8, "reiterkorps")];
    const rules = defaultRules();
    rules.korps.hinten = ["reiterkorps"];
    const res = allocateDay(input(ds, { rules, dances: DANCES.filter((d) => d.key === "korps") }));
    expect(of(res, "korps")).toHaveLength(8);
  });
});
