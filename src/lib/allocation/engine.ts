/**
 * Einteilungs-Algorithmus für einen Aufzugstag – vergibt konkrete Positionen
 * in den Startformationen (siehe src/lib/formations.ts).
 *
 * Reine Funktion ohne Datenbankzugriff – dadurch vollständig testbar.
 *
 * Harte Regeln (werden nie verletzt):
 *  - Nur anwesende, aktive Tänzer.
 *  - Nur Tänzer mit Tanzberechtigung UND passender Tanzgruppe für die Position
 *    (z. B. Gardetanz quer nur Reiterkorps).
 *  - Tiefschritt-Positionen nur mit Tänzern, die Tiefschritte können.
 *  - Niemand steht zweimal im selben Tanz.
 *  - Höchstzahl Tänze pro Person und Tag; unzulässige Tanzkombinationen.
 *  - Gesperrte (manuelle) Einträge bleiben unverändert.
 *  - Es wird nichts erfunden: fehlende Pflichtpositionen werden gemeldet.
 *
 * Formationsregeln:
 *  - Pflichtpositionen (prio 0) zuerst, optionale nur bei genug Tänzern.
 *  - Innerhalb einer Rolle wird in fester Reihenfolge aufgefüllt
 *    (Fußkorpstanz von vorne nach hinten, Gardetanz quer von der Mitte aus).
 *  - Exerzieren: mittlerer Block nur ganz oder gar nicht.
 *  - Gardetanz: gleich viele Tänzer quer (Reiterkorps) wie an den Seiten (Fußkorps).
 *
 * Fairness: gleichmäßige Verteilung am Tag, dann Session-Quote, dann Zufall.
 */
import { FORMATIONS, type Group, type PositionRules, type Position } from "@/lib/formations";

export type DancerId = string;
export type DanceId = number;

export interface AllocDancer {
  id: DancerId;
  group: Group | null;
  tiefschritt?: boolean;
  /** Tänze, für die der Tänzer berechtigt ist. */
  eligible: DanceId[];
  /** Abweichende Höchstzahl Tänze pro Tag. */
  maxPerDay?: number | null;
  seasonAssignments?: number;
  seasonDaysPresent?: number;
}

export interface AllocAssignment {
  danceId: DanceId;
  dancerId: DancerId;
  position: string;
  locked?: boolean;
}

export interface AllocInput {
  dances: { id: DanceId; key: string }[];
  dancers: AllocDancer[];
  present: DancerId[];
  rules: PositionRules;
  /** Bestehende Einträge – nur gesperrte bleiben erhalten. */
  existing?: AllocAssignment[];
  conflicts?: [DanceId, DanceId][];
  defaultMaxPerDay?: number;
  seed?: number;
}

export interface AllocShortage {
  danceId: DanceId;
  /** Unbesetzte Pflichtpositionen. */
  missing: number;
  positions: string[];
}

export interface AllocResult {
  assignments: AllocAssignment[];
  shortages: AllocShortage[];
  dayLoad: Record<DancerId, number>;
  seed: number;
  warnings: string[];
}

const W_DAY = 100;
const W_SEASON = 20;
const NOISE = 15;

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

type Slot = { danceId: DanceId; danceKey: string; pos: Position };
const sk = (danceId: DanceId, pos: string) => `${danceId}|${pos}`;

export function allocateDay(input: AllocInput): AllocResult {
  const seed = input.seed ?? Math.floor(Math.random() * 2 ** 31);
  // Positionen, die nach einer Formationsregel nicht besetzt werden dürfen.
  const disabled = new Set<string>();
  let last: AllocResult | null = null;
  for (let round = 0; round < 6; round++) {
    const res = runOnce(input, seed, disabled);
    const more = structuralFixes(input, res, disabled);
    last = res;
    if (!more) break;
  }
  return last!;
}

/** Prüft Formationsregeln; sperrt bei Bedarf Positionen und verlangt eine neue Runde. */
function structuralFixes(input: AllocInput, res: AllocResult, disabled: Set<string>) {
  let changed = false;
  for (const dance of input.dances) {
    const f = FORMATIONS[dance.key];
    if (!f) continue;
    const mine = res.assignments.filter((a) => a.danceId === dance.id);
    const filled = new Set(mine.map((a) => a.position));
    const lockedPos = new Set(mine.filter((a) => a.locked).map((a) => a.position));

    if (dance.key === "exerzieren") {
      const mid = f.positions.filter((p) => p.block === "Mitte");
      const n = mid.filter((p) => filled.has(p.key)).length;
      const anyLocked = mid.some((p) => lockedPos.has(p.key));
      if (n > 0 && n < mid.length && !anyLocked) {
        mid.forEach((p) => disabled.add(sk(dance.id, p.key)));
        changed = true;
      }
    }

    if (dance.key === "garde") {
      const byFill = (role: string) => f.positions.filter((p) => p.role === role).sort((a, b) => a.fill - b.fill);
      const quer = byFill("quer");
      const seite = byFill("seite");
      const q = quer.filter((p) => filled.has(p.key)).length;
      const s = seite.filter((p) => filled.has(p.key)).length;
      if (q !== s) {
        const cap = Math.min(q, s);
        for (const list of [quer, seite])
          list.slice(cap).forEach((p) => {
            if (!lockedPos.has(p.key) && !disabled.has(sk(dance.id, p.key))) {
              disabled.add(sk(dance.id, p.key));
              changed = true;
            }
          });
      }
    }
  }
  return changed;
}

function runOnce(input: AllocInput, seed: number, disabled: Set<string>): AllocResult {
  const rand = rng(seed);
  const defaultMax = input.defaultMaxPerDay ?? 2;
  const warnings: string[] = [];
  const dancers = new Map(input.dancers.map((d) => [d.id, d]));
  const eligible = new Map(input.dancers.map((d) => [d.id, new Set(d.eligible)]));
  const present = input.present.filter((id) => dancers.has(id));

  const conflicts = new Set<string>();
  for (const [a, b] of input.conflicts ?? []) {
    conflicts.add(`${a}-${b}`);
    conflicts.add(`${b}-${a}`);
  }

  const slots: Slot[] = input.dances.flatMap((d) =>
    (FORMATIONS[d.key]?.positions ?? []).map((pos) => ({ danceId: d.id, danceKey: d.key, pos })),
  );

  /* ---------- Zustand ---------- */
  const taken = new Map<string, AllocAssignment>(); // Slot -> Eintrag
  const inDance = new Map<DanceId, Set<DancerId>>();
  const dances = new Map<DancerId, Set<DanceId>>();
  const add = (a: AllocAssignment) => {
    taken.set(sk(a.danceId, a.position), a);
    if (!inDance.has(a.danceId)) inDance.set(a.danceId, new Set());
    inDance.get(a.danceId)!.add(a.dancerId);
    if (!dances.has(a.dancerId)) dances.set(a.dancerId, new Set());
    dances.get(a.dancerId)!.add(a.danceId);
  };
  const remove = (a: AllocAssignment) => {
    taken.delete(sk(a.danceId, a.position));
    inDance.get(a.danceId)?.delete(a.dancerId);
    dances.get(a.dancerId)?.delete(a.danceId);
  };
  const load = (id: DancerId) => dances.get(id)?.size ?? 0;
  const maxFor = (id: DancerId) => dancers.get(id)?.maxPerDay ?? defaultMax;

  /** Darf diese Person diese Position grundsätzlich tanzen? */
  const fits = (id: DancerId, s: Slot) => {
    const d = dancers.get(id);
    if (!d) return false;
    if (!eligible.get(id)?.has(s.danceId)) return false;
    if (!d.group || !(input.rules[s.danceKey]?.[s.pos.role] ?? []).includes(d.group)) return false;
    if (s.pos.tiefschritt && !d.tiefschritt) return false;
    return true;
  };
  /** … und ist sie im aktuellen Zustand noch frei dafür? */
  const feasible = (id: DancerId, s: Slot) => {
    if (!fits(id, s)) return false;
    if (inDance.get(s.danceId)?.has(id)) return false;
    const mine = dances.get(id);
    if (mine) {
      if (mine.size >= maxFor(id)) return false;
      for (const other of mine) if (conflicts.has(`${s.danceId}-${other}`)) return false;
    }
    return true;
  };

  /* ---------- 1. Gesperrte Einträge übernehmen ---------- */
  const presentSet = new Set(present);
  for (const a of input.existing ?? []) {
    if (!a.locked) continue;
    const s = slots.find((x) => x.danceId === a.danceId && x.pos.key === a.position);
    if (!s || taken.has(sk(a.danceId, a.position)) || inDance.get(a.danceId)?.has(a.dancerId)) continue;
    if (!presentSet.has(a.dancerId)) continue; // nicht (mehr) anwesend
    if (!fits(a.dancerId, s)) warnings.push(`Manueller Eintrag passt nicht zu den Regeln: ${a.dancerId} / ${s.danceKey} ${s.pos.label}`);
    add({ ...a, locked: true });
  }

  /* ---------- 2. Gierige Vergabe ---------- */
  const seasonRate = (id: DancerId) => {
    const d = dancers.get(id)!;
    return (d.seasonAssignments ?? 0) / Math.max(1, d.seasonDaysPresent ?? 0);
  };
  const maxSeasonRate = Math.max(1e-9, ...input.dancers.map((d) => seasonRate(d.id)));
  const cost = (id: DancerId) => W_DAY * load(id) + (W_SEASON * seasonRate(id)) / maxSeasonRate + NOISE * rand();

  const open = new Set(
    slots.filter((s) => !taken.has(sk(s.danceId, s.pos.key)) && !disabled.has(sk(s.danceId, s.pos.key))),
  );
  const pool = (s: Slot) => present.filter((id) => feasible(id, s));

  while (open.size) {
    let best: { s: Slot; n: number; tie: number } | null = null;
    for (const s of open) {
      const n = pool(s).length;
      const tie = rand();
      const better =
        !best ||
        s.pos.prio < best.s.pos.prio ||
        (s.pos.prio === best.s.pos.prio && (n < best.n || (n === best.n && tie < best.tie)));
      if (better) best = { s, n, tie };
    }
    const s = best!.s;
    open.delete(s);
    const cands = pool(s);
    if (!cands.length) continue;
    let pick = cands[0];
    let pickCost = Infinity;
    for (const id of cands) {
      const c = cost(id);
      if (c < pickCost) [pick, pickCost] = [id, c];
    }
    add({ danceId: s.danceId, dancerId: pick, position: s.pos.key, locked: false });
  }

  /* ---------- 3. Nachbessern: Einsätze von Viel- zu Wenigtänzern verschieben ---------- */
  for (let iter = 0; iter < 500; iter++) {
    let improved = false;
    const movable = [...taken.values()].filter((a) => !a.locked);
    movable.sort((x, y) => load(y.dancerId) - load(x.dancerId) || rand() - 0.5);
    for (const a of movable) {
      const s = slots.find((x) => x.danceId === a.danceId && x.pos.key === a.position)!;
      const from = a.dancerId;
      let bestTo: DancerId | null = null;
      for (const to of present) {
        if (to === from || !feasible(to, s)) continue;
        if (load(to) + 1 < load(from) && (!bestTo || load(to) < load(bestTo))) bestTo = to;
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

  /* ---------- 4. Innerhalb jeder Rolle in fester Reihenfolge aufrücken ---------- */
  for (const dance of input.dances) {
    const f = FORMATIONS[dance.key];
    if (!f) continue;
    for (const role of f.roles) {
      const positions = f.positions
        .filter((p) => p.role === role.key && !disabled.has(sk(dance.id, p.key)))
        .sort((a, b) => a.fill - b.fill);
      const free = positions.filter((p) => !taken.get(sk(dance.id, p.key))?.locked);
      const people = free.map((p) => taken.get(sk(dance.id, p.key))).filter((a): a is AllocAssignment => !!a && !a.locked);
      if (!people.length) continue;
      people.forEach(remove);
      const ids = people.map((p) => p.dancerId);
      const capable = (id: DancerId) => !!dancers.get(id)?.tiefschritt;
      const place = (p: Position, id: DancerId) => {
        add({ danceId: dance.id, dancerId: id, position: p.key, locked: false });
        ids.splice(ids.indexOf(id), 1);
      };
      // Die vordersten Positionen bekommen so viele Personen, wie da sind.
      const used = free.slice(0, ids.length);
      // Tiefschritt-Positionen zuerst mit fähigen Tänzern besetzen …
      for (const p of used.filter((p) => p.tiefschritt)) {
        const id = ids.find(capable);
        if (id) place(p, id);
      }
      // … dann die übrigen, wer Tiefschritte kann, möglichst zuletzt.
      ids.sort((a, b) => Number(capable(a)) - Number(capable(b)));
      for (const p of free) {
        if (!ids.length) break;
        if (taken.has(sk(dance.id, p.key)) || p.tiefschritt) continue;
        place(p, ids[0]);
      }
      // Rest (nur möglich, wenn eine Tiefschritt-Position frei blieb): dorthin, wo es passt.
      for (const p of free) {
        if (!ids.length) break;
        if (taken.has(sk(dance.id, p.key))) continue;
        const id = ids.find((x) => !p.tiefschritt || capable(x));
        if (id) place(p, id);
      }
    }
  }

  /* ---------- 5. Fehlbestände: unbesetzte Pflichtpositionen ---------- */
  const shortages: AllocShortage[] = [];
  for (const dance of input.dances) {
    const missing = (FORMATIONS[dance.key]?.positions ?? []).filter(
      (p) => p.prio === 0 && !disabled.has(sk(dance.id, p.key)) && !taken.has(sk(dance.id, p.key)),
    );
    if (missing.length) shortages.push({ danceId: dance.id, missing: missing.length, positions: missing.map((p) => p.label) });
  }

  const dayLoad: Record<DancerId, number> = {};
  for (const a of taken.values()) dayLoad[a.dancerId] = (dayLoad[a.dancerId] ?? 0) + 1;
  return { assignments: [...taken.values()], shortages, dayLoad, seed, warnings };
}
