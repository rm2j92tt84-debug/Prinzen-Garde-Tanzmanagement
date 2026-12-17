import { describe, it, expect } from "vitest";
import { allocateDay, needsErfahren, DEFAULT_SPECIAL, type AllocInput, type AllocResult, type AllocDancer } from "./engine";
import { FORMATIONS, activeVariant, defaultRules, positionOf, type Group } from "@/lib/formations";

const DANCES = [
  { id: 1, key: "regimentstochter" },
  { id: 2, key: "korps" },
  { id: 3, key: "fusskorps" },
  { id: 4, key: "garde" },
  { id: 5, key: "exerzieren" },
];
const ALL = DANCES.map((d) => d.id);
const keyOf = (id: number) => DANCES.find((d) => d.id === id)!.key;
const only = (...keys: string[]) => DANCES.filter((d) => keys.includes(d.key));

let counter = 0;
function people(n: number, group: Group, extra: Partial<AllocDancer> = {}): AllocDancer[] {
  return Array.from({ length: n }, () => ({ id: `${group}-${++counter}`, group, eligible: ALL, ...extra }));
}
const pro = { tiefschritt: true, erfahren: true };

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
  for (const dance of inp.dances) {
    const f = FORMATIONS[dance.key];
    const mine = res.assignments.filter((a) => a.danceId === dance.id);
    const v = activeVariant(f, new Set(mine.map((a) => a.position)));
    if (mine.length) {
      expect(v, `${dance.key}: erlaubte Besetzung`).toBeTruthy();
      expect(mine.length, `${dance.key}: Besetzung voll`).toBe(v!.size);
    }
    for (const a of mine) {
      const p = positionOf(dance.key, a.position)!;
      const dancer = d.get(a.dancerId)!;
      if (a.locked) continue;
      expect(inp.present.includes(a.dancerId), "anwesend").toBe(true);
      expect(dancer.eligible.includes(a.danceId), "berechtigt").toBe(true);
      expect(inp.rules[dance.key][p.role], `Gruppe ${dancer.group} auf ${p.label}`).toContain(dancer.group);
      if (p.tiefschritt) expect(dancer.tiefschritt, "Tiefschritt").toBe(true);
      if (needsErfahren(dance.key, v, a.position, DEFAULT_SPECIAL)) expect(dancer.erfahren, `Tanzerfahren ${dance.key} ${p.label}`).toBe(true);
    }
  }
  for (const a of res.assignments) {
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
    const ds = [...people(30, "fk_goldhelm", pro), ...people(12, "reiterkorps"), ...people(3, "suite"), ...people(3, "fk_dreispitz")];
    const inp = input(ds);
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    expect(res.shortages).toEqual([]);
    for (const f of Object.values(FORMATIONS)) expect(of(res, f.danceKey).length, f.danceKey).toBe(f.positions.length);
  });

  it("Regimentstochter: immer gleich viele FK wie RK", () => {
    for (const rk of [4, 3, 2, 1]) {
      const ds = [...people(10, "fk_goldhelm"), ...people(rk, "reiterkorps")];
      const inp = input(ds, { dances: only("regimentstochter") });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      const roles = of(res, "regimentstochter").map((a) => positionOf("regimentstochter", a.position)!.role);
      expect(roles.filter((r) => r === "fk").length).toBe(rk);
      expect(roles.filter((r) => r === "rk").length).toBe(rk);
    }
  });

  it("Korpstanz: nur in voller Stärke, sonst fällt er aus", () => {
    const ds = [...people(20, "fk_goldhelm"), ...people(3, "fk_dreispitz")]; // vorne nur 3
    const inp = input(ds, { dances: only("korps") });
    const res = allocateDay(inp);
    expect(of(res, "korps")).toHaveLength(0);
    expect(res.shortages[0]).toMatchObject({ danceId: 2, dropped: true, missing: 1 });
  });

  it("Dreispitz tanzt nur vorne im Korpstanz", () => {
    const ds = [...people(26, "fk_goldhelm", pro), ...people(4, "fk_dreispitz"), ...people(8, "reiterkorps")];
    const inp = input(ds);
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const dreispitz = new Set(ds.filter((d) => d.group === "fk_dreispitz").map((d) => d.id));
    for (const a of res.assignments.filter((x) => dreispitz.has(x.dancerId)))
      expect(keyOf(a.danceId) === "korps" && a.position.startsWith("v")).toBe(true);
  });

  it("Fußkorpstanz: nur 8, 12 oder 16 – ganze Reihen von vorne", () => {
    for (const [n, expected] of [[16, 16], [15, 12], [12, 12], [11, 8], [8, 8], [7, 0]]) {
      const ds = [...people(2, "fk_goldhelm", pro), ...people(n - 2, "fk_goldhelm")];
      const inp = input(ds, { dances: only("fusskorps") });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      const fk = of(res, "fusskorps");
      expect(fk.length, `${n} Tänzer`).toBe(expected);
      const rows = new Set(fk.map((a) => a.position.slice(0, 2)));
      expect([...rows].sort()).toEqual(["r1", "r2", "r3", "r4"].slice(0, expected / 4));
    }
  });

  it("Fußkorpstanz: Tiefschritt-Positionen nur mit Tiefschritt-Tänzern", () => {
    const ds = [...people(1, "fk_goldhelm", { tiefschritt: true }), ...people(15, "fk_goldhelm")];
    const inp = input(ds, { dances: only("fusskorps") });
    const res = allocateDay(inp);
    // Mit nur einem Tiefschritt-Tänzer ist keine Besetzung möglich (Reihe 2 ist immer dabei).
    expect(of(res, "fusskorps")).toHaveLength(0);
    expect(res.shortages[0].dropped).toBe(true);
    const off = allocateDay({ ...inp, special: { tiefschritt: false } });
    expect(of(off, "fusskorps")).toHaveLength(16);
  });

  it("Exerzieren: nur ganze Blöcke – 12, 8 (ohne Mitte) oder 4 (nur Mitte)", () => {
    for (const [n, expected, blocks] of [[12, 12, "abc"], [11, 8, "ac"], [8, 8, "ac"], [7, 4, "b"], [4, 4, "b"], [3, 0, ""]] as const) {
      const inp = input(people(n, "fk_goldhelm", pro), { dances: only("exerzieren") });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      const ex = of(res, "exerzieren");
      expect(ex.length, `${n} Tänzer`).toBe(expected);
      expect([...new Set(ex.map((a) => a.position[0]))].sort().join("")).toBe(blocks);
    }
  });

  it("Exerzieren: vordere Reihe nur Tanzerfahrene", () => {
    const ds = [...people(6, "fk_goldhelm", { erfahren: true }), ...people(6, "fk_goldhelm")];
    const inp = input(ds, { dances: only("exerzieren") });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    expect(of(res, "exerzieren")).toHaveLength(12);
    // Mit nur 3 Erfahrenen reicht es nur für einen Block (2 vorne)
    const few = [...people(3, "fk_goldhelm", { erfahren: true }), ...people(9, "fk_goldhelm")];
    const r2 = allocateDay(input(few, { dances: only("exerzieren") }));
    expect(of(r2, "exerzieren")).toHaveLength(4);
  });

  it("Gardetanz: nur 2+2, 4+4, 6+6, 8+8 – Seitenenden nur Tanzerfahrene", () => {
    for (const [rk, fk, expected] of [[6, 20, 6], [9, 5, 4], [3, 3, 2], [7, 20, 6], [0, 8, 0]]) {
      const ds = [...people(rk, "reiterkorps"), ...people(fk, "fk_goldhelm", { erfahren: true })];
      const inp = input(ds, { dances: only("garde") });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      const g = of(res, "garde").map((a) => positionOf("garde", a.position)!);
      expect(g.filter((p) => p.role === "quer").length, `${rk} RK / ${fk} FK`).toBe(expected);
      expect(g.filter((p) => p.role === "seite").length).toBe(expected);
    }
  });

  it("Gardetanz: ohne genug Tanzerfahrene wird verkleinert", () => {
    // 8 RK, 8 FK, aber nur 2 erfahren → je Seite nur ein Platz möglich (Anfang = Ende) → 2 quer + 2 Seiten
    const ds = [...people(8, "reiterkorps"), ...people(2, "fk_goldhelm", { erfahren: true }), ...people(6, "fk_goldhelm")];
    const inp = input(ds, { dances: only("garde") });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    expect(res.sizes[4]).toBe(4); // 2 quer + 2 Seiten
  });

  it("Reservekorps tanzt nur mit Abweichung 'tanzt als'", () => {
    const ds = [...people(16, "fk_goldhelm", pro), { id: "reserve", group: null, eligible: ALL }];
    const res = allocateDay(input(ds));
    expect(res.assignments.some((a) => a.dancerId === "reserve")).toBe(false);
  });

  it("hält die Höchstzahl pro Tag ein und verteilt fair", () => {
    const ds = [...people(30, "fk_goldhelm", pro), ...people(10, "reiterkorps"), ...people(4, "suite")];
    const inp = input(ds, { defaultMaxPerDay: 2 });
    const res = allocateDay(inp);
    assertHardRules(inp, res);
    const loads = ds.filter((d) => d.group === "fk_goldhelm").map((d) => res.dayLoad[d.id] ?? 0);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
  });

  it("gesperrte Einträge bleiben, auch bei Neuauslosung", () => {
    const ds = [...people(24, "fk_goldhelm", pro), ...people(8, "reiterkorps"), ...people(4, "suite")];
    const pinned = { danceId: 5, dancerId: ds[3].id, position: "b3", locked: true };
    const inp = input(ds, { existing: [pinned] });
    for (const seed of [1, 2, 3]) {
      const res = allocateDay({ ...inp, seed });
      expect(res.assignments).toContainEqual(pinned);
    }
  });

  it("nicht anwesende Personen werden nie eingeteilt, auch nicht gesperrt", () => {
    const ds = people(14, "fk_goldhelm", pro);
    const inp = input(ds, { present: ds.slice(1).map((d) => d.id), existing: [{ danceId: 5, dancerId: ds[0].id, position: "b1", locked: true }] });
    const res = allocateDay(inp);
    expect(res.assignments.some((a) => a.dancerId === ds[0].id)).toBe(false);
  });

  it("ist mit gleichem Seed reproduzierbar", () => {
    const ds = [...people(20, "fk_goldhelm", pro), ...people(8, "reiterkorps")];
    expect(allocateDay(input(ds, { seed: 42 })).assignments).toEqual(allocateDay(input(ds, { seed: 42 })).assignments);
  });

  it("geänderte Regeln wirken sofort (z. B. Reiterkorps auch hinten im Korpstanz)", () => {
    const rules = defaultRules();
    rules.korps.hinten = ["reiterkorps"];
    const res = allocateDay(input(people(8, "reiterkorps"), { rules, dances: only("korps") }));
    expect(of(res, "korps")).toHaveLength(8);
  });

  describe("Korpstanz: bevorzugte Seiten vorne", () => {
    const groupAt = (res: AllocResult, ds: AllocDancer[], pos: string) => ds.find((d) => d.id === of(res, "korps").find((a) => a.position === pos)?.dancerId)?.group;

    it("RS vorne Reiterkorps, KS vorne Dreispitz/Suite – auch wenn alle viel tanzen", () => {
      const ds = [...people(24, "fk_goldhelm", pro), ...people(8, "reiterkorps"), ...people(2, "fk_dreispitz"), ...people(2, "suite")];
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const inp = input(ds, { seed });
        const res = allocateDay(inp);
        assertHardRules(inp, res);
        expect([groupAt(res, ds, "v3"), groupAt(res, ds, "v4")]).toEqual(["reiterkorps", "reiterkorps"]);
        for (const p of ["v1", "v2"]) expect(["fk_dreispitz", "suite"]).toContain(groupAt(res, ds, p));
      }
    });

    it("zu wenige Reiter: Dreispitz/Suite gehen auch auf die Reiterseite", () => {
      const ds = [...people(4, "fk_goldhelm", pro), ...people(1, "reiterkorps"), ...people(3, "fk_dreispitz")];
      const res = allocateDay(input(ds, { dances: only("korps") }));
      expect(of(res, "korps")).toHaveLength(8);
      expect([groupAt(res, ds, "v3"), groupAt(res, ds, "v4")]).toContain("reiterkorps");
      expect([groupAt(res, ds, "v1"), groupAt(res, ds, "v2")]).toEqual(["fk_dreispitz", "fk_dreispitz"]);
    });

    it("zu wenig Dreispitz/Suite: Reiter gehen auch auf die Kommandantenseite", () => {
      const ds = [...people(4, "fk_goldhelm", pro), ...people(3, "reiterkorps"), ...people(1, "suite")];
      const res = allocateDay(input(ds, { dances: only("korps") }));
      expect(of(res, "korps")).toHaveLength(8);
      expect([groupAt(res, ds, "v3"), groupAt(res, ds, "v4")]).toEqual(["reiterkorps", "reiterkorps"]);
      expect([groupAt(res, ds, "v1"), groupAt(res, ds, "v2")].sort()).toEqual(["reiterkorps", "suite"]);
    });
  });

  describe("von Hand gewählte Besetzung", () => {
    const ds = [...people(24, "fk_goldhelm", pro), ...people(8, "reiterkorps"), ...people(2, "fk_dreispitz"), ...people(2, "suite")];
    it("Fußkorpstanz 2×6 und Regimentstochter 4, obwohl mehr gingen", () => {
      const inp = input(ds, { maxSizes: { 3: 12, 1: 4 } });
      const res = allocateDay(inp);
      assertHardRules(inp, res);
      expect(of(res, "fusskorps")).toHaveLength(12);
      expect(of(res, "regimentstochter")).toHaveLength(4);
      expect(of(res, "exerzieren")).toHaveLength(12); // andere Tänze unverändert voll
    });
    it("Höchstbesetzung: fehlen Leute, wird trotzdem weiter verkleinert", () => {
      const few = people(9, "fk_goldhelm", pro);
      const res = allocateDay(input(few, { dances: only("fusskorps"), maxSizes: { 3: 16 } }));
      expect(of(res, "fusskorps")).toHaveLength(8);
    });
  });
});
