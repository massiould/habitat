import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { issueFor, postMessage, readImages, realIssueDeps } from "@/lib/issues";

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER", "TENANT");
  const { id } = await ctx.params;
  await issueFor(user, id); // 404 avant toute lecture du corps
  const form = await req.formData().catch(() => {
    throw new HttpError(422, "Requête invalide");
  });
  const [photo] = await readImages(form, "photo", 1);
  return Response.json(await postMessage(user, id, { body: form.get("body"), photo }, realIssueDeps), { status: 201 });
});
