import { partiesInitials } from "../auth";
import { bothSigned } from "../signing";
import type { InventoryView } from "./store";
import { finalizeInventory } from "./finalize";

const EMAIL_FAIL = "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord.";
const PDF_FAIL = "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord.";

/** Finalise l'état des lieux d'entrée dès que les deux parties ont signé ET donné leurs initiales. */
export async function finalizeInventoryIfReady(inv: InventoryView): Promise<{ finalized?: boolean; waitingInitials?: boolean; emailError?: string; pdfError?: string }> {
  if (inv.entreeLockedAt || !(await bothSigned("INVENTORY", inv.id, "ENTREE"))) return {};
  const ini = await partiesInitials({ id: inv.leaseId, accountId: inv.accountId });
  if (!ini.OWNER || !ini.TENANT) return { waitingInitials: true };
  try {
    const res = await finalizeInventory(inv);
    return res?.emailError ? { finalized: true, emailError: EMAIL_FAIL } : { finalized: true };
  } catch (e) {
    console.error(e);
    return { pdfError: PDF_FAIL };
  }
}
