import LogoutButton from "./LogoutButton";

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-[9px] text-white"
      style={{ width: size, height: size, background: "var(--accent)" }}
      aria-hidden
    >
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
        <path d="M10 20v-5h4v5" />
      </svg>
    </span>
  );
}

export default function AppHeader({ links = [] }: { links?: { href: string; label: string }[] }) {
  return (
    <header className="sticky top-0 z-20 border-b backdrop-blur" style={{ borderColor: "var(--line)", background: "rgb(255 255 255 / 0.88)" }}>
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">Habitat</p>
            <p className="truncate text-xs muted">Location meublée</p>
          </div>
        </div>
        <nav className="flex items-center gap-4 text-sm">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="link hidden sm:inline">
              {l.label}
            </a>
          ))}
          <LogoutButton />
        </nav>
      </div>
    </header>
  );
}
