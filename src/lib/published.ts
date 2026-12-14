/** Inhalt einer Veröffentlichung (unveränderlicher Snapshot). */
export type Snapshot = {
  date: string;
  title: string | null;
  parades: { id: string; name: string; startTime: string; location: string | null; assignments: { danceId: number; dancerId: string }[] }[];
};
