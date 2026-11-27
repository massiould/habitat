// Brouillon local (navigateur) des saisies non encore confirmées par le serveur.
type Values = Record<string, string>;
const K = (id: string) => `habitat:edl-draft:${id}`;

function read(id: string): Values {
  try {
    return JSON.parse(localStorage.getItem(K(id)) ?? "{}") as Values;
  } catch {
    return {};
  }
}
function write(id: string, v: Values) {
  try {
    if (Object.keys(v).length) localStorage.setItem(K(id), JSON.stringify(v));
    else localStorage.removeItem(K(id));
  } catch {
    /* stockage indisponible : on continue sans brouillon */
  }
}

export const loadDraft = (id: string): Values => read(id);
export function saveDraft(id: string, changes: Values) {
  write(id, { ...read(id), ...changes });
}
/** Retire du brouillon les clés confirmées, sauf si elles ont été modifiées depuis l'envoi. */
export function clearDraftKeys(id: string, sent: Values) {
  const d = read(id);
  for (const [k, v] of Object.entries(sent)) if (d[k] === v) delete d[k];
  write(id, d);
}
export const mergeValues = (server: Values, draft: Values): Values => ({ ...server, ...draft });
