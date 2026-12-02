"use client";
import { useEffect, useState } from "react";

/** Ajoute `lease=<id>` à une URL d'API (rien si aucun bail n'est précisé). */
export function withLease(url: string, leaseId: string | null): string {
  if (!leaseId) return url;
  return `${url}${url.includes("?") ? "&" : "?"}lease=${encodeURIComponent(leaseId)}`;
}

/** Ajoute `bail=<id>` à un lien de page (rien si aucun bail n'est précisé). */
export function withBail(href: string, leaseId: string | null): string {
  if (!leaseId) return href;
  return `${href}${href.includes("?") ? "&" : "?"}bail=${encodeURIComponent(leaseId)}`;
}

/** Bail de la page : paramètre `?bail=<id>` de l'URL (null s'il est absent). */
export function useLeaseId(): string | null {
  const [id, setId] = useState<string | null>(() => read());
  useEffect(() => setId(read()), []);
  return id;
}

function read(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("bail") || null;
}
