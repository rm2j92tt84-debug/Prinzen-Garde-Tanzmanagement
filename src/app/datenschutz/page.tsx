import { getSettings } from "@/lib/settings";
import { LegalShell } from "@/components/legal-shell";
import { PrivacyText } from "@/components/privacy-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Datenschutz – Prinzen-Garde Köln Tanzmanagement" };

export default async function PrivacyPage() {
  const { legal } = await getSettings();
  return (
    <LegalShell title="Datenschutzhinweise">
      <PrivacyText legal={legal} />
    </LegalShell>
  );
}
