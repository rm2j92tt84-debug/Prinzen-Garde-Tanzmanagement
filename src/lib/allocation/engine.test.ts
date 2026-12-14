import { describe, it, expect } from "vitest";
import { allocateDay, type AllocInput, type AllocResult, type AllocDancer } from "./engine";

const KORPS = 1,
  GARDE = 2,
  FUSS = 3,
  EXER = 4,
  RT = 5;
const ALL = [KORPS, GARDE, FUSS, EXER, RT];

function dancers(n: number, eligible: number[] = ALL, extra: Partial<AllocDancer> = {}) {
  return Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}`, eligible, ...extra }));
}

function parade(id: string, present: string[], sizes: Record<number, number>) {
  return {
    id,
    present,
    slots: Object.entries(sizes).map(([d, size]) => ({ danceId: Number(d), size })),
  };
}

/** Prüft alle harten Regeln gegen das Ergebnis. */
function assertHardRules(input: AllocInput, res: AllocResult) {
  const elig = new Map(input.dancers.map((d) => [d.id, new Set(d.eligible)]));
  const maxDefault = input.defaultMaxPerParade ?? 2;
  const seen = new Set<string>();
  const perSlot = new Map<string, number>();
  const perParade = new Map<string, number[]>();
  for (const a of res.assignments) {
    const p = input.parades.find((x) => x.id === a.paradeId)!;
    if (!a.locked) {
      expect(elig.get(a.dancerId)!.has(a.danceId), "Berechtigung").toBe(true);
      expect(p.present.includes(a.dancerId), "Anwesenheit").toBe(true);
    }
    const id = `${a.paradeId}|${a.danceId}|${a.dancerId}`;
    expect(seen.has(id), "doppelt in Besetzung").toBe(false);
    seen.add(id);
    const sk = `${a.paradeId}|${a.danceId}`;
    perSlot.set(sk, (perSlot.get(sk) ?? 0) + 1);
    const pk = `${a.paradeId}|${a.dancerId}`;
    perParade.set(pk, [...(perParade.get(pk) ?? []), a.danceId]);
  }
  for (const p of input.parades)
    for (const s of p.slots)
      expect(perSlot.get(`${p.id}|${s.danceId}`) ?? 0, "Größe").toBeLessThanOrEqual(s.size);
  for (const [pk, ds] of perParade) {
    const dancer = input.dancers.find((d) => d.id === pk.split("|")[1])!;
    expect(ds.length, "max pro Aufzug").toBeLessThanOrEqual(dancer.maxPerParade ?? maxDefault);
    for (const [a, b] of input.conflicts ?? [])
      expect(ds.includes(a) && ds.includes(b), "Konflikt").toBe(false);
  }
}

describe("allocateDay", () => {
  it("füllt drei Aufzüge vollständig und hält alle Regeln ein", () => {
    const ds = dancers(20);
    const ids = ds.map((d) => d.id);
    const sizes = { [KORPS]: 3, [GARDE]: 3, [FUSS]: 3, [EXER]: 3, [RT]: 2 };
    const input: AllocInput = {
      dancers: ds,
      parades: [parade("a", ids, sizes), parade("b", ids, sizes), parade("c", ids, sizes)],
      seed: 1,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    expect(res.shortages).toEqual([]);
    expect(res.assignments).toHaveLength(3 * 14);
  });

  it("verteilt die Einsätze gleichmäßig über den Tag (Spanne ≤ 1)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const ds = dancers(20);
      const ids = ds.map((d) => d.id);
      const sizes = { [KORPS]: 3, [GARDE]: 3, [FUSS]: 3, [EXER]: 3, [RT]: 2 };
      const res = allocateDay({
        dancers: ds,
        parades: [parade("a", ids, sizes), parade("b", ids, sizes), parade("c", ids, sizes)],
        seed,
      });
      const loads = ids.map((id) => res.dayLoad[id] ?? 0);
      expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
    }
  });

  it("setzt niemanden bei allen Aufzügen ein, wenn genug Alternativen da sind", () => {
    const ds = dancers(12, [KORPS]);
    const ids = ds.map((d) => d.id);
    const res = allocateDay({
      dancers: ds,
      parades: ["a", "b", "c"].map((p) => parade(p, ids, { [KORPS]: 4 })),
      seed: 7,
    });
    for (const id of ids) expect(res.dayLoad[id] ?? 0).toBe(1);
  });

  it("teilt nur Berechtigte ein und meldet Fehlbestände statt aufzufüllen", () => {
    const ds = [
      ...dancers(6, [KORPS]),
      { id: "rt1", eligible: [RT] },
    ];
    const ids = ds.map((d) => d.id);
    const input: AllocInput = {
      dancers: ds,
      parades: [parade("a", ids, { [KORPS]: 3, [RT]: 2 })],
      seed: 3,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    const rt = res.assignments.filter((a) => a.danceId === RT);
    expect(rt.map((a) => a.dancerId)).toEqual(["rt1"]);
    expect(res.shortages).toEqual([
      { paradeId: "a", danceId: RT, needed: 2, assigned: 1, missing: 1, eligiblePresent: 1 },
    ]);
  });

  it("berücksichtigt unterschiedliche Anwesenheit je Aufzug", () => {
    const ds = dancers(8, [GARDE]);
    const input: AllocInput = {
      dancers: ds,
      parades: [
        parade("a", ["d1", "d2", "d3", "d4"], { [GARDE]: 3 }),
        parade("b", ["d5", "d6", "d7", "d8"], { [GARDE]: 3 }),
      ],
      seed: 5,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    expect(res.assignments.filter((a) => a.paradeId === "a").every((a) => ["d1", "d2", "d3", "d4"].includes(a.dancerId))).toBe(true);
  });

  it("vergibt knappe Tänze zuerst, damit seltene Berechtigungen nicht verloren gehen", () => {
    // d1 ist der einzige für Exerzieren, aber auch für Korps berechtigt.
    // Max. 1 Tanz pro Aufzug – d1 muss Exerzieren bekommen, nicht Korps.
    const ds = [
      { id: "d1", eligible: [KORPS, EXER] },
      { id: "d2", eligible: [KORPS] },
      { id: "d3", eligible: [KORPS] },
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const res = allocateDay({
        dancers: ds,
        parades: [parade("a", ["d1", "d2", "d3"], { [KORPS]: 2, [EXER]: 1 })],
        defaultMaxPerParade: 1,
        seed,
      });
      expect(res.shortages).toEqual([]);
      expect(res.assignments.find((a) => a.danceId === EXER)?.dancerId).toBe("d1");
    }
  });

  it("erlaubt Mehrfachbesetzung im Aufzug, aber nur bis zur Höchstzahl", () => {
    const ds = dancers(3, [KORPS, GARDE, FUSS]);
    const ids = ds.map((d) => d.id);
    const input: AllocInput = {
      dancers: ds,
      parades: [parade("a", ids, { [KORPS]: 3, [GARDE]: 3, [FUSS]: 3 })],
      defaultMaxPerParade: 2,
      seed: 11,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    expect(res.assignments).toHaveLength(6);
    expect(res.shortages.reduce((s, x) => s + x.missing, 0)).toBe(3);
  });

  it("respektiert unzulässige Tanzkombinationen", () => {
    const ds = dancers(4, [KORPS, EXER]);
    const ids = ds.map((d) => d.id);
    const input: AllocInput = {
      dancers: ds,
      parades: [parade("a", ids, { [KORPS]: 3, [EXER]: 3 })],
      conflicts: [[KORPS, EXER]],
      seed: 2,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    expect(res.shortages.reduce((s, x) => s + x.missing, 0)).toBe(2);
  });

  it("bevorzugt Tänzer mit niedriger Session-Quote", () => {
    const ds = [
      { id: "viel", eligible: [GARDE], seasonAssignments: 10, seasonDaysPresent: 5 },
      { id: "wenig", eligible: [GARDE], seasonAssignments: 1, seasonDaysPresent: 5 },
    ];
    let wenig = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const res = allocateDay({
        dancers: ds,
        parades: [parade("a", ["viel", "wenig"], { [GARDE]: 1 })],
        seed,
      });
      if (res.assignments[0].dancerId === "wenig") wenig++;
    }
    expect(wenig).toBeGreaterThanOrEqual(45);
  });

  it("ist zufällig, aber mit gleichem Seed reproduzierbar", () => {
    const ds = dancers(10, [KORPS]);
    const ids = ds.map((d) => d.id);
    const make = (seed: number) =>
      allocateDay({ dancers: ds, parades: [parade("a", ids, { [KORPS]: 3 })], seed })
        .assignments.map((a) => a.dancerId)
        .sort()
        .join(",");
    expect(make(42)).toBe(make(42));
    const variants = new Set(Array.from({ length: 20 }, (_, i) => make(i + 1)));
    expect(variants.size).toBeGreaterThan(5);
  });

  it("lässt gesperrte Einträge unangetastet", () => {
    const ds = dancers(10, [KORPS, GARDE]);
    const ids = ds.map((d) => d.id);
    const res = allocateDay({
      dancers: ds,
      parades: [parade("a", ids, { [KORPS]: 3, [GARDE]: 3 })],
      existing: [
        { paradeId: "a", danceId: KORPS, dancerId: "d1", locked: true },
        { paradeId: "a", danceId: KORPS, dancerId: "d2", locked: false },
      ],
      seed: 9,
    });
    expect(res.assignments).toContainEqual({ paradeId: "a", danceId: KORPS, dancerId: "d1", locked: true });
    expect(res.assignments.filter((a) => a.danceId === KORPS)).toHaveLength(3);
  });

  it("lost nur einen einzelnen Tanz neu aus und lässt den Rest stehen", () => {
    const ds = dancers(12, [KORPS, GARDE]);
    const ids = ds.map((d) => d.id);
    const parades = [parade("a", ids, { [KORPS]: 3, [GARDE]: 3 }), parade("b", ids, { [KORPS]: 3, [GARDE]: 3 })];
    const first = allocateDay({ dancers: ds, parades, seed: 1 });
    const second = allocateDay({
      dancers: ds,
      parades,
      existing: first.assignments,
      scope: [{ paradeId: "a", danceId: GARDE }],
      seed: 2,
    });
    const untouched = (r: AllocResult) =>
      r.assignments
        .filter((a) => !(a.paradeId === "a" && a.danceId === GARDE))
        .map((a) => `${a.paradeId}|${a.danceId}|${a.dancerId}`)
        .sort();
    expect(untouched(second)).toEqual(untouched(first));
    expect(second.assignments.filter((a) => a.paradeId === "a" && a.danceId === GARDE)).toHaveLength(3);
  });

  it("warnt bei gesperrten Einträgen, die eine Regel verletzen", () => {
    const res = allocateDay({
      dancers: [{ id: "d1", eligible: [KORPS] }],
      parades: [parade("a", ["d1"], { [GARDE]: 1 })],
      existing: [{ paradeId: "a", danceId: GARDE, dancerId: "d1", locked: true }],
      seed: 1,
    });
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it("bleibt bei realistischer Größe schnell", () => {
    const ds = Array.from({ length: 90 }, (_, i) => ({
      id: `d${i}`,
      eligible: ALL.filter((_, j) => (i + j) % 3 !== 0),
    }));
    const ids = ds.map((d) => d.id);
    const sizes = { [KORPS]: 12, [GARDE]: 12, [FUSS]: 10, [EXER]: 16, [RT]: 4 };
    const t = performance.now();
    const input: AllocInput = {
      dancers: ds,
      parades: Array.from({ length: 6 }, (_, i) => parade(`p${i}`, ids, sizes)),
      seed: 1,
    };
    const res = allocateDay(input);
    assertHardRules(input, res);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
