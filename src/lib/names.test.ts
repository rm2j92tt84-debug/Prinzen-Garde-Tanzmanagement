import { describe, it, expect } from "vitest";
import { matchNames, splitNames } from "./names";

const db = [
  { id: "1", firstName: "Jörg", lastName: "Müller" },
  { id: "2", firstName: "Jonas", lastName: "Schmitz" },
  { id: "3", firstName: "Jan", lastName: "Schmitz" },
  { id: "4", firstName: "Felix", lastName: "Wagner" },
];

describe("matchNames", () => {
  it("erkennt exakte Namen in verschiedenen Schreibweisen", () => {
    const r = matchNames(["Jörg Müller", "Mueller, Joerg", "Wagner Felix"], db);
    expect(r[0]).toMatchObject({ status: "sicher", dancerId: "1" });
    expect(r[1].status).toBe("doppelt");
    expect(r[2]).toMatchObject({ status: "sicher", dancerId: "4" });
  });

  it("markiert Tippfehler als unsicher statt sie still zu übernehmen", () => {
    const [r] = matchNames(["Felx Wagnr"], db);
    expect(r.status).toBe("unsicher");
    expect(r.suggestions[0].id).toBe("4");
  });

  it("markiert mehrdeutige Namen als unsicher", () => {
    const [r] = matchNames(["J. Schmitz"], db);
    expect(r.status).toBe("unsicher");
    expect(r.suggestions.map((s) => s.id).sort()).toEqual(["2", "3"]);
  });

  it("erfindet keine Namen", () => {
    const [r] = matchNames(["Hans Peter Unbekannt"], db);
    expect(r).toMatchObject({ status: "unbekannt", dancerId: null });
  });

  it("zerlegt Listen mit Nummerierung und Haken", () => {
    expect(splitNames("1. Jörg Müller ✓\n2) Felix Wagner\n\n")).toEqual(["Jörg Müller", "Felix Wagner"]);
  });
});
