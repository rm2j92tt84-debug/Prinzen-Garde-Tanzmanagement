import { Field, inputClass } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";

type Dancer = {
  firstName: string;
  lastName: string;
  role: string | null;
  restrictions: string | null;
  maxDancesPerParade: number | null;
  active: boolean;
};

export function DancerForm({
  action,
  dances,
  dancer,
  eligible = [],
  submit,
}: {
  action: (f: FormData) => Promise<void>;
  dances: { id: number; name: string }[];
  dancer?: Dancer;
  eligible?: number[];
  submit: string;
}) {
  return (
    <form action={action} className="space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Vorname">
          <input name="firstName" defaultValue={dancer?.firstName} required className={inputClass} />
        </Field>
        <Field label="Nachname">
          <input name="lastName" defaultValue={dancer?.lastName} required className={inputClass} />
        </Field>
        <Field label="Zugehörigkeit / Funktion">
          <input name="role" defaultValue={dancer?.role ?? ""} list="roles" className={inputClass} placeholder="z. B. Tanzkorps" />
          <datalist id="roles">
            {["Tanzkorps", "Fußkorps", "Exerziergruppe", "Regimentstochter", "Tanzoffizier"].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
        <Field label="Max. Tänze pro Aufzugstag" hint="Leer = Standard aus den Einstellungen">
          <input type="number" min={1} max={5} name="maxDancesPerParade" defaultValue={dancer?.maxDancesPerParade ?? ""} className={inputClass} />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Tanzberechtigungen</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {dances.map((d) => (
            <label key={d.id} className="flex items-center gap-2 rounded-md border border-beige-200 px-3 py-2 text-sm has-[:checked]:border-gold-400 has-[:checked]:bg-beige-100">
              <input type="checkbox" name="dances" value={d.id} defaultChecked={eligible.includes(d.id)} className="accent-garde-700" />
              {d.name}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted">Nur für angehakte Tänze kann diese Person ausgelost werden.</p>
      </fieldset>
      <Field label="Besondere Einschränkungen">
        <textarea name="restrictions" rows={2} defaultValue={dancer?.restrictions ?? ""} className={inputClass} placeholder="z. B. verletzt bis 15.01." />
      </Field>
      {dancer && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={dancer.active} className="accent-garde-700" />
          Aktiv (inaktive Tänzer werden nicht ausgelost)
        </label>
      )}
      <ConfirmButton>{submit}</ConfirmButton>
    </form>
  );
}
