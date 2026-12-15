/**
 * Handynummern einheitlich speichern (+49…), damit „0170 123 45 67“, „+49 170 1234567“
 * und „0049170…“ dieselbe Nummer sind.
 */
export function normalizePhone(input: string): string | null {
  let s = input.trim().replace(/[\s()./\-]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = "+" + s.slice(2);
  else if (s.startsWith("0")) s = "+49" + s.slice(1);
  else if (!s.startsWith("+")) s = "+" + s;
  if (!/^\+[1-9]\d{6,14}$/.test(s)) return null;
  return s;
}

/** Lesbare Darstellung, z. B. „+49 170 1234567“. */
export function formatPhone(p: string | null | undefined) {
  if (!p) return "";
  const m = p.match(/^\+49(1\d{2})(\d+)$/);
  if (m) return `+49 ${m[1]} ${m[2]}`;
  return p.replace(/^(\+\d{2})(\d{3})(\d+)$/, "$1 $2 $3");
}
