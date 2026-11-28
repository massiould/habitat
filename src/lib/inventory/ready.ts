import { partiesInitials } from "../auth";
import { bothSigned } from "../signing";
import { getInventory } from "./store";
import { finalizeInventory } from "./finalize";

const EMAIL_FAIL = "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord.";
const PDF_FAIL = "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord.";

/** Finalise l'état des lieux d'entrée dès que les deux parties ont signé ET donné leurs initiales. */
export async function finalizeInventoryIfReady(): Promise<{ finalized?: boolean; waitingInitials?: boolean; emailError?: string; pdfError?: string }> {
  const inv = await getInventory();
  if (inv.entreeLockedAt || !(await bothSigned("INVENTORY", inv.id, "ENTREE"))) return {};
  const ini = await partiesInitials();
  if (!ini.OWNER || !ini.TENANT) return { waitingInitials: true };
  try {
    const res = await finalizeInventory(inv.id);
    return res?.emailError ? { finalized: true, emailError: EMAIL_FAIL } : { finalized: true };
  } catch (e) {
    console.error(e);
    return { pdfError: PDF_FAIL };
  }
}
