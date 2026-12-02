/** Bail visé par un appel d'API : paramètre `?lease=<id>` (absent ou vide → undefined). */
export function leaseIdFrom(req: Request): string | undefined {
  const id = new URL(req.url).searchParams.get("lease");
  return id ? id : undefined;
}
