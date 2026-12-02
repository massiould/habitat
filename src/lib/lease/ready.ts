import { allInitials, partiesInitials } from "../auth";
import { allSigned } from "../signing";
import type { LeaseView } from "./store";
import { finalizeLease } from "./finalize";

const EMAIL_FAIL = "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord.";
const PDF_FAIL = "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord.";

/** Finalise le bail dès que le bailleur et chaque locataire ont signé ET donné leurs initiales. */
export async function finalizeLeaseIfReady(lease: LeaseView): Promise<{ finalized?: boolean; waitingInitials?: boolean; emailError?: string; pdfError?: string }> {
  if (lease.lockedAt || !(await allSigned("LEASE", lease.id, lease.tenants.map((t) => t.userId)))) return {};
  if (!allInitials(await partiesInitials(lease))) return { waitingInitials: true };
  try {
    const res = await finalizeLease(lease);
    return res?.emailError ? { finalized: true, emailError: EMAIL_FAIL } : { finalized: true };
  } catch (e) {
    console.error(e);
    return { pdfError: PDF_FAIL };
  }
}
