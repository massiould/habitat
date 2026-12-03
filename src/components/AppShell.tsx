"use client";
import LogoutButton from "./LogoutButton";
import { useLeaseId, withBail } from "./useLeaseId";

type NavKey = "biens" | "admin" | "bail" | "edl" | "relire" | "quittances" | "signalements";

const ICONS: Record<Exclude<NavKey, "relire">, React.ReactNode> = {
  biens: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  admin: (
    <>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M22 20H2" />
    </>
  ),
  bail: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </>
  ),
  edl: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M9.5 14.5l1.8 1.8 3.4-3.6" />
    </>
  ),
  signalements: (
    <>
      <path d="M10.3 4 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4.5M12 17.2v.1" />
    </>
  ),
  quittances: (
    <>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6M9 11h6M9 15h3" />
    </>
  ),
};

export function Icon({ name, size = 20 }: { name: NavKey; size?: number }) {
  const key = name === "relire" ? "edl" : name;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[key]}
    </svg>
  );
}

export function Logo({ light = true }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-[19px] font-medium tracking-tight" style={{ color: light ? "#fff" : "var(--navy)" }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </svg>
      Habitat
    </span>
  );
}

export default function AppShell({
  title,
  active,
  role,
  children,
}: {
  title: string;
  active: NavKey;
  role: "OWNER" | "TENANT";
  children: React.ReactNode;
}) {
  // la navigation garde le bail en cours (sauf « Mes biens », qui les liste tous)
  const leaseId = useLeaseId();
  const nav: { key: NavKey; href: string; label: string }[] =
    role === "OWNER"
      ? [
          { key: "biens", href: "/biens", label: "Mes biens" },
          { key: "admin", href: withBail("/admin", leaseId), label: "Tableau de bord" },
          { key: "bail", href: withBail("/bail", leaseId), label: "Contrat de location" },
          { key: "edl", href: withBail("/edl", leaseId), label: "État des lieux" },
          { key: "quittances", href: withBail("/quittances", leaseId), label: "Quittances" },
          { key: "signalements", href: "/signalements", label: "Signalements" },
        ]
      : [
          { key: "bail", href: withBail("/bail", leaseId), label: "Contrat de location" },
          { key: "relire", href: withBail("/etat-des-lieux", leaseId), label: "État des lieux" },
          { key: "quittances", href: withBail("/quittances", leaseId), label: "Quittances" },
          { key: "signalements", href: withBail("/signalements", leaseId), label: "Signalements" },
        ];

  return (
    <div className="min-h-dvh">
      {/* barre du haut */}
      <header className="sticky top-0 z-30 flex h-14 items-center" style={{ background: "var(--navy)" }}>
        <div className="hidden h-full w-60 shrink-0 items-center px-5 md:flex">
          <Logo />
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 md:px-6">
          <span className="md:hidden"><Logo /></span>
          <h1 className="hidden truncate text-lg font-medium text-white md:block">{title}</h1>
          <LogoutButton />
        </div>
      </header>

      <div className="flex">
        {/* menu latéral (ordinateur) */}
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 border-r bg-white md:block" style={{ borderColor: "var(--line)" }}>
          <div className="border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
            <p className="text-[13px] font-medium">{role === "OWNER" ? "Espace bailleur" : "Espace locataire"}</p>
            <p className="text-xs muted">Location meublée</p>
          </div>
          <nav className="flex flex-col gap-0.5 p-2">
            {nav.map((n) => (
              <a key={n.key} href={n.href} className={`nav-item ${active === n.key ? "active" : ""}`}>
                <Icon name={n.key} />
                {n.label}
              </a>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          {/* onglets (téléphone) */}
          {nav.length > 1 && (
            <nav className="flex gap-1 overflow-x-auto border-b bg-white px-2 md:hidden" style={{ borderColor: "var(--line)" }}>
              {nav.map((n) => (
                <a key={n.key} href={n.href} className={`tab-item ${active === n.key ? "active" : ""}`}>
                  <Icon name={n.key} size={18} />
                  {n.label}
                </a>
              ))}
            </nav>
          )}
          <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6 pb-24 md:px-8">
            <h1 className="text-xl font-medium md:hidden">{title}</h1>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export function StatTile({ label, value, tone = "neutral", hint }: { label: string; value: React.ReactNode; tone?: "neutral" | "ok" | "warn" | "info"; hint?: string }) {
  return (
    <div className={`tile tile-${tone}`}>
      <p className="flex items-center gap-1.5 truncate text-xs font-medium sm:gap-2 sm:text-[13px]">
        <span className="tile-dot shrink-0" />
        {label}
      </p>
      <p className="mt-1 text-2xl font-medium leading-tight sm:text-[28px]">{value}</p>
      {hint && <p className="mt-0.5 text-xs muted">{hint}</p>}
    </div>
  );
}
