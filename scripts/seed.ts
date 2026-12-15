/**
 * DEMODATEN in den lokalen Firestore-Emulator schreiben (löscht dort vorher ALLE Daten).
 *   npm run db:seed
 */
import "dotenv/config";
import { seedDemo } from "../src/lib/demo";

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Demodaten nur im lokalen Emulator (FIRESTORE_EMULATOR_HOST fehlt) – die echte Datenbank wird nie überschrieben.");
  console.log("Lösche bestehende Daten …");
  await seedDemo();
  console.log("Fertig. Admin: 0170 0000000 · Vorstand: 0170 9999999 · Tänzer: 0170 0000001 … – Passwort demo1234 · Gruppenlink: /beitreten/demo-gruppenlink");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
