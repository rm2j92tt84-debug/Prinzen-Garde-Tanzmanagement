import { requireAdmin } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { Card, PageHeader } from "@/components/ui";
import { DancerForm } from "../form";
import { createDancer } from "@/app/(app)/actions";
import { getSettings } from "@/lib/settings";
import { allowedByGroup } from "@/lib/formations";

export default async function NewDancerPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const [dances, settings] = await Promise.all([getDances(), getSettings()]);
  return (
    <>
      <PageHeader back={{ href: "/einstellungen/taenzer", label: "Tänzerverwaltung" }} title="Tänzer anlegen" />
      <Flash sp={await searchParams} />
      <Card className="max-w-2xl">
        <DancerForm action={createDancer} dances={dances} allowedByGroup={allowedByGroup(settings.positionRules, dances)} submit="Anlegen" />
      </Card>
    </>
  );
}
