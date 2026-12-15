import { it, expect } from "vitest";
import { allocateDay, needsErfahren, DEFAULT_SPECIAL, rng, type AllocDancer } from "./engine";
import { FORMATIONS, defaultRules, type Group } from "@/lib/formations";

const DANCES = [
  { id: 1, key: "regimentstochter" }, { id: 2, key: "korps" }, { id: 3, key: "fusskorps" }, { id: 4, key: "garde" }, { id: 5, key: "exerzieren" },
];
const rules = defaultRules();

/** Exakt: größte Besetzung je Tanz, die sich per bipartitem Matching voll besetzen lässt (ohne Tageslimit unabhängig). */
function oracle(ds: AllocDancer[], danceKey: string, danceId: number) {
  const f = FORMATIONS[danceKey];
  for (const v of f.variants) {
    const slots = v.positions.map((k) => f.positions.find((p) => p.key === k)!);
    const ok = (d: AllocDancer, p: (typeof slots)[number]) =>
      d.eligible.includes(danceId) && !!d.group && (rules[danceKey][p.role] ?? []).includes(d.group) &&
      (!p.tiefschritt || !!d.tiefschritt) && (!needsErfahren(danceKey, v, p.key, DEFAULT_SPECIAL) || !!d.erfahren);
    const match = new Map<string, number>();
    const tryS = (i: number, seen: Set<string>): boolean => {
      for (const d of ds) {
        if (!ok(d, slots[i]) || seen.has(d.id)) continue;
        seen.add(d.id);
        const j = match.get(d.id);
        if (j === undefined || tryS(j, seen)) { match.set(d.id, i); return true; }
      }
      return false;
    };
    if (slots.every((_, i) => tryS(i, new Set()))) return v.size;
  }
  return 0;
}

it("Engine erreicht in Zufallsszenarien die maximal mögliche Besetzung", () => {
  const r = rng(42);
  const groups: Group[] = ["fk_goldhelm", "fk_dreispitz", "reiterkorps", "suite"];
  let bad = 0; const fails: string[] = [];
  for (let t = 0; t < 150; t++) {
    const ds: AllocDancer[] = [];
    const counts = [Math.floor(r() * 20), Math.floor(r() * 5), Math.floor(r() * 10), Math.floor(r() * 4)];
    groups.forEach((g, gi) => { for (let i = 0; i < counts[gi]; i++) ds.push({ id: `${g}${i}`, group: g, eligible: DANCES.map((d) => d.id).filter(() => r() < 0.85), erfahren: r() < 0.3, tiefschritt: r() < 0.3 }); });
    const res = allocateDay({ dances: DANCES, dancers: ds, present: ds.map((d) => d.id), rules, seed: t });
    for (const d of DANCES) {
      const want = oracle(ds, d.key, d.id);
      const got = res.sizes[d.id];
      if (got !== want) { bad++; if (fails.length < 8) fails.push(`t${t} ${d.key}: ${got} statt ${want} (${counts.join("/")})`); }
    }
  }
  expect(fails, `${bad} Abweichungen`).toEqual([]);
}, 60_000);

it("Mit Tageslimit 2: Reiter werden auf Regimentstochter und Garde so verteilt, dass beide möglichst groß sind", () => {
  const ds: AllocDancer[] = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `rk${i}`, group: "reiterkorps" as Group, eligible: [1, 2, 4] })),
    ...Array.from({ length: 16 }, (_, i) => ({ id: `fk${i}`, group: "fk_goldhelm" as Group, eligible: [1, 2, 3, 4, 5], erfahren: i < 6, tiefschritt: i < 4 })),
  ];
  const res = allocateDay({ dances: DANCES, dancers: ds, present: ds.map((d) => d.id), rules, seed: 3, defaultMaxPerDay: 2 });
  expect(res.sizes[4]).toBe(8); // 4 RK quer + 4 FK
  expect(res.sizes[1]).toBe(8); // 4 FK + 4 RK
});

it("Begründung: zu wenige Tanzerfahrene für den größeren Gardetanz", async () => {
  const { explainSize } = await import("./engine");
  const ds = [
    ...Array.from({ length: 8 }, () => ({ group: "reiterkorps" as Group, eligible: [4] })),
    ...Array.from({ length: 8 }, (_, i) => ({ group: "fk_goldhelm" as Group, eligible: [4], erfahren: i < 2 })),
  ];
  const r = explainSize("garde", 4, 4, ds, rules, DEFAULT_SPECIAL);
  expect(r?.nextSize).toBe(8);
  expect(r?.missing.join()).toContain("Tanzerfahrene");
});

it("Nachmeldung: bei einer Absage bleibt die übrige Einteilung erhalten", () => {
  const ds: AllocDancer[] = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `rk${i}`, group: "reiterkorps" as Group, eligible: [1, 2, 4] })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: `fk${i}`, group: "fk_goldhelm" as Group, eligible: [1, 2, 3, 4, 5], erfahren: i < 14, tiefschritt: i < 8 })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `ds${i}`, group: "fk_dreispitz" as Group, eligible: [2] })),
  ];
  const first = allocateDay({ dances: DANCES, dancers: ds, present: ds.map((d) => d.id), rules, seed: 11 });
  const leaving = first.assignments[0].dancerId;
  const second = allocateDay({ dances: DANCES, dancers: ds, present: ds.map((d) => d.id).filter((id) => id !== leaving), rules, seed: 99, previous: first.assignments });
  const before = new Set(first.assignments.map((a) => `${a.danceId}|${a.position}|${a.dancerId}`));
  const changed = second.assignments.filter((a) => !before.has(`${a.danceId}|${a.position}|${a.dancerId}`));
  const lost = first.assignments.filter((a) => a.dancerId === leaving).length;
  // Nur die frei gewordenen Plätze werden neu besetzt (plus höchstens kleine Folgeänderungen)
  expect(changed.length).toBeLessThanOrEqual(lost * 2);
});
