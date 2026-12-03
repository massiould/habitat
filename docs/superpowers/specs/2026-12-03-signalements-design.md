# Signalements (locataire → bailleur) — design court

**Intention.** Le locataire signale un problème dans le logement (fuite, chauffe-eau, frigo…) avec photos. Le bailleur est prévenu par email, voit le signalement dans son tableau de bord et en discute avec le locataire dans un fil de messages propre à ce signalement.

**Objectifs**
- Bouton « Signaler un problème » côté locataire uniquement : type, titre, description, jusqu'à 5 photos.
- Le bailleur voit les signalements de tous ses biens (« Mes biens » : encadré des signalements ouverts + compteur par bien) et en change le statut : Ouvert → En cours → Résolu.
- Fil de messages par signalement, entre le bailleur et le(s) locataire(s) du bail ; texte + une photo facultative par message ; rafraîchi toutes les 15 s quand la page est ouverte.
- Emails : au bailleur à chaque nouveau signalement ; à l'autre partie à chaque nouveau message, au plus un email par heure, par signalement et par côté.
- Colocation : tous les colocataires du bail voient le signalement et participent au fil.

**Non-objectifs** : temps réel (WebSocket), notifications push, pièces jointes autres que des images, attribution à un artisan, signalement par le bailleur.

**Anti-objectifs** : toute modification ou perte des données existantes (migration uniquement additive) ; un bailleur ou un locataire qui voit, même via une URL de photo, le signalement d'un autre compte ou d'un autre bail.

**Approches.** (1) Envoi des photos à travers le serveur (multipart → `putObject`) — retenu : marche en local et en prod, validation du type et de la taille côté serveur, pas de clé à deviner. (2) URL présignée vers R2 comme l'état des lieux — écarté : plus de code client, et le mode stockage local ne gère pas l'envoi présigné. Rafraîchissement par interrogation toutes les 15 s plutôt que WebSocket : Railway + Next sans serveur temps réel, et un échange de ce type n'en a pas besoin.

**Décidé avec le porteur du projet** (message du 2026-12-02, « yep go ») : tout ce qui précède.

**Laissé au builder** : libellés exacts, mise en page (cohérente avec AppShell, cartes, mobile d'abord), compression des photos côté navigateur.
