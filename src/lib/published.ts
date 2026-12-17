/** Inhalt einer Veröffentlichung (unveränderlicher Snapshot). */
export type Snapshot = {
  date: string;
  title: string | null;
  /** Von Hand gewählte Besetzungen zum Zeitpunkt der Veröffentlichung. */
  sizes?: Record<string, number> | null;
  parades: {
    id: string;
    name: string;
    startTime: string;
    location: string | null;
    /** position fehlt bei Veröffentlichungen vor Einführung der Formationen. */
    assignments: { danceId: number; dancerId: string; position?: string | null }[];
  }[];
};
