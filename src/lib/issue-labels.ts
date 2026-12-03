import type { IssueCategory, IssueStatus } from "@prisma/client";

// libellés partagés serveur / navigateur (aucune dépendance serveur)
export const ISSUE_CATEGORIES: Record<IssueCategory, string> = {
  FUITE: "Fuite d'eau",
  CHAUFFAGE: "Chauffage / eau chaude",
  ELECTROMENAGER: "Électroménager",
  ELECTRICITE: "Électricité",
  SERRURE: "Serrure / porte / fenêtre",
  AUTRE: "Autre",
};

export const ISSUE_STATUS: Record<IssueStatus, string> = { OUVERT: "Ouvert", EN_COURS: "En cours", RESOLU: "Résolu" };
