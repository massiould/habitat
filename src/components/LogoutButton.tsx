"use client";
export default function LogoutButton() {
  return (
    <button
      className="rounded px-2.5 py-1.5 text-sm text-white/85 transition hover:bg-white/10 hover:text-white"
      onClick={async () => {
        await fetch("/api/logout", { method: "POST" });
        window.location.href = "/login";
      }}
    >
      Se déconnecter
    </button>
  );
}
