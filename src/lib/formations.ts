/**
 * Startformationen der fünf Tänze.
 *
 * Bühnenansicht: oben = hinten (Elferrat), unten = vorne (Zuschauer),
 * links = Reiterseite, rechts = Kommandantenseite.
 * x und y sind Prozentwerte der Bühnenfläche (Mittelpunkt der Position).
 * Positionsnamen beginnen mit der Seite: RS = Reiterseite, KS = Kommandantenseite.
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
  /** x: 0 = Reiterseite (links), 100 = Kommandantenseite (rechts). */
  x: number;
  /** y: 0 = vorne (Zuschauer, oben), 100 = hinten (Elferrat, unten). */
  y: number;
  role: string;
  tiefschritt?: boolean;
  /** Bevorzugte Tanzgruppen (weiche Regel): andere erlaubte Gruppen nur, wenn davon zu wenige da sind. */
  prefer?: Group[];
};

export const SIDES = { RS: "Reiterseite", KS: "Kommandantenseite" } as const;
/** Seitenkürzel aus der x-Position (Mitte = keine Seite). */
const side = (x: number) => (x > 50 ? "KS" : x < 50 ? "RS" : "");

/** Eine erlaubte Besetzung: genau diese Positionen werden getanzt. */
export type Variant = {
  size: number;
  positions: string[];
  /** Positionen, die in dieser Besetzung nur Tanzerfahrene übernehmen. */
  erfahren?: string[];
};

export type Formation = {
  danceKey: string;
  description: string;
  /** Breite einer Position in Prozent der Bühnenbreite. */
  boxWidth: number;
  roles: { key: string; label: string; defaults: Group[] }[];
  positions: Position[];
  /** Erlaubte Besetzungen, größte zuerst. Reicht es für keine, fällt der Tanz aus. */
  variants: Variant[];
  /** Besetzungen, die ein Admin beim Bearbeiten direkt wählen kann (mit Anzeigename). */
  manualSizes?: { size: number; label: string }[];
};

const variant = (positions: string[], erfahren?: string[]): Variant => ({ size: positions.length, positions, erfahren });

/* ---------------- Tanz der Regimentstochter ---------------- */
// 8er-Querreihe, von der Kommandantenseite: FK 1, RK 1, FK 2, RK 2 | Lücke | FK 3, RK 3, FK 4, RK 4.
// Immer gleich viele Fußkorps wie Reiterkorps; verkleinert wird von außen.
const regXs = [94, 83, 72, 61, 39, 28, 17, 6];
const regCenterOut = ["p4", "p5", "p3", "p6", "p2", "p7", "p1", "p8"]; // je Paar ein FK und ein RK
const regimentstochter: Formation = {
  danceKey: "regimentstochter",
  description: "8er-Querreihe, abwechselnd Fußkorps und Reiterkorps, Lücke in der Mitte – immer gleich viele FK wie RK",
  boxWidth: 10,
  roles: [
    { key: "fk", label: "Fußkorps-Plätze (FK 1–4)", defaults: ["fk_goldhelm"] },
    { key: "rk", label: "Reiterkorps-Plätze (RK 1–4)", defaults: ["reiterkorps"] },
  ],
  positions: regXs.map((x, i) => ({
    key: `p${i + 1}`,
    label: `${side(x)} ${i % 2 === 0 ? "FK" : "RK"} ${Math.floor(i / 2) + 1}`,
    x,
    y: 50,
    role: i % 2 === 0 ? "fk" : "rk",
  })),
  variants: [8, 6, 4, 2].map((n) => variant(regCenterOut.slice(0, n))),
  manualSizes: [8, 6, 4].map((n) => ({ size: n, label: `${n} Tänzer` })),
};

/* ---------------- Korpstanz ---------------- */
const korpstanz: Formation = {
  danceKey: "korps",
  description: "Hinten 4 eng zusammen (Fußkorps), vorne je ein Paar außen – RS vorne möglichst Reiterkorps, KS vorne möglichst Dreispitz/Suite – nur in voller Stärke (8)",
  boxWidth: 10.5,
  roles: [
    { key: "hinten", label: "Hintere Reihe (eng zusammen)", defaults: ["fk_goldhelm"] },
    { key: "vorne", label: "Vordere Paare (außen)", defaults: ["suite", "reiterkorps", "fk_dreispitz"] },
  ],
  positions: [
    ...[67, 56, 44, 33].map((x, i) => ({ key: `h${i + 1}`, label: `${side(x)} hinten ${i + 1}`, x, y: 70, role: "hinten" })),
    // Vorne: Reiterseite bevorzugt Reiterkorps, Kommandantenseite bevorzugt Dreispitz und Corps à la Suite.
    ...[94, 83, 17, 6].map((x, i) => ({
      key: `v${i + 1}`,
      label: `${side(x)} vorne ${i + 1}`,
      x,
      y: 30,
      role: "vorne",
      prefer: (x > 50 ? ["fk_dreispitz", "suite"] : ["reiterkorps"]) as Group[],
    })),
  ],
  variants: [variant(["h1", "h2", "h3", "h4", "v1", "v2", "v3", "v4"])],
};

/* ---------------- Fußkorpstanz ---------------- */
// Zwei gespiegelte Blöcke (links/rechts), je 2 Spalten. Nur ganze Reihen: 8, 12 oder 16.
const fkCols = [
  { x: 84, side: "K", outer: true },
  { x: 68, side: "K", outer: false },
  { x: 32, side: "R", outer: false },
  { x: 16, side: "R", outer: true },
];
const fkRowsY = [16, 38, 60, 82]; // Reihe 1 = vorne
const fkKey = (r: number, c: (typeof fkCols)[number]) => `r${r + 1}${c.side}${c.outer ? "a" : "i"}`;
const fkRows = (n: number) => fkRowsY.slice(0, n).flatMap((_, r) => fkCols.map((c) => fkKey(r, c)));
const fusskorps: Formation = {
  danceKey: "fusskorps",
  description: "Zwei gespiegelte Blöcke, nur ganze Reihen: 8, 12 oder 16 – vorne immer besetzt",
  boxWidth: 14,
  roles: [{ key: "fk", label: "Alle Positionen", defaults: ["fk_goldhelm"] }],
  positions: fkRowsY.flatMap((y, r) =>
    fkCols.map((c) => ({
      key: fkKey(r, c),
      label: `${c.side}S ${r + 1}. Reihe ${c.outer ? "außen" : "innen"}`,
      x: c.x,
      y,
      role: "fk",
      tiefschritt: r === 1 && c.outer,
    })),
  ),
  variants: [4, 3, 2].map((rows) => variant(fkRows(rows))),
  manualSizes: [16, 12, 8].map((n) => ({ size: n, label: `2×${n / 2}` })),
};

/* ---------------- Gardetanz ---------------- */
// Hinten quer 2, 4, 6 oder 8 (Reiterkorps), an den Seiten zusammen genauso viele (Fußkorps, je Seite die Hälfte).
// Quer wird von der Mitte aus besetzt, die Seiten von hinten nach vorne.
// Die Plätze ganz vorne und ganz hinten jeder Seite führen (Tanzerfahrene).
const querXs = [85, 75, 65, 55, 45, 35, 25, 15];
const querCenterOut = [3, 4, 2, 5, 1, 6, 0, 7].map((i) => `q${i + 1}`);
const sideYs = [80, 62, 44, 26]; // von hinten nach vorne
const ends = (keys: string[]) => (keys.length ? [...new Set([keys[0], keys[keys.length - 1]])] : []);
const gardetanz: Formation = {
  danceKey: "garde",
  description: "Nach vorne geöffnetes U: hinten quer Reiterkorps, an den Seiten genauso viele Fußkorps – nur 2+2, 4+4, 6+6 oder 8+8",
  boxWidth: 9.6,
  roles: [
    { key: "quer", label: "Hintere Querreihe (bis 8)", defaults: ["reiterkorps"] },
    { key: "seite", label: "Seiten (je bis 4)", defaults: ["fk_goldhelm"] },
  ],
  positions: [
    ...querXs.map((x, i) => ({ key: `q${i + 1}`, label: `${side(x)} quer ${i + 1}`, x, y: 92, role: "quer" })),
    ...sideYs.map((y, r) => ({ key: `k${r + 1}`, label: `KS Seite ${r + 1}`, x: 94.5, y, role: "seite" })),
    ...sideYs.map((y, r) => ({ key: `s${r + 1}`, label: `RS Seite ${r + 5}`, x: 5.5, y, role: "seite" })),
  ],
  variants: [8, 6, 4, 2].map((n) => {
    const right = Array.from({ length: Math.ceil(n / 2) }, (_, i) => `k${i + 1}`);
    const left = Array.from({ length: Math.floor(n / 2) }, (_, i) => `s${i + 1}`);
    return variant([...querCenterOut.slice(0, n), ...right, ...left], [...ends(right), ...ends(left)]);
  }),
};

/* ---------------- Exerzieren ---------------- */
// Drei Blöcke à 2 × 2, nur ganze Blöcke: 12 (alle), 8 (ohne Mitte) oder 4 (nur Mitte).
// Die vordere Reihe jedes Blocks tanzen Tanzerfahrene.
const exBlocks = [
  { name: "A", side: "KS", xs: [90, 77] }, // Kommandantenseite
  { name: "B", side: "Mitte", xs: [56.5, 43.5] },
  { name: "C", side: "RS", xs: [23, 10] }, // Reiterseite
];
const exKeys = (b: string) => [1, 2, 3, 4].map((n) => `${b.toLowerCase()}${n}`);
const exFront = (blocks: string[]) => blocks.flatMap((b) => [`${b.toLowerCase()}1`, `${b.toLowerCase()}2`]);
const exerzieren: Formation = {
  danceKey: "exerzieren",
  description: "3 Blöcke à 4 – nur ganze Blöcke: 12, 8 (ohne Mitte) oder 4 (nur Mitte)",
  boxWidth: 12,
  roles: [{ key: "fk", label: "Alle Positionen", defaults: ["fk_goldhelm"] }],
  positions: exBlocks.flatMap((b) =>
    [36, 62].flatMap((y, r) =>
      b.xs.map((x, c) => ({ key: `${b.name.toLowerCase()}${r * 2 + c + 1}`, label: `${b.side} Block ${b.name}${r * 2 + c + 1}`, x, y, role: "fk" })),
    ),
  ),
  variants: [
    variant([...exKeys("A"), ...exKeys("B"), ...exKeys("C")], exFront(["A", "B", "C"])),
    variant([...exKeys("A"), ...exKeys("C")], exFront(["A", "C"])),
    variant(exKeys("B"), exFront(["B"])),
  ],
  manualSizes: [
    { size: 12, label: "3 Blöcke" },
    { size: 8, label: "2 Blöcke" },
    { size: 4, label: "1 Block" },
  ],
};

/** Welche Besetzung liegt vor? Die kleinste Variante, die alle besetzten Positionen enthält. */
export function activeVariant(f: Formation, filled: Set<string>): Variant | undefined {
  if (!filled.size) return undefined;
  return [...f.variants].reverse().find((v) => [...filled].every((k) => v.positions.includes(k)));
}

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
