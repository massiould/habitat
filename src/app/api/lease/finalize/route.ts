import { partiesInitials, requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { finalizeLease } from "@/lib/lease/finalize";
import { bothSigned } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

/** Relance la génération et l'envoi si une première tentative a échoué. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  if (!(await bothSigned("LEASE", lease.id))) throw new HttpError(409, "Les deux signatures sont nécessaires");
  const ini = await partiesInitials(lease);
  if (!ini.OWNER || !ini.TENANT) throw new HttpError(409, !ini.OWNER ? "Ajoutez d'abord vos initiales (tableau de bord)" : "Le locataire doit d'abord ajouter ses initiales");
  const res = await finalizeLease(lease);
  return Response.json({ ok: true, emailError: res?.emailError });
});
