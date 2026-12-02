export class HttpError extends Error {
  constructor(public status: number, message = "") {
    super(message || `HTTP ${status}`);
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "Erreur serveur" }, { status: 500 });
}

export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Corps JSON objet, sinon 422. */
export async function body(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null);
  if (typeof b !== "object" || b === null || Array.isArray(b)) throw new HttpError(422, "Requête invalide");
  return b as Record<string, unknown>;
}
