"use client";
import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./ui";

/** Absende-Button mit Sicherheitsabfrage und Ladezustand. */
export function ConfirmButton({
  confirm,
  pendingLabel,
  children,
  ...rest
}: ComponentProps<typeof Button> & { confirm?: string; pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      {...rest}
      disabled={pending || rest.disabled}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? (pendingLabel ?? "Bitte warten …") : children}
    </Button>
  );
}
