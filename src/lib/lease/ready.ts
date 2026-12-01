import { partiesInitials } from "../auth";
import { bothSigned } from "../signing";
import type { LeaseView } from "./store";
import { finalizeLease } from "./finalize";

const EMAIL_FAIL = "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord.";
const PDF_FAIL = "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord.";

/** Finalise le bail dès que les deux parties ont signé ET donné leurs initiales. */
export async function finalizeLeaseIfReady(lease: LeaseView): Promise<{ finalized?: boolean; waitingInitials?: boolean; emailError?: string; pdfError?: string }> {
  if (lease.lockedAt || !(await bothSigned("LEASE", lease.id))) return {};
  const ini = await partiesInitials(lease);
  if (!ini.OWNER || !ini.TENANT) return { waitingInitials: true };
  try {
    const res = await finalizeLease(lease);
    return res?.emailError ? { finalized: true, emailError: EMAIL_FAIL } : { finalized: true };
  } catch (e) {
    console.error(e);
    return { pdfError: PDF_FAIL };
  }
}
