/**
 * Einteilungs-Algorithmus für einen kompletten Aufzugstag.
 *
 * Reine Funktion ohne Datenbankzugriff – dadurch vollständig testbar.
 *
 * Harte Regeln (werden nie verletzt):
 *  - Nur berechtigte Tänzer werden für einen Tanz eingeteilt.
 *  - Nur Tänzer, die beim jeweiligen Aufzug anwesend sind.
 *  - Niemand steht doppelt in derselben Besetzung.
 *  - Besetzungsgrößen werden nie überschritten.
 *  - Höchstzahl Tänze pro Person und Aufzug wird eingehalten.
 *  - Unzulässige Tanzkombinationen im selben Aufzug werden vermieden.
 *  - Gesperrte Einträge und Einträge außerhalb des Auslosungsbereichs bleiben unverändert.
 *  - Fehlende Plätze werden NICHT aufgefüllt, sondern als Fehlbestand gemeldet.
 *
 * Weiche Ziele (Fairness), in dieser Reihenfolge gewichtet:
 *  1. Gleichmäßige Verteilung über den ganzen Tag (bezogen auf die Aufzüge,
 *     bei denen jemand anwesend ist).
 *  2. Wer in der laufenden Session seltener dran war (Einsätze je Anwesenheitstag),
 *     wird bevorzugt.
 *  3. Möglichst nicht mehrere Tänze im selben Aufzug, solange es Alternativen gibt.
 *  4. Zufall entscheidet zwischen gleichwertigen Kandidaten.
 */

export type DancerId = string;
export type ParadeId = string;
export type DanceId = number;

export interface AllocDancer {
  id: DancerId;
  /** Tänze, für die der Tänzer berechtigt ist. */
  eligible: DanceId[];
  /** Abweichende Höchstzahl Tänze pro Aufzug. */
  maxPerParade?: number | null;
  /** Bisherige Einsätze in der Session (ohne diesen Tag). */
  seasonAssignments?: number;
  /** Bisherige Anwesenheitstage in der Session (ohne diesen Tag). */
  seasonDaysPresent?: number;
}

export interface AllocParade {
  id: ParadeId;
  /** Anwesende Tänzer bei genau diesem Aufzug. */
  present: DancerId[];
  slots: { danceId: DanceId; size: number }[];
}

export interface AllocAssignment {
  paradeId: ParadeId;
  danceId: DanceId;
  dancerId: DancerId;
  locked?: boolean;
}

export interface AllocScopeEntry {
  paradeId: ParadeId;
  /** Ohne danceId: alle Tänze dieses Aufzugs. */
  danceId?: DanceId;
}

export interface AllocInput {
  parades: AllocParade[];
  dancers: AllocDancer[];
  /** Bestehende Einteilung (z. B. aus der Datenbank). */
  existing?: AllocAssignment[];
  /**
   * Was neu ausgelost werden soll. Ohne Angabe: der ganze Tag.
   * Nicht gesperrte Einträge im Bereich werden verworfen und neu vergeben,
   * alles andere bleibt fix und zählt für die Fairness mit.
   */
  scope?: AllocScopeEntry[];
  /** Paare von Tänzen, die eine Person nicht im selben Aufzug übernehmen darf. */
  conflicts?: [DanceId, DanceId][];
  /** Standard-Höchstzahl Tänze pro Person und Aufzug. */
  defaultMaxPerParade?: number;
  seed?: number;
}

export interface AllocShortage {
  paradeId: ParadeId;
  danceId: DanceId;
  needed: number;
  assigned: number;
  missing: number;
  /** Anzahl berechtigter und anwesender Personen bei diesem Aufzug. */
  eligiblePresent: number;
}

export interface AllocResult {
  assignments: AllocAssignment[];
  shortages: AllocShortage[];
  /** Einsätze je Tänzer an diesem Tag. */
  dayLoad: Record<DancerId, number>;
  seed: number;
  /** Hinweise, z. B. gesperrte Einträge, die eine Regel verletzen. */
  warnings: string[];
}

/* ------------------------------------------------------------------ */

const W_DAY = 100; // Tagesauslastung (normiert)
const W_SEASON = 20; // Session-Quote
const W_SAME_PARADE = 30; // je weiterer Tanz im selben Aufzug
const NOISE = 15; // Zufallsanteil

/** Kleiner, deterministischer Zufallsgenerator (Mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (p: ParadeId, d: DanceId) => `${p}|${d}`;

export function allocateDay(input: AllocInput): AllocResult {
  const seed = input.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const defaultMax = input.defaultMaxPerParade ?? 2;
  const warnings: string[] = [];

  const dancers = new Map(input.dancers.map((d) => [d.id, d]));
  const eligible = new Map(input.dancers.map((d) => [d.id, new Set(d.eligible)]));
  const present = new Map(input.parades.map((p) => [p.id, new Set(p.present)]));
  const slotSize = new Map<string, number>();
  for (const p of input.parades)
    for (const s of p.slots) slotSize.set(key(p.id, s.danceId), Math.max(0, s.size));

  const conflicts = new Set<string>();
  for (const [a, b] of input.conflicts ?? []) {
    conflicts.add(`${a}-${b}`);
    conflicts.add(`${b}-${a}`);
  }

  const inScope = (a: { paradeId: ParadeId; danceId: DanceId }) => {
    if (!input.scope) return true;
    return input.scope.some(
      (s) => s.paradeId === a.paradeId && (s.danceId === undefined || s.danceId === a.danceId),
    );
  };

  // Anzahl Aufzüge, bei denen jemand anwesend ist (für die normierte Tagesauslastung).
  const paradesPresent = new Map<DancerId, number>();
  for (const p of input.parades)
    for (const id of p.present) paradesPresent.set(id, (paradesPresent.get(id) ?? 0) + 1);

  /* ---------- Zustand ---------- */
  const result: AllocAssignment[] = [];
  const members = new Map<string, Set<DancerId>>(); // (Aufzug|Tanz) -> Tänzer
  const perParade = new Map<string, Set<DanceId>>(); // (Aufzug|Tänzer) -> Tänze
  const dayLoad = new Map<DancerId, number>();

  const add = (a: AllocAssignment) => {
    result.push(a);
    const k = key(a.paradeId, a.danceId);
    if (!members.has(k)) members.set(k, new Set());
    members.get(k)!.add(a.dancerId);
    const pk = `${a.paradeId}|${a.dancerId}`;
    if (!perParade.has(pk)) perParade.set(pk, new Set());
    perParade.get(pk)!.add(a.danceId);
    dayLoad.set(a.dancerId, (dayLoad.get(a.dancerId) ?? 0) + 1);
  };
  const remove = (a: AllocAssignment) => {
    const i = result.indexOf(a);
    if (i >= 0) result.splice(i, 1);
    members.get(key(a.paradeId, a.danceId))?.delete(a.dancerId);
    perParade.get(`${a.paradeId}|${a.dancerId}`)?.delete(a.danceId);
    dayLoad.set(a.dancerId, (dayLoad.get(a.dancerId) ?? 1) - 1);
  };

  /* ---------- 1. Feste Einträge übernehmen ---------- */
  const seen = new Set<string>();
  for (const a of input.existing ?? []) {
    const id = `${key(a.paradeId, a.danceId)}|${a.dancerId}`;
    if (seen.has(id)) continue; // Duplikate still verwerfen
    seen.add(id);
    const keep = a.locked || !inScope(a);
    if (!keep) continue;
    if (!slotSize.has(key(a.paradeId, a.danceId))) continue; // Aufzug/Tanz existiert nicht mehr
    if (a.locked) {
      if (!eligible.get(a.dancerId)?.has(a.danceId))
        warnings.push(`Gesperrter Eintrag ohne Tanzberechtigung: ${a.dancerId} / Tanz ${a.danceId}`);
      if (!present.get(a.paradeId)?.has(a.dancerId))
        warnings.push(`Gesperrter Eintrag, Person nicht anwesend: ${a.dancerId} / Aufzug ${a.paradeId}`);
    }
    add({ ...a, locked: !!a.locked });
  }
  for (const [k, size] of slotSize) {
    const n = members.get(k)?.size ?? 0;
    if (n > size) warnings.push(`Besetzung ${k} hat ${n} feste Einträge bei Größe ${size}.`);
  }

  /* ---------- 2. Offene Plätze ermitteln ---------- */
  const open = new Map<string, { paradeId: ParadeId; danceId: DanceId; remaining: number }>();
  for (const p of input.parades)
    for (const s of p.slots) {
      if (!inScope({ paradeId: p.id, danceId: s.danceId })) continue;
      const k = key(p.id, s.danceId);
      const remaining = Math.max(0, s.size - (members.get(k)?.size ?? 0));
      if (remaining > 0) open.set(k, { paradeId: p.id, danceId: s.danceId, remaining });
    }

  const maxFor = (id: DancerId) => dancers.get(id)?.maxPerParade ?? defaultMax;

  const feasible = (id: DancerId, paradeId: ParadeId, danceId: DanceId) => {
    if (!present.get(paradeId)?.has(id)) return false;
    if (!eligible.get(id)?.has(danceId)) return false;
    if (members.get(key(paradeId, danceId))?.has(id)) return false;
    const mine = perParade.get(`${paradeId}|${id}`);
    if (mine) {
      if (mine.size >= maxFor(id)) return false;
      for (const other of mine) if (conflicts.has(`${danceId}-${other}`)) return false;
    }
    return true;
  };

  const seasonRate = (id: DancerId) => {
    const d = dancers.get(id)!;
    return (d.seasonAssignments ?? 0) / Math.max(1, d.seasonDaysPresent ?? 0);
  };
  const maxSeasonRate = Math.max(1e-9, ...input.dancers.map((d) => seasonRate(d.id)));

  const cost = (id: DancerId, paradeId: ParadeId) =>
    (W_DAY * (dayLoad.get(id) ?? 0)) / Math.max(1, paradesPresent.get(id) ?? 1) +
    (W_SEASON * seasonRate(id)) / maxSeasonRate +
    W_SAME_PARADE * (perParade.get(`${paradeId}|${id}`)?.size ?? 0) +
    NOISE * rand();

  const candidates = (paradeId: ParadeId, danceId: DanceId) =>
    (input.parades.find((p) => p.id === paradeId)?.present ?? []).filter((id) =>
      feasible(id, paradeId, danceId),
    );

  /* ---------- 3. Gierige Vergabe, knappste Besetzung zuerst ---------- */
  while (open.size > 0) {
    let best: { k: string; slack: number; tie: number } | null = null;
    for (const [k, o] of open) {
      const slack = candidates(o.paradeId, o.danceId).length - o.remaining;
      const tie = rand();
      if (!best || slack < best.slack || (slack === best.slack && tie < best.tie))
        best = { k, slack, tie };
    }
    const o = open.get(best!.k)!;
    const pool = candidates(o.paradeId, o.danceId);
    if (pool.length === 0) {
      open.delete(best!.k); // Fehlbestand – wird unten gemeldet
      continue;
    }
    let pick = pool[0];
    let pickCost = Infinity;
    for (const id of pool) {
      const c = cost(id, o.paradeId);
      if (c < pickCost) {
        pickCost = c;
        pick = id;
      }
    }
    add({ paradeId: o.paradeId, danceId: o.danceId, dancerId: pick, locked: false });
    o.remaining -= 1;
    if (o.remaining === 0) open.delete(best!.k);
  }

  /* ---------- 4. Nachbessern: Einsätze von Viel- zu Wenigtänzern verschieben ---------- */
  const norm = (id: DancerId, delta = 0) =>
    ((dayLoad.get(id) ?? 0) + delta) / Math.max(1, paradesPresent.get(id) ?? 1);

  for (let iter = 0; iter < 500; iter++) {
    let improved = false;
    const movable = result.filter((a) => !a.locked && inScope(a));
    // Vielbeschäftigte zuerst betrachten
    movable.sort((x, y) => norm(y.dancerId) - norm(x.dancerId) || rand() - 0.5);
    for (const a of movable) {
      const from = a.dancerId;
      const pool = candidates(a.paradeId, a.danceId).filter((id) => id !== from);
      let bestTo: DancerId | null = null;
      let bestGain = 0;
      for (const to of pool) {
        // Verbesserung, wenn sich die Spanne zwischen beiden verringert.
        const before = Math.max(norm(from), norm(to));
        const after = Math.max(norm(from, -1), norm(to, +1));
        const gain = before - after;
        if (gain > 1e-9 && (gain > bestGain || (gain === bestGain && rand() < 0.5))) {
          bestGain = gain;
          bestTo = to;
        }
      }
      if (bestTo) {
        remove(a);
        add({ ...a, dancerId: bestTo });
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }

  /* ---------- 5. Fehlbestände melden ---------- */
  const shortages: AllocShortage[] = [];
  for (const p of input.parades)
    for (const s of p.slots) {
      const assigned = members.get(key(p.id, s.danceId))?.size ?? 0;
      if (assigned < s.size) {
        const eligiblePresent = p.present.filter((id) => eligible.get(id)?.has(s.danceId)).length;
        shortages.push({
          paradeId: p.id,
          danceId: s.danceId,
          needed: s.size,
          assigned,
          missing: s.size - assigned,
          eligiblePresent,
        });
      }
    }

  return {
    assignments: result,
    shortages,
    dayLoad: Object.fromEntries(dayLoad),
    seed,
    warnings,
  };
}
