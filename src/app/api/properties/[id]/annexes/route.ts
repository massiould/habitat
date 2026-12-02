import { requireRole } from "@/lib/auth";
import { HttpError, body, route } from "@/lib/http";
import { addAnnex, listAnnexes, removeAnnex } from "@/lib/property-docs";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  return Response.json({ annexes: await listAnnexes(user, (await ctx.params).id) });
});

export const POST = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) throw new HttpError(422, "Fichier manquant");
  return Response.json(await addAnnex(user, (await ctx.params).id, { title: form.get("title"), bytes: new Uint8Array(await file.arrayBuffer()) }));
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const { id } = await body(req);
  await removeAnnex(user, (await ctx.params).id, id);
  return Response.json({ ok: true });
});
