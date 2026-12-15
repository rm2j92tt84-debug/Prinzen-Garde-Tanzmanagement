import { getSettings } from "@/lib/settings";
import { LegalShell } from "@/components/legal-shell";
import { ImprintText } from "@/components/privacy-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Impressum – Prinzen-Garde Köln Tanzmanagement" };

export default async function ImprintPage() {
  const { legal } = await getSettings();
  return (
    <LegalShell title="Impressum">
      <ImprintText legal={legal} />
    </LegalShell>
  );
}
