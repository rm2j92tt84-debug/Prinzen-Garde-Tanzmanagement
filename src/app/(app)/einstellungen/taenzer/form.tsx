"use client";
import { useRef, useState } from "react";
import { Field, inputClass } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { GROUPS, KORPS, effectiveGroup, type Group } from "@/lib/formations";

type Dancer = {
  firstName: string;
  lastName: string;
  korps: string | null;
  dancesAs: string | null;
  tiefschritt: boolean;
  erfahren: boolean;
  restrictions: string | null;
  maxDancesPerParade: number | null;
  active: boolean;
};

export function DancerForm({
  action,
  dances,
  dancer,
  eligible,
  allowedByGroup,
  submit,
  phone,
  accountActive,
}: {
  action: (f: FormData) => Promise<void>;
  dances: { id: number; name: string }[];
  dancer?: Dancer;
  eligible?: number[];
  /** Tänze, die eine Tanzgruppe laut Regeln tanzen kann – für die Vorauswahl. */
  allowedByGroup: Record<string, number[]>;
  submit: string;
  /** Handynummer des Kontos (Anmeldename). */
  phone?: string | null;
  accountActive?: boolean;
}) {
  const [korps, setKorps] = useState(dancer?.korps ?? "");
  const [dancesAs, setDancesAs] = useState(dancer?.dancesAs ?? "");
  const group = effectiveGroup(korps, dancesAs);
  const [checked, setChecked] = useState<number[]>(eligible ?? []);
  const touched = useRef(!!dancer);

  // Bei neuen Tänzern die Tänze automatisch nach Korps vorbelegen, bis jemand selbst anhakt.
  const regroup = (k: string, a: string) => {
    if (touched.current) return;
    const g = effectiveGroup(k, a);
    setChecked(g ? allowedByGroup[g] ?? [] : []);
  };

  return (
    <form action={action} className="space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Vorname">
          <input name="firstName" defaultValue={dancer?.firstName} required className={inputClass} />
        </Field>
        <Field label="Nachname">
          <input name="lastName" defaultValue={dancer?.lastName} required className={inputClass} />
        </Field>
        <Field
          label="Handynummer"
          hint={accountActive ? "Konto ist aktiv – die Nummer ist der Anmeldename." : "Damit meldet sich die Person über den Gruppenlink an. Leer = kein Zugang."}
        >
          <input name="phone" type="tel" inputMode="tel" defaultValue={phone ?? ""} placeholder="0170 1234567" className={inputClass} />
        </Field>
        <div className="hidden sm:block" />
        <Field label="Korps">
          <select
            name="korps"
            value={korps}
            onChange={(e) => {
              setKorps(e.target.value);
              regroup(e.target.value, dancesAs);
            }}
            className={inputClass}
          >
            <option value="">– bitte wählen –</option>
            {Object.entries(KORPS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </Field>
        <Field label="Tanzt als" hint={korps === "reservekorps" ? "Reservekorps tanzt standardmäßig nicht mit." : "Nur bei Ausnahmen ändern."}>
          <select
            name="dancesAs"
            value={dancesAs}
            onChange={(e) => {
              setDancesAs(e.target.value);
              regroup(korps, e.target.value);
            }}
            className={inputClass}
          >
            <option value="">wie Korps (Standard)</option>
            {(Object.entries(GROUPS) as [Group, string][]).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
            <option value="none">tanzt nicht</option>
          </select>
        </Field>
      </div>
      <label className="flex items-start gap-2 rounded-md border border-beige-200 px-3 py-2 text-sm has-[:checked]:border-gold-400 has-[:checked]:bg-beige-100">
        <input type="checkbox" name="tiefschritt" defaultChecked={dancer?.tiefschritt} className="mt-0.5 accent-garde-700" />
        <span>
          <span className="font-medium">Kann Tiefschritte</span>
          <span className="block text-xs text-muted">Nur wer Tiefschritte kann, wird auf die Tiefschritt-Positionen im Fußkorpstanz (2. Reihe außen) eingeteilt.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 rounded-md border border-beige-200 px-3 py-2 text-sm has-[:checked]:border-gold-400 has-[:checked]:bg-beige-100">
        <input type="checkbox" name="erfahren" defaultChecked={dancer?.erfahren} className="mt-0.5 accent-garde-700" />
        <span>
          <span className="font-medium">Tanzerfahren</span>
          <span className="block text-xs text-muted">Darf führen: Exerzieren vordere Reihe und Gardetanz jeweils vorne und hinten an den Seiten (Fußkorps).</span>
        </span>
      </label>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Tanzberechtigungen</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {dances.map((d) => (
            <label key={d.id} className="flex items-center gap-2 rounded-md border border-beige-200 px-3 py-2 text-sm has-[:checked]:border-gold-400 has-[:checked]:bg-beige-100">
              <input
                type="checkbox"
                name="dances"
                value={d.id}
                checked={checked.includes(d.id)}
                onChange={(e) => {
                  touched.current = true;
                  setChecked((c) => (e.target.checked ? [...c, d.id] : c.filter((x) => x !== d.id)));
                }}
                className="accent-garde-700"
              />
              {d.name}
              {group && !(allowedByGroup[group] ?? []).includes(d.id) && <span className="ml-auto text-xs text-muted">laut Regeln nicht für {GROUPS[group]}</span>}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted">Eingeteilt wird nur für angehakte Tänze – und nur auf Positionen, die laut Regeln zum Korps passen.</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Max. Tänze pro Aufzugstag" hint="Optional. Leer = keine Begrenzung">
          <input type="number" min={1} max={5} name="maxDancesPerParade" defaultValue={dancer?.maxDancesPerParade ?? ""} className={inputClass} />
        </Field>
        <Field label="Organisatorische Notiz" hint="Keine Gesundheitsangaben eintragen (Datenschutz).">
          <input name="restrictions" defaultValue={dancer?.restrictions ?? ""} maxLength={120} className={inputClass} placeholder="z. B. nicht verfügbar bis 15.01." />
        </Field>
      </div>
      {dancer && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={dancer.active} className="accent-garde-700" />
          Aktiv (inaktive Tänzer werden nicht eingeteilt)
        </label>
      )}
      <ConfirmButton>{submit}</ConfirmButton>
    </form>
  );
}
