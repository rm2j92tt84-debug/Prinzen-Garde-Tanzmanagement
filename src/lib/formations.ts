/**
 * Startformationen der fünf Tänze.
 *
 * Bühnenansicht: oben = hinten (Elferrat), unten = vorne (Zuschauer),
 * links = Reiterseite, rechts = Kommandantenseite.
 * x und y sind Prozentwerte der Bühnenfläche (Mittelpunkt der Position).
 *
 * Jede Position gehört zu einer "Rolle" (z. B. "hintere Reihe"). Welche Korps
 * eine Rolle tanzen dürfen, steht in den Regeln (Standard unten, änderbar).
 */

export const GROUPS = {
  fk_goldhelm: "Fußkorps Goldhelm",
  fk_dreispitz: "Fußkorps Dreispitz",
  reiterkorps: "Reiterkorps",
  suite: "Corps à la Suite",
} as const;
export type Group = keyof typeof GROUPS;
export const GROUP_KEYS = Object.keys(GROUPS) as Group[];

/** Korps-Zugehörigkeit (Fußkorps unterschieden nach Goldhelm und Dreispitz). */
export const KORPS = {
  fk_goldhelm: "Fußkorps · Goldhelm",
  fk_dreispitz: "Fußkorps · Dreispitz",
  reiterkorps: "Reiterkorps",
  reservekorps: "Reservekorps",
  suite: "Corps à la Suite",
} as const;
export type Korps = keyof typeof KORPS;
export const KORPS_KEYS = Object.keys(KORPS) as Korps[];

/** Tanzgruppe, mit der jemand eingeteilt wird: Abweichung ("tanzt als") oder aus dem Korps. */
export function effectiveGroup(korps: string | null | undefined, dancesAs: string | null | undefined): Group | null {
  if (dancesAs === "none") return null;
  if (dancesAs && dancesAs in GROUPS) return dancesAs as Group;
  if (korps && korps in GROUPS) return korps as Group;
  return null; // Reservekorps oder unbekannt: tanzt standardmäßig nicht
}

export type Position = {
  key: string;
  /** Kurzbezeichnung auf der Bühne. */
  label: string;
  x: number;
  y: number;
  role: string;
  /** 0 = muss besetzt sein, 1/2 = wird nur besetzt, wenn genug Tänzer da sind. */
  prio: 0 | 1 | 2;
  /** Reihenfolge, in der Positionen einer Rolle aufgefüllt werden. */
  fill: number;
  block?: string;
  tiefschritt?: boolean;
};

export type Formation = {
  danceKey: string;
  description: string;
  /** Breite einer Position in Prozent der Bühnenbreite. */
  boxWidth: number;
  roles: { key: string; label: string; defaults: Group[] }[];
  positions: Position[];
};

/* ---------------- Tanz der Regimentstochter ---------------- */
const regXs = [94, 83, 72, 61, 39, 28, 17, 6];
const regimentstochter: Formation = {
  danceKey: "regimentstochter",
  description: "8er-Querreihe, abwechselnd Fußkorps und Reiterkorps, Lücke in der Mitte",
  boxWidth: 10,
  roles: [
    { key: "fk", label: "Fußkorps-Plätze (FK 1–4)", defaults: ["fk_goldhelm"] },
    { key: "rk", label: "Reiterkorps-Plätze (RK 1–4)", defaults: ["reiterkorps"] },
  ],
  positions: regXs.map((x, i) => ({
    key: `p${i + 1}`,
    label: `${i % 2 === 0 ? "FK" : "RK"} ${Math.floor(i / 2) + 1}`,
    x,
    y: 50,
    role: i % 2 === 0 ? "fk" : "rk",
    prio: 0,
    fill: i,
  })),
};

/* ---------------- Korpstanz ---------------- */
const korpstanz: Formation = {
  danceKey: "korps",
  description: "Hinten 4 eng zusammen (Fußkorps), vorne je ein Paar außen – nach vorne geöffnetes V",
  boxWidth: 10.5,
  roles: [
    { key: "hinten", label: "Hintere Reihe (eng zusammen)", defaults: ["fk_goldhelm"] },
    { key: "vorne", label: "Vordere Paare (außen)", defaults: ["suite", "reiterkorps", "fk_dreispitz"] },
  ],
  positions: [
    ...[67, 56, 44, 33].map((x, i) => ({ key: `h${i + 1}`, label: `Hinten ${i + 1}`, x, y: 30, role: "hinten", prio: 0 as const, fill: i })),
    ...[94, 83, 17, 6].map((x, i) => ({ key: `v${i + 1}`, label: `Vorne ${i + 1}`, x, y: 70, role: "vorne", prio: 0 as const, fill: i })),
  ],
};

/* ---------------- Fußkorpstanz ---------------- */
// Zwei Blöcke (Kommandantenseite rechts, Reiterseite links), je 2 Spalten, 4 Reihen.
// Reihe 1 = vorne. Aufgefüllt wird von vorne nach hinten.
const fkCols = [
  { x: 84, side: "K", outer: true },
  { x: 16, side: "R", outer: true },
  { x: 68, side: "K", outer: false },
  { x: 32, side: "R", outer: false },
];
const fkRowsY = [84, 62, 40, 18];
const fusskorps: Formation = {
  danceKey: "fusskorps",
  description: "Block Kommandantenseite und Block Reiterseite, je 2 × 4 – vorne wird immer zuerst besetzt",
  boxWidth: 14,
  roles: [{ key: "fk", label: "Alle Positionen", defaults: ["fk_goldhelm"] }],
  positions: fkRowsY.flatMap((y, r) =>
    fkCols.map((c, i) => ({
      key: `r${r + 1}${c.side}${c.outer ? "a" : "i"}`,
      label: `${r + 1}. Reihe ${c.outer ? "außen" : "innen"}`,
      x: c.x,
      y,
      role: "fk",
      prio: (r < 2 ? 0 : r === 2 ? 1 : 2) as 0 | 1 | 2,
      fill: r * 4 + i,
      block: c.side === "K" ? "Kommandantenseite" : "Reiterseite",
      tiefschritt: r === 1 && c.outer,
    })),
  ),
};

/* ---------------- Gardetanz ---------------- */
// Hinten quer bis zu 8 (Reiterkorps), an den Seiten je bis zu 4 (Fußkorps).
// Anzahl quer = Anzahl Seiten. Quer wird von der Mitte nach außen aufgefüllt.
const querXs = [85, 75, 65, 55, 45, 35, 25, 15];
const querFill = [3, 4, 2, 5, 1, 6, 0, 7]; // Index in querXs, Mitte zuerst
const gardetanz: Formation = {
  danceKey: "garde",
  description: "Nach vorne geöffnetes U: hinten quer bis zu 8, an den Seiten je bis zu 4 – quer und Seiten gleich viele",
  boxWidth: 9.2,
  roles: [
    { key: "quer", label: "Hintere Querreihe (bis 8)", defaults: ["reiterkorps"] },
    { key: "seite", label: "Seiten (je bis 4)", defaults: ["fk_goldhelm"] },
  ],
  positions: [
    ...querXs.map((x, i) => ({
      key: `q${i + 1}`,
      label: `Quer ${i + 1}`,
      x,
      y: 16,
      role: "quer",
      prio: 1 as const,
      fill: querFill.indexOf(i),
    })),
    ...[0, 1, 2, 3].flatMap((r) => [
      { key: `k${r + 1}`, label: `Kdt. ${r + 1}`, x: 94.5, y: 36 + r * 17, role: "seite", prio: 1 as const, fill: r * 2 },
      { key: `s${r + 1}`, label: `Reiter ${r + 1}`, x: 5.5, y: 36 + r * 17, role: "seite", prio: 1 as const, fill: r * 2 + 1 },
    ]),
  ],
};

/* ---------------- Exerzieren ---------------- */
// Drei Blöcke à 2 × 2, nur Fußkorps. Reicht es nicht für alle 12, entfällt der mittlere Block.
const exBlocks = [
  { name: "Kommandant", xs: [90, 77], prio: 0 as const },
  { name: "Reiter", xs: [10, 23], prio: 0 as const },
  { name: "Mitte", xs: [56.5, 43.5], prio: 1 as const },
];
const exerzieren: Formation = {
  danceKey: "exerzieren",
  description: "3 Blöcke à 4 (Kommandantenseite, Mitte, Reiterseite) – bei zu wenigen entfällt der mittlere Block",
  boxWidth: 12,
  roles: [{ key: "fk", label: "Alle Positionen", defaults: ["fk_goldhelm"] }],
  positions: exBlocks.flatMap((b, bi) =>
    [38, 64].flatMap((y, r) =>
      b.xs.map((x, c) => ({
        key: `${b.name.toLowerCase()}${r * 2 + c + 1}`,
        label: `${b.name} ${r * 2 + c + 1}`,
        x,
        y,
        role: "fk",
        prio: b.prio,
        fill: bi * 4 + r * 2 + c,
        block: b.name,
      })),
    ),
  ),
};

export const FORMATIONS: Record<string, Formation> = Object.fromEntries(
  [regimentstochter, korpstanz, fusskorps, gardetanz, exerzieren].map((f) => [f.danceKey, f]),
);

export type PositionRules = Record<string, Record<string, Group[]>>;

export function defaultRules(): PositionRules {
  return Object.fromEntries(
    Object.values(FORMATIONS).map((f) => [f.danceKey, Object.fromEntries(f.roles.map((r) => [r.key, [...r.defaults]]))]),
  );
}

/** Gespeicherte Regeln mit den Standards ergänzen (neue Rollen, fehlende Einträge). */
export function mergeRules(saved: unknown): PositionRules {
  const out = defaultRules();
  if (saved && typeof saved === "object")
    for (const [dance, roles] of Object.entries(saved as Record<string, Record<string, unknown>>))
      for (const [role, groups] of Object.entries(roles ?? {}))
        if (out[dance]?.[role] && Array.isArray(groups))
          out[dance][role] = groups.filter((g): g is Group => typeof g === "string" && g in GROUPS);
  return out;
}

/** Tänze, die eine Tanzgruppe laut Regeln überhaupt tanzen kann. */
export function dancesForGroup(group: Group | null, rules: PositionRules): string[] {
  if (!group) return [];
  return Object.entries(rules)
    .filter(([, roles]) => Object.values(roles).some((gs) => gs.includes(group)))
    .map(([dance]) => dance);
}

export function positionOf(danceKey: string, key: string | null | undefined) {
  return key ? FORMATIONS[danceKey]?.positions.find((p) => p.key === key) : undefined;
}

/** Je Tanzgruppe die IDs der Tänze, die sie laut Regeln tanzen kann (Vorauswahl im Formular). */
export function allowedByGroup(rules: PositionRules, dances: { id: number; key: string }[]) {
  return Object.fromEntries(
    GROUP_KEYS.map((g) => [g, dances.filter((d) => dancesForGroup(g, rules).includes(d.key)).map((d) => d.id)]),
  ) as Record<Group, number[]>;
}
