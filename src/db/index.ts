import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore, type DocumentData } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { COLLECTIONS, type Col, type Collections } from "./types";

export * from "./types";

/**
 * Firestore-Zugriff (nur auf dem Server, über das Admin-SDK). Browser greifen nie direkt auf die
 * Datenbank zu – die Sicherheitsregeln sperren jeden Direktzugriff (siehe firestore.rules).
 *
 * Die Datenmengen sind klein (ein Verein, wenige hundert Datensätze). Abfragen nutzen daher nur
 * einfache Gleichheits-Filter auf ein Feld; alles Weitere (Sortieren, Verknüpfen) passiert im Server.
 * So braucht die Datenbank keine zusammengesetzten Indizes.
 */
function firestore(): Firestore {
  const g = globalThis as unknown as { __fs?: Firestore };
  if (g.__fs) return g.__fs;
  const app = getApps()[0] ?? initializeApp(process.env.GCLOUD_PROJECT ? { projectId: process.env.GCLOUD_PROJECT } : undefined);
  const fs = getFirestore(app);
  fs.settings({ ignoreUndefinedProperties: true });
  g.__fs = fs;
  return fs;
}

/** Firestore-Zeitstempel → Date (auch verschachtelt). */
function revive(v: unknown): unknown {
  if (v instanceof Timestamp) return v.toDate();
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype)
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  return v;
}
const rowOf = <K extends Col>(d: DocumentData): Collections[K] => revive(d) as Collections[K];

type Value = string | number | boolean | null;
type Filter<T> = { [F in keyof T]?: T[F] | { in: T[F][] } };

const CHUNK = 30; // Firestore erlaubt höchstens 30 Werte bei "in"

async function query<K extends Col>(col: K, filter: Filter<Collections[K]>) {
  const entries = Object.entries(filter) as [string, Value | { in: Value[] }][];
  if (!entries.length) return (await firestore().collection(col).get()).docs.map((d) => rowOf<K>(d.data()));
  // Erster Filter in Firestore, weitere im Server (keine zusammengesetzten Indizes nötig)
  const [[field, cond], ...rest] = entries;
  let rows: Collections[K][];
  if (cond && typeof cond === "object" && "in" in cond) {
    const vals = [...new Set(cond.in)];
    if (!vals.length) return [];
    const parts = await Promise.all(
      Array.from({ length: Math.ceil(vals.length / CHUNK) }, (_, i) =>
        firestore().collection(col).where(field, "in", vals.slice(i * CHUNK, (i + 1) * CHUNK)).get(),
      ),
    );
    rows = parts.flatMap((p) => p.docs.map((d) => rowOf<K>(d.data())));
  } else rows = (await firestore().collection(col).where(field, "==", cond).get()).docs.map((d) => rowOf<K>(d.data()));
  return rows.filter((r) =>
    rest.every(([f, c]) => {
      const v = (r as Record<string, unknown>)[f] ?? null;
      return c && typeof c === "object" && "in" in c ? c.in.includes(v as Value) : v === c;
    }),
  );
}

type Op = (b: FirebaseFirestore.WriteBatch) => void;

/** Sammelt Schreibvorgänge und schreibt sie gemeinsam (in Blöcken zu 400). */
export class Batch {
  private ops: Op[] = [];
  set<K extends Col>(col: K, row: Collections[K]) {
    const ref = firestore().collection(col).doc(String(row.id));
    this.ops.push((b) => b.set(ref, row as DocumentData));
    return row;
  }
  insert<K extends Col>(col: K, row: Omit<Collections[K], "id"> & { id?: Collections[K]["id"] }) {
    const full = { ...row, id: row.id ?? randomUUID() } as Collections[K];
    return this.set(col, full);
  }
  update<K extends Col>(col: K, id: string | number, patch: Partial<Collections[K]>) {
    const ref = firestore().collection(col).doc(String(id));
    this.ops.push((b) => b.set(ref, patch as DocumentData, { merge: true }));
  }
  delete(col: Col, id: string | number) {
    const ref = firestore().collection(col).doc(String(id));
    this.ops.push((b) => b.delete(ref));
  }
  get size() {
    return this.ops.length;
  }
  async commit() {
    const fs = firestore();
    for (let i = 0; i < this.ops.length; i += 400) {
      const b = fs.batch();
      this.ops.slice(i, i + 400).forEach((op) => op(b));
      await b.commit();
    }
    this.ops = [];
  }
}

export const db = {
  /** Ein Dokument per ID (oder null). */
  async get<K extends Col>(col: K, id: string | number | null | undefined): Promise<Collections[K] | null> {
    if (id === null || id === undefined || id === "") return null;
    const s = await firestore().collection(col).doc(String(id)).get();
    return s.exists ? rowOf<K>(s.data()!) : null;
  },
  /** Mehrere Dokumente per ID. */
  async getMany<K extends Col>(col: K, ids: (string | number)[]): Promise<Collections[K][]> {
    const uniq = [...new Set(ids.map(String))];
    if (!uniq.length) return [];
    const refs = uniq.map((id) => firestore().collection(col).doc(id));
    const snaps = await firestore().getAll(...refs);
    return snaps.filter((s) => s.exists).map((s) => rowOf<K>(s.data()!));
  },
  /** Alle Dokumente, optional gefiltert (Gleichheit oder {in: […]}). */
  find: query,
  async first<K extends Col>(col: K, filter: Filter<Collections[K]>) {
    return (await query(col, filter))[0] ?? null;
  },
  async insert<K extends Col>(col: K, row: Omit<Collections[K], "id"> & { id?: Collections[K]["id"] }) {
    const full = { ...row, id: row.id ?? randomUUID() } as Collections[K];
    await firestore().collection(col).doc(String(full.id)).set(full as DocumentData);
    return full;
  },
  async set<K extends Col>(col: K, row: Collections[K]) {
    await firestore().collection(col).doc(String(row.id)).set(row as DocumentData);
    return row;
  },
  async update<K extends Col>(col: K, id: string | number, patch: Partial<Collections[K]>) {
    await firestore().collection(col).doc(String(id)).set(patch as DocumentData, { merge: true });
  },
  async delete(col: Col, id: string | number) {
    await firestore().collection(col).doc(String(id)).delete();
  },
  /** Löscht alle Dokumente, die zum Filter passen; liefert die Anzahl. */
  async deleteWhere<K extends Col>(col: K, filter: Filter<Collections[K]>) {
    const rows = await query(col, filter);
    const b = new Batch();
    rows.forEach((r) => b.delete(col, r.id));
    await b.commit();
    return rows.length;
  },
  /** Die neuesten n Dokumente nach einem Feld (absteigend). */
  async latest<K extends Col>(col: K, field: keyof Collections[K] & string, n: number): Promise<Collections[K][]> {
    const snap = await firestore().collection(col).orderBy(field, "desc").limit(n).get();
    return snap.docs.map((d) => rowOf<K>(d.data()));
  },
  /** Dokumente, deren Feld kleiner als ein Wert ist (z. B. abgelaufene Einträge). */
  async olderThan<K extends Col>(col: K, field: keyof Collections[K] & string, value: Date | string): Promise<Collections[K][]> {
    const snap = await firestore().collection(col).where(field, "<", value).get();
    return snap.docs.map((d) => rowOf<K>(d.data()));
  },
  batch: () => new Batch(),
  /** Nur für Einrichtung/Tests: alle Sammlungen leeren. */
  async wipe() {
    for (const c of COLLECTIONS) await firestore().recursiveDelete(firestore().collection(c));
  },
  raw: firestore,
};

export type Db = typeof db;

/** Zusammengesetzte Dokument-IDs für Verknüpfungen (so sind Duplikate ausgeschlossen). */
export const key = (...parts: (string | number)[]) => parts.join("_");

/** Sortierung nach Nachname, Vorname. */
export const byName = (a: { firstName: string; lastName: string }, b: { firstName: string; lastName: string }) =>
  a.lastName.localeCompare(b.lastName, "de") || a.firstName.localeCompare(b.firstName, "de");
