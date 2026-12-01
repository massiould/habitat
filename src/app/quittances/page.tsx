"use client";
import { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import ReceiptsPanel from "@/components/ReceiptsPanel";

export default function QuittancesPage() {
  const [role, setRole] = useState<"OWNER" | "TENANT" | null>(null);
  useEffect(() => {
    fetch("/api/me", { cache: "no-store" }).then(async (r) => {
      if (r.status === 401) return (window.location.href = "/login");
      const d = await r.json();
      if (d.needsOnboarding) return (window.location.href = "/bienvenue");
      setRole(d.role);
    });
  }, []);
  if (!role) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  return (
    <AppShell title="Quittances de loyer" active="quittances" role={role}>
      <ReceiptsPanel role={role} />
    </AppShell>
  );
}
