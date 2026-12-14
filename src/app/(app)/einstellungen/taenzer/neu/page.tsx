import { requireAdmin } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { Card, PageHeader } from "@/components/ui";
import { DancerForm } from "../form";
import { createDancer } from "@/app/(app)/actions";

export default async function NewDancerPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  return (
    <>
      <PageHeader back={{ href: "/einstellungen/taenzer", label: "Tänzerverwaltung" }} title="Tänzer anlegen" />
      <Flash sp={await searchParams} />
      <Card className="max-w-2xl">
        <DancerForm action={createDancer} dances={await getDances()} submit="Anlegen" />
      </Card>
    </>
  );
}
