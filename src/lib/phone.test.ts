import { it, expect } from "vitest";
import { normalizePhone, formatPhone } from "./phone";

it("Handynummern werden vereinheitlicht", () => {
  for (const v of ["0170 1234567", "+49 170 1234567", "0049-170-1234567", "(0170) 123 45 67", "49170/1234567"]) expect(normalizePhone(v)).toBe("+491701234567");
  expect(normalizePhone("+31 6 12345678")).toBe("+31612345678");
  expect(normalizePhone("abc")).toBeNull();
  expect(normalizePhone("123")).toBeNull();
  expect(formatPhone("+491701234567")).toBe("+49 170 1234567");
});
