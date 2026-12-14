import { Notice } from "./ui";

export function Flash({ sp }: { sp: { msg?: string; tone?: string } }) {
  if (!sp.msg) return null;
  const tone = (["success", "error", "warn"].includes(sp.tone ?? "") ? sp.tone : "success") as "success" | "error" | "warn";
  return <Notice tone={tone}>{sp.msg}</Notice>;
}
