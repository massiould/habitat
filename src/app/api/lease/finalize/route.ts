import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { finalizeLease } from "@/lib/lease/finalize";
import { bothSigned } from "@/lib/signing";

/** Relance la génération et l'envoi si une première tentative a échoué. */
export const POST = route(async () => {
  await requireRole("OWNER");
  const lease = await getLease();
  if (!(await bothSigned("LEASE", lease.id))) throw new HttpError(409, "Les deux signatures sont nécessaires");
  const res = await finalizeLease(lease.id);
  return Response.json({ ok: true, emailError: res?.emailError });
});
