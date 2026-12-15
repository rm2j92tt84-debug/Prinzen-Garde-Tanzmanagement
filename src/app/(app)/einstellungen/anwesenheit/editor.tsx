"use client";
import { useMemo, useState, useTransition } from "react";
import type { NameMatch } from "@/lib/names";
import { Badge, Button, Card, CardHeader, inputClass, cn } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";

type D = { id: string; firstName: string; lastName: string; role: string | null };

export function AttendanceEditor({
  dancers,
  initial,
  save,
  match,
  hasExisting,
}: {
  dancers: D[];
  initial: string[];
  hasExisting: boolean;
  save: (f: FormData) => Promise<void>;
  match: (text: string) => Promise<NameMatch[]>;
}) {
  const [present, setPresent] = useState(new Set(initial));
  const [filter, setFilter] = useState("");
  const [text, setText] = useState("");
  const [results, setResults] = useState<NameMatch[] | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(dancers.map((d) => [d.id, d])), [dancers]);
  const name = (id: string) => {
    const d = byId.get(id);
    return d ? `${d.firstName} ${d.lastName}` : id;
  };

  const toggle = (id: string, on?: boolean) =>
    setPresent((s) => {
      const n = new Set(s);
      if (on ?? !n.has(id)) n.add(id);
      else n.delete(id);
      return n;
    });

  const runMatch = () =>
    start(async () => {
      const r = await match(text);
      setResults(r);
      // Nur eindeutige Treffer automatisch übernehmen
      setPresent((s) => {
        const n = new Set(s);
        r.filter((x) => x.status === "sicher" && x.dancerId).forEach((x) => n.add(x.dancerId!));
        return n;
      });
    });

  const visible = dancers.filter((d) => `${d.firstName} ${d.lastName} ${d.role ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const groups = [...new Set(visible.map((d) => d.role ?? "Ohne Korps"))].sort();
  const unresolved = results?.filter((r) => r.status === "unsicher" || r.status === "unbekannt").length ?? 0;

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-2">
        <CardHeader title="Liste importieren" sub="Namen einfügen – z. B. aus Excel kopiert oder abgetippt." />
        <div className="space-y-3 p-5">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            className={inputClass}
            placeholder={"Max Becker\nHoffmann, Tim\nJ. Schmitz\n…"}
          />
          <Button type="button" variant="secondary" onClick={runMatch} disabled={!text.trim() || pending} className="w-full">
            {pending ? "Gleiche ab …" : "Namen abgleichen"}
          </Button>
          <p className="text-xs text-muted">
            Eindeutige Treffer werden angehakt. Unklare oder unbekannte Namen werden nur markiert – sie werden nie automatisch übernommen.
            Tipp: Spalte in Excel markieren, kopieren und hier einfügen.
          </p>
          {results && (
            <div className="space-y-2 border-t border-beige-200 pt-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge tone="green">{results.filter((r) => r.status === "sicher").length} erkannt</Badge>
                {unresolved > 0 && <Badge tone="amber">{unresolved} prüfen</Badge>}
                {results.some((r) => r.status === "doppelt") && <Badge>{results.filter((r) => r.status === "doppelt").length} doppelt</Badge>}
              </div>
              <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
                {results.map((r, i) => (
                  <li key={i} className={cn("rounded-md border px-2 py-1.5", r.status === "sicher" ? "border-emerald-200 bg-emerald-50" : r.status === "doppelt" ? "border-beige-200 bg-beige-50" : "border-amber-200 bg-amber-50")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">„{r.input}“</span>
                      <span className="text-xs text-muted">
                        {r.status === "sicher" ? `→ ${name(r.dancerId!)}` : r.status === "doppelt" ? `doppelt (${name(r.dancerId!)})` : r.status === "unbekannt" ? "nicht in der Datenbank" : "unsicher"}
                      </span>
                    </div>
                    {r.status === "unsicher" && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.suggestions.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggle(s.id, true)}
                            className={cn("rounded border px-2 py-0.5 text-xs", present.has(s.id) ? "border-emerald-400 bg-emerald-100" : "border-amber-300 bg-white hover:bg-amber-100")}
                          >
                            {present.has(s.id) ? "✓ " : "+ "}
                            {name(s.id)} ({Math.round(s.score * 100)} %)
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader
          title={`Kontrollansicht: ${present.size} anwesend`}
          sub="Bitte prüfen und bestätigen. Grundlage für die Einteilung dieses Aufzugstages."
          right={
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setPresent(new Set(dancers.map((d) => d.id)))}>Alle</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPresent(new Set())}>Keine</Button>
            </div>
          }
        />
        <form action={save}>
          {[...present].map((id) => (
            <input key={id} type="hidden" name="present" value={id} />
          ))}
          <div className="p-4 sm:p-5">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Suchen …" className={cn(inputClass, "mb-3")} />
            <div className="max-h-[60vh] space-y-4 overflow-y-auto">
              {groups.map((g) => (
                <div key={g}>
                  <div className="mb-1 text-xs font-semibold tracking-wide text-gold-600 uppercase">{g}</div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {visible
                      .filter((d) => (d.role ?? "Ohne Korps") === g)
                      .map((d) => (
                        <label key={d.id} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm", present.has(d.id) ? "border-gold-400 bg-beige-100" : "border-beige-200")}>
                          <input type="checkbox" checked={present.has(d.id)} onChange={() => toggle(d.id)} className="accent-garde-700" />
                          {d.firstName} {d.lastName}
                        </label>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-beige-200 px-5 py-4">
            <div className="space-y-2 text-sm">
              {unresolved > 0 && <div className="text-muted">{unresolved} Namen aus dem Import noch ungeklärt</div>}
              {hasExisting && (
                <fieldset className="space-y-1">
                  <label className="flex items-start gap-2">
                    <input type="radio" name="mode" value="halten" defaultChecked className="mt-1 accent-garde-700" />
                    <span>
                      <b>Einteilung möglichst beibehalten</b> – nur Lücken durch Ab- oder Nachmeldungen füllen (empfohlen, wenige Push-Nachrichten)
                    </span>
                  </label>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="mode" value="neu" className="mt-1 accent-garde-700" />
                    <span>Komplett neu auslosen (auch manuelle Änderungen können ausgetauscht werden)</span>
                  </label>
                </fieldset>
              )}
            </div>
            <ConfirmButton
              variant="gold"
              size="lg"
              disabled={present.size === 0}
              pendingLabel="Erstelle Einteilung …"
              confirm={`${present.size} Tänzer anwesend. Jetzt die Einteilung für diesen Aufzugstag ${hasExisting ? "aktualisieren" : "erstellen"} und veröffentlichen? Benachrichtigt werden nur Tänzer, deren Einteilung sich ändert.`}
            >
              Bestätigen & Einteilung erstellen
            </ConfirmButton>
          </div>
        </form>
      </Card>
    </div>
  );
}
