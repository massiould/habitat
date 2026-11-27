"use client";
export default function LogoutButton() {
  return (
    <button
      className="rounded-lg px-2 py-1 text-sm font-medium muted transition hover:bg-gray-100"
      onClick={async () => {
        await fetch("/api/logout", { method: "POST" });
        window.location.href = "/login";
      }}
    >
      Se déconnecter
    </button>
  );
}
