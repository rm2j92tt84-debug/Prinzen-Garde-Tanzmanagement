/**
 * Abgleich erkannter Namen (Foto, Excel, eingefügter Text) mit der Tänzer-Datenbank.
 * Grundsatz: Es wird nie etwas erfunden. Unklare Treffer werden markiert und
 * müssen vom Admin bestätigt werden.
 */

export type NameCandidate = { id: string; firstName: string; lastName: string };

export type MatchStatus = "sicher" | "unsicher" | "unbekannt" | "doppelt";

export type NameMatch = {
  input: string;
  status: MatchStatus;
  dancerId: string | null;
  /** Mögliche Treffer bei "unsicher" (beste zuerst). */
  suggestions: { id: string; score: number }[];
};

export function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // é → e usw.
    .replace(/[^a-z\s-]/g, " ")
    .replace(/[\s-]+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const similarity = (a: string, b: string) =>
  a === b ? 1 : 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);

/** Ähnlichkeit 0..1; berücksichtigt "Vorname Nachname", "Nachname, Vorname" und "Nachname Vorname". */
export function nameScore(raw: string, c: NameCandidate) {
  const commaSwap = raw.includes(",") ? raw.split(",").reverse().join(" ") : raw;
  const input = normalize(commaSwap);
  const first = normalize(c.firstName);
  const last = normalize(c.lastName);
  const variants = [`${first} ${last}`, `${last} ${first}`];
  let best = Math.max(...variants.map((v) => similarity(input, v)));
  // "M. Müller" bzw. nur Nachname mit Initiale
  const parts = input.split(" ");
  if (parts.length === 2 && parts.some((p) => p.length === 1)) {
    const [ini, ln] = parts[0].length === 1 ? parts : [parts[1], parts[0]];
    if (first.startsWith(ini)) best = Math.max(best, similarity(ln, last) * 0.9);
  }
  return best;
}

/** Zerlegt eingefügten Text in einzelne Namenszeilen. */
export function splitNames(text: string) {
  return text
    .split(/\r?\n|;|\t/)
    .map((s) => s.replace(/^\s*\d+[.)]?\s*/, "").replace(/\s*[✓✔x]\s*$/i, "").trim())
    .filter((s) => s.length >= 2);
}

const SURE = 0.92;
const MAYBE = 0.7;

export function matchNames(inputs: string[], candidates: NameCandidate[]): NameMatch[] {
  const used = new Set<string>();
  return inputs.map((input) => {
    const scored = candidates
      .map((c) => ({ id: c.id, score: nameScore(input, c) }))
      .filter((s) => s.score >= MAYBE)
      .sort((a, b) => b.score - a.score);
    const top = scored[0];
    // Sicher nur bei eindeutigem, sehr gutem Treffer.
    const unambiguous = top && (!scored[1] || top.score - scored[1].score > 0.08);
    if (top && top.score >= SURE && unambiguous) {
      if (used.has(top.id))
        return { input, status: "doppelt", dancerId: top.id, suggestions: [] };
      used.add(top.id);
      return { input, status: "sicher", dancerId: top.id, suggestions: [] };
    }
    if (top)
      return { input, status: "unsicher", dancerId: null, suggestions: scored.slice(0, 3) };
    return { input, status: "unbekannt", dancerId: null, suggestions: [] };
  });
}
