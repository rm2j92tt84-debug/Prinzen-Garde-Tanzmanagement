/**
 * Einteilungs-Algorithmus für einen Aufzugstag – vergibt konkrete Positionen
 * in den Startformationen (siehe src/lib/formations.ts).
 *
 * Reine Funktion ohne Datenbankzugriff – dadurch vollständig testbar.
 *
 * Harte Regeln (werden nie verletzt):
 *  - Nur anwesende, aktive Tänzer mit Tanzberechtigung und passendem Korps für die Position.
 *  - Tiefschritt-Positionen nur mit Tiefschritt-Tänzern, Führungspositionen nur mit Tanzerfahrenen.
 *  - Niemand steht zweimal im selben Tanz; Höchstzahl pro Tag; unzulässige Kombinationen.
 *  - Jeder Tanz wird nur in einer erlaubten Besetzung getanzt (z. B. Fußkorpstanz 8/12/16,
 *    Exerzieren 4/8/12, Gardetanz und Regimentstochter immer FK = RK, Korpstanz nur voll).
 *    Reicht es für keine Besetzung, fällt der Tanz aus und wird gemeldet.
 *  - Gesperrte (manuelle) Einträge bleiben unverändert.
 *
 * Vorgehen: alle Tänze starten mit ihrer größten Besetzung. Bleibt etwas offen, wird der Tanz
 * mit den meisten offenen Plätzen eine Stufe verkleinert und neu verteilt – bis alles aufgeht.
 *
 * Weiche Regel: Positionen mit bevorzugten Gruppen (Korpstanz: RS vorne Reiterkorps, KS vorne Dreispitz/Suite)
 * werden möglichst damit besetzt; andere erlaubte Gruppen nur, wenn von der bevorzugten zu wenige da sind.
 *
 * Fairness: gleichmäßige Verteilung am Tag, dann Session-Quote, dann Zufall.
 */
import { FORMATIONS, type Formation, type Group, type PositionRules, type Position, type Variant } from "@/lib/formations";

export type DancerId = string;
export type DanceId = number;

export interface AllocDancer {
  id: DancerId;
  group: Group | null;
  tiefschritt?: boolean;
  erfahren?: boolean;
  /** Tänze, für die der Tänzer berechtigt ist. */
  eligible: DanceId[];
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

/** Sonderregeln, einzeln abschaltbar. */
export interface Special {
  tiefschritt: boolean;
  erfahrenExerzieren: boolean;
  erfahrenGarde: boolean;
}

export interface AllocInput {
  dances: { id: DanceId; key: string }[];
  dancers: AllocDancer[];
  present: DancerId[];
  rules: PositionRules;
  special?: Partial<Special>;
  /** Bestehende Einträge – nur gesperrte bleiben erhalten. */
  existing?: AllocAssignment[];
  /** Bisherige Einteilung: wird möglichst beibehalten (nur Lücken füllen), damit Nachmeldungen nicht alles umwerfen. */
  previous?: { danceId: DanceId; dancerId: DancerId; position: string }[];
  conflicts?: [DanceId, DanceId][];
  /** Höchstzahl Tänze pro Person und Tag; leer = keine Begrenzung. */
  defaultMaxPerDay?: number | null;
  /** Von Hand gewählte Höchstbesetzung je Tanz (z. B. Fußkorpstanz nur 2×6). Kleiner wird es nur, wenn Leute fehlen. */
  maxSizes?: Record<DanceId, number>;
  seed?: number;
}

export interface AllocShortage {
  danceId: DanceId;
  /** Der Tanz konnte in keiner erlaubten Besetzung voll besetzt werden. */
  dropped: boolean;
  missing: number;
  /** Offene Positionen der kleinsten Besetzung. */
  positions: string[];
}

export interface AllocResult {
  assignments: AllocAssignment[];
  shortages: AllocShortage[];
  /** Gewählte Besetzungsgröße je Tanz (0 = fällt aus). */
  sizes: Record<DanceId, number>;
  dayLoad: Record<DancerId, number>;
  seed: number;
  warnings: string[];
}

const W_DAY = 100;
const W_SEASON = 20;
const NOISE = 15;
/** Aufschlag, wenn jemand nicht zur bevorzugten Gruppe einer Position gehört (≈ vier Tänze mehr am Tag). */
const W_PREFER = 400;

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

export const DEFAULT_SPECIAL: Special = { tiefschritt: true, erfahrenExerzieren: true, erfahrenGarde: true };

/** Welche Position braucht in dieser Besetzung Tanzerfahrung? */
export function needsErfahren(danceKey: string, v: Variant | undefined, pos: string, special: Special) {
  if (danceKey === "exerzieren" && !special.erfahrenExerzieren) return false;
  if (danceKey === "garde" && !special.erfahrenGarde) return false;
  return !!v?.erfahren?.includes(pos);
}

type Slot = { danceId: DanceId; danceKey: string; pos: Position; erfahren: boolean };
const sk = (danceId: DanceId, pos: string) => `${danceId}|${pos}`;

export function allocateDay(input: AllocInput): AllocResult {
  const seed = input.seed ?? Math.floor(Math.random() * 2 ** 31);
  const special: Special = { ...DEFAULT_SPECIAL, ...input.special };
  const dances = input.dances.filter((d) => FORMATIONS[d.key]);
  // Index der aktuellen Besetzung je Tanz; = Anzahl Varianten → Tanz fällt aus.
  const level = new Map(dances.map((d) => [d.id, startLevel(d, input.maxSizes)]));
  const minLevel = new Map(level);
  const dropped = new Map<DanceId, string[]>();

  for (let round = 0; round < 60; round++) {
    const res = runOnce(input, seed, special, level);
    // Tänze, deren Besetzung nicht voll ist
    let worst: { id: DanceId; open: string[] } | null = null;
    for (const d of dances) {
      const f = FORMATIONS[d.key];
      const v = f.variants[level.get(d.id)!];
      if (!v) continue;
      const filled = new Set(res.assignments.filter((a) => a.danceId === d.id).map((a) => a.position));
      const open = v.positions.filter((p) => !filled.has(p));
      if (open.length && (!worst || open.length > worst.open.length)) worst = { id: d.id, open };
    }
    if (!worst) return finish(climb(input, seed, special, dances, level, minLevel, res), dances, level, dropped);
    const f = FORMATIONS[dances.find((d) => d.id === worst!.id)!.key];
    const next = level.get(worst.id)! + 1;
    if (next >= f.variants.length) dropped.set(worst.id, worst.open.map((k) => f.positions.find((p) => p.key === k)!.label));
    level.set(worst.id, next);
  }
  // Sicherheitsnetz – sollte nie erreicht werden.
  return finish(runOnce(input, seed, special, level), dances, level, dropped);
}

/** Stufe der größten erlaubten Besetzung, die die Höchstbesetzung nicht überschreitet. */
function startLevel(d: { id: DanceId; key: string }, maxSizes?: Record<DanceId, number>) {
  const max = maxSizes?.[d.id];
  if (!max) return 0;
  const i = FORMATIONS[d.key].variants.findIndex((v) => v.size <= max);
  return i < 0 ? FORMATIONS[d.key].variants.length : i;
}

/** Ist jeder Tanz in seiner aktuellen Besetzung voll? */
function allFull(res: { assignments: AllocAssignment[] }, dances: { id: DanceId; key: string }[], level: Map<DanceId, number>) {
  return dances.every((d) => {
    const v = FORMATIONS[d.key].variants[level.get(d.id)!];
    if (!v) return true;
    const filled = new Set(res.assignments.filter((a) => a.danceId === d.id).map((a) => a.position));
    return v.positions.every((p) => filled.has(p));
  });
}

/**
 * Nach dem Verkleinern wieder hochtasten: Konnte ein Tanz nur wegen der Reihenfolge nicht größer werden
 * (z. B. bei Tageslimit), wird die nächstgrößere Besetzung erneut versucht – so tanzen immer so viele wie möglich.
 */
function climb(
  input: AllocInput,
  seed: number,
  special: Special,
  dances: { id: DanceId; key: string }[],
  level: Map<DanceId, number>,
  minLevel: Map<DanceId, number>,
  best: Omit<AllocResult, "shortages" | "sizes">,
) {
  for (let improved = true, guard = 0; improved && guard < 20; guard++) {
    improved = false;
    for (const d of dances) {
      const cur = level.get(d.id)!;
      if (cur <= (minLevel.get(d.id) ?? 0)) continue;
      const trial = new Map(level).set(d.id, cur - 1);
      for (let k = 0; k < 3; k++) {
        const res = runOnce(input, seed + k * 7919, special, trial);
        if (allFull(res, dances, trial)) {
          level.set(d.id, cur - 1);
          best = res;
          improved = true;
          break;
        }
      }
    }
  }
  return best;
}

function finish(
  res: Omit<AllocResult, "shortages" | "sizes">,
  dances: { id: DanceId; key: string }[],
  level: Map<DanceId, number>,
  dropped: Map<DanceId, string[]>,
): AllocResult {
  const shortages: AllocShortage[] = [...dropped].filter(([danceId]) => !FORMATIONS[dances.find((d) => d.id === danceId)!.key].variants[level.get(danceId)!]).map(([danceId, positions]) => ({
    danceId,
    dropped: true,
    missing: positions.length,
    positions,
  }));
  const sizes = Object.fromEntries(dances.map((d) => [d.id, FORMATIONS[d.key].variants[level.get(d.id)!]?.size ?? 0]));
  return { ...res, shortages, sizes };
}

function runOnce(input: AllocInput, seed: number, special: Special, level: Map<DanceId, number>) {
  const rand = rng(seed);
  const defaultMax = input.defaultMaxPerDay ?? Infinity;
  const warnings: string[] = [];
  const dancers = new Map(input.dancers.map((d) => [d.id, d]));
  const eligible = new Map(input.dancers.map((d) => [d.id, new Set(d.eligible)]));
  const present = input.present.filter((id) => dancers.has(id));
  const presentSet = new Set(present);

  const conflicts = new Set<string>();
  for (const [a, b] of input.conflicts ?? []) {
    conflicts.add(`${a}-${b}`);
    conflicts.add(`${b}-${a}`);
  }

  const formation = new Map<DanceId, Formation>(input.dances.filter((d) => FORMATIONS[d.key]).map((d) => [d.id, FORMATIONS[d.key]]));
  const variantOf = (danceId: DanceId) => formation.get(danceId)?.variants[level.get(danceId) ?? 0];
  const slotFor = (danceId: DanceId, key: string): Slot | undefined => {
    const f = formation.get(danceId);
    const pos = f?.positions.find((p) => p.key === key);
    if (!f || !pos) return undefined;
    return { danceId, danceKey: f.danceKey, pos, erfahren: needsErfahren(f.danceKey, variantOf(danceId), key, special) };
  };

  /* ---------- Zustand ---------- */
  const taken = new Map<string, AllocAssignment>();
  const inDance = new Map<DanceId, Set<DancerId>>();
  const dancesOf = new Map<DancerId, Set<DanceId>>();
  const add = (a: AllocAssignment) => {
    taken.set(sk(a.danceId, a.position), a);
    if (!inDance.has(a.danceId)) inDance.set(a.danceId, new Set());
    inDance.get(a.danceId)!.add(a.dancerId);
    if (!dancesOf.has(a.dancerId)) dancesOf.set(a.dancerId, new Set());
    dancesOf.get(a.dancerId)!.add(a.danceId);
  };
  const remove = (a: AllocAssignment) => {
    taken.delete(sk(a.danceId, a.position));
    inDance.get(a.danceId)?.delete(a.dancerId);
    dancesOf.get(a.dancerId)?.delete(a.danceId);
  };
  const load = (id: DancerId) => dancesOf.get(id)?.size ?? 0;
  const maxFor = (id: DancerId) => dancers.get(id)?.maxPerDay ?? defaultMax ?? Infinity;

  /** Darf diese Person diese Position grundsätzlich tanzen? */
  const fits = (id: DancerId, s: Slot) => {
    const d = dancers.get(id);
    if (!d) return false;
    if (!eligible.get(id)?.has(s.danceId)) return false;
    if (!d.group || !(input.rules[s.danceKey]?.[s.pos.role] ?? []).includes(d.group)) return false;
    if (special.tiefschritt && s.pos.tiefschritt && !d.tiefschritt) return false;
    if (s.erfahren && !d.erfahren) return false;
    return true;
  };
  /** … und ist sie im aktuellen Zustand noch frei dafür? */
  const free = (id: DancerId, danceId: DanceId) => {
    if (inDance.get(danceId)?.has(id)) return false;
    const mine = dancesOf.get(id);
    if (mine) {
      if (mine.size >= maxFor(id)) return false;
      for (const other of mine) if (conflicts.has(`${danceId}-${other}`)) return false;
    }
    return true;
  };
  const feasible = (id: DancerId, s: Slot) => fits(id, s) && free(id, s.danceId);
  /** 1 = gehört nicht zur bevorzugten Gruppe dieser Position. */
  const offPref = (id: DancerId, pos: Position) => {
    const g = dancers.get(id)?.group;
    return pos.prefer?.length && !(g && pos.prefer.includes(g)) ? 1 : 0;
  };

  /* ---------- 1. Gesperrte Einträge übernehmen ---------- */
  for (const a of input.existing ?? []) {
    if (!a.locked) continue;
    const s = slotFor(a.danceId, a.position);
    if (!s || taken.has(sk(a.danceId, a.position)) || inDance.get(a.danceId)?.has(a.dancerId)) continue;
    if (!presentSet.has(a.dancerId)) continue; // nicht (mehr) anwesend
    if (!fits(a.dancerId, s)) warnings.push(`Manueller Eintrag passt nicht zu den Regeln: ${s.danceKey} ${s.pos.label}`);
    add({ ...a, locked: true });
  }

  /* ---------- 2. Gierige Vergabe: knappste Position zuerst ---------- */
  const seasonRate = (id: DancerId) => {
    const d = dancers.get(id)!;
    return (d.seasonAssignments ?? 0) / Math.max(1, d.seasonDaysPresent ?? 0);
  };
  const maxSeasonRate = Math.max(1e-9, ...input.dancers.map((d) => seasonRate(d.id)));
  const prevExact = new Set((input.previous ?? []).map((a) => `${a.danceId}|${a.position}|${a.dancerId}`));
  const prevSlot = new Map((input.previous ?? []).map((a) => [`${a.danceId}|${a.dancerId}`, a.position]));
  const keep = (a: { danceId: DanceId; dancerId: DancerId; position: string }) => prevExact.has(`${a.danceId}|${a.position}|${a.dancerId}`);
  const cost = (id: DancerId, s: Slot) => {
    const d = dancers.get(id)!;
    // Stabilität: wer schon so eingeteilt war, bleibt bevorzugt dort.
    // Hatte die Person einen anderen, noch vorhandenen Platz in diesem Tanz, soll sie dort bleiben statt aufzurücken.
    const ps = prevSlot.get(`${s.danceId}|${id}`);
    const stay = ps === s.pos.key ? -1000 : ps && variantOf(s.danceId)?.positions.includes(ps) ? 300 : ps ? -400 : 0;
    // Wer eine knappe Fähigkeit hat, wird für normale Plätze etwas geschont.
    const spare = (!s.erfahren && d.erfahren ? 8 : 0) + (!s.pos.tiefschritt && d.tiefschritt ? 8 : 0);
    return stay + W_PREFER * offPref(id, s.pos) + W_DAY * load(id) + (W_SEASON * seasonRate(id)) / maxSeasonRate + spare + NOISE * rand();
  };

  const open: Slot[] = [];
  for (const [danceId] of formation) {
    const v = variantOf(danceId);
    for (const key of v?.positions ?? []) if (!taken.has(sk(danceId, key))) open.push(slotFor(danceId, key)!);
  }
  const pool = (s: Slot) => present.filter((id) => feasible(id, s));
  const empty: Slot[] = [];
  while (open.length) {
    let bi = 0;
    let bn = Infinity;
    let bt = 0;
    open.forEach((s, i) => {
      const n = pool(s).length;
      const t = rand();
      if (n < bn || (n === bn && t < bt)) [bi, bn, bt] = [i, n, t];
    });
    const s = open.splice(bi, 1)[0];
    const cands = pool(s);
    if (!cands.length) {
      empty.push(s);
      continue;
    }
    let pick = cands[0];
    let pc = Infinity;
    for (const id of cands) {
      const c = cost(id, s);
      if (c < pc) [pick, pc] = [id, c];
    }
    add({ danceId: s.danceId, dancerId: pick, position: s.pos.key, locked: false });
  }

  /* ---------- 3. Offene Plätze durch Umsetzen füllen ---------- */
  // Jemand aus demselben Tanz rückt auf den offenen Platz, ein Freier übernimmt seinen alten.
  for (const e of empty) {
    if (taken.has(sk(e.danceId, e.pos.key))) continue;
    outer: for (const a of [...taken.values()]) {
      if (a.danceId !== e.danceId || a.locked || !fits(a.dancerId, e)) continue;
      const old = slotFor(a.danceId, a.position)!;
      for (const c of present) {
        if (c === a.dancerId || !feasible(c, old)) continue;
        remove(a);
        add({ ...a, position: e.pos.key });
        add({ danceId: a.danceId, dancerId: c, position: old.pos.key, locked: false });
        break outer;
      }
    }
  }

  /* ---------- 4. Nachbessern: Einsätze von Viel- zu Wenigtänzern verschieben ---------- */
  for (let iter = 0; iter < 500; iter++) {
    let improved = false;
    const movable = [...taken.values()].filter((a) => !a.locked && !keep(a));
    movable.sort((x, y) => load(y.dancerId) - load(x.dancerId) || rand() - 0.5);
    for (const a of movable) {
      const s = slotFor(a.danceId, a.position)!;
      let bestTo: DancerId | null = null;
      for (const to of present) {
        if (to === a.dancerId || !feasible(to, s)) continue;
        if (offPref(to, s.pos) > offPref(a.dancerId, s.pos)) continue; // bevorzugte Gruppe nicht verdrängen
        if (load(to) + 1 < load(a.dancerId) && (!bestTo || load(to) < load(bestTo))) bestTo = to;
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

  /* ---------- 5. Bevorzugte Seiten: innerhalb eines Tanzes Plätze tauschen ---------- */
  // Z. B. Korpstanz: Dreispitz steht vorne auf der Reiterseite, ein Reiter auf der Kommandantenseite → tauschen.
  for (let swapped = true, guard = 0; swapped && guard < 50; guard++) {
    swapped = false;
    const list = [...taken.values()].filter((a) => !a.locked);
    for (const a of list) {
      for (const b of list) {
        if (a === b || a.danceId !== b.danceId) continue;
        const sa = slotFor(a.danceId, a.position)!;
        const sb = slotFor(b.danceId, b.position)!;
        if (!sa.pos.prefer && !sb.pos.prefer) continue;
        const now = offPref(a.dancerId, sa.pos) + offPref(b.dancerId, sb.pos);
        const then = offPref(a.dancerId, sb.pos) + offPref(b.dancerId, sa.pos);
        if (then >= now || !fits(a.dancerId, sb) || !fits(b.dancerId, sa)) continue;
        remove(a);
        remove(b);
        add({ ...a, position: b.position });
        add({ ...b, position: a.position });
        swapped = true;
        break;
      }
      if (swapped) break;
    }
  }

  const dayLoad: Record<DancerId, number> = {};
  for (const a of taken.values()) dayLoad[a.dancerId] = (dayLoad[a.dancerId] ?? 0) + 1;
  return { assignments: [...taken.values()], dayLoad, seed, warnings };
}

/**
 * Warum ist ein Tanz nicht größer besetzt? Prüft für die nächstgrößere Besetzung,
 * welche Gruppe/Fähigkeit unter den Anwesenden fehlt (Zählung, für die Anzeige).
 */
export function explainSize(
  danceKey: string,
  danceId: DanceId,
  currentSize: number,
  dancers: Pick<AllocDancer, "group" | "eligible" | "erfahren" | "tiefschritt">[],
  rules: AllocInput["rules"],
  special: Special,
): { nextSize: number; missing: string[] } | null {
  const f = FORMATIONS[danceKey];
  if (!f) return null;
  const bigger = [...f.variants].reverse().find((v) => v.size > currentSize);
  if (!bigger) return null;
  const missing: string[] = [];
  const able = dancers.filter((d) => d.eligible.includes(danceId) && d.group);
  for (const role of f.roles) {
    const slots = bigger.positions.map((k) => f.positions.find((p) => p.key === k)!).filter((p) => p.role === role.key);
    if (!slots.length) continue;
    const allowed = rules[danceKey]?.[role.key] ?? [];
    const fit = able.filter((d) => allowed.includes(d.group!));
    const groupNames = allowed.map((g) => (g === "fk_goldhelm" ? "Fußkorps" : g === "fk_dreispitz" ? "Dreispitz" : g === "reiterkorps" ? "Reiterkorps" : "Suite")).join("/");
    if (fit.length < slots.length) missing.push(`${groupNames}: ${fit.length} von ${slots.length} anwesend`);
    const lead = slots.filter((p) => needsErfahren(danceKey, bigger, p.key, special)).length;
    const leadFit = fit.filter((d) => d.erfahren).length;
    if (lead && leadFit < lead) missing.push(`Tanzerfahrene ${groupNames}: ${leadFit} von ${lead}`);
    const deep = special.tiefschritt ? slots.filter((p) => p.tiefschritt).length : 0;
    const deepFit = fit.filter((d) => d.tiefschritt).length;
    if (deep && deepFit < deep) missing.push(`Tiefschritte: ${deepFit} von ${deep}`);
  }
  return { nextSize: bigger.size, missing };
}
