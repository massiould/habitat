# Habitat — bail et état des lieux en ligne

Date : 2026-11-27
Statut : brouillon, à valider par le bailleur

## 1. Intention

Un site privé, utilisé par deux personnes : le bailleur et son locataire, pour un seul logement meublé (T2 bis, Toulouse).

Le bailleur a deux documents papier (contrat de location meublée et état des lieux contradictoire + inventaire du mobilier). Il veut :

1. que le locataire remplisse ses informations et signe le bail **en ligne**, depuis un lien et des identifiants que le bailleur lui donne ;
2. réaliser l'état des lieux **sur place, sur téléphone**, en prenant les photos en direct et en les rangeant dans le bloc photo de la pièce concernée ;
3. que le locataire reçoive par **email** le bail (avec ses annexes) et l'état des lieux, en PDF ;
4. que tout soit **conservé jusqu'à la sortie** du locataire, pour remplir alors la colonne « Sortie » du même état des lieux, en comparant avec l'entrée.

Le succès : le jour de l'entrée, tout se fait sur place sans papier, sans perte de saisie, et chacun repart avec ses PDF signés dans sa boîte mail.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Bail : saisie des champs manquants par chaque partie, relecture, signature électronique simple des deux parties, PDF final avec annexes, envoi par email.
- État des lieux d'entrée : saisie pièce par pièce sur mobile, photos par pièce, signatures des deux parties sur le même appareil, PDF avec photos, envoi par email.
- État des lieux de sortie : même document rouvert, valeurs d'entrée visibles en lecture seule, colonne « Sortie » à remplir, nouvelles photos, signatures, PDF comparatif, envoi par email.

**Non-objectifs**
- Plusieurs logements, plusieurs locataires, inscription libre.
- Paiement du loyer, quittances, relances.
- Signature électronique qualifiée (type DocuSign / Yousign).
- Mode hors-ligne complet (seulement : sauvegarde continue + file de réessai pour les photos).
- Compléments du locataire dans les 10 jours suivant l'entrée : gérés hors site (email) pour l'instant.

**Anti-objectifs** (ce qui serait un échec même si « ça marche »)
- Perdre une saisie ou une photo sur place à cause du réseau.
- Photos ou documents accessibles publiquement par lien deviné.
- Données personnelles (noms, adresse, IBAN, n° Visale, annexes) dans le dépôt Git, qui est **public**.
- Un PDF final qui ne reprend pas fidèlement le contenu juridique des documents fournis.

## 3. Contraintes

- Hébergement : **Railway** (compte existant). Base **PostgreSQL** Railway.
- Photos et fichiers : **Cloudflare R2** (compte existant), bucket **privé**.
- Emails : envoyés depuis l'adresse **Gmail** du bailleur (voir §7).
- Usage principal sur **téléphone** (le bailleur sur place) ; le locataire peut remplir le bail depuis son propre téléphone ou ordinateur.
- Dépôt GitHub `massiould/habitat` **public** : tout contenu personnel vit en base ou dans R2, jamais dans le code.
- Mise en page : **nouvelle mise en page propre**, même contenu que les documents fournis (pas de remplissage du PDF d'origine).

## 4. Approches envisagées

1. **Application Next.js (TypeScript) + PostgreSQL + R2 + Resend, PDF générés par l'application** — *choisie*. Interface mobile fluide : sauvegarde champ par champ, envoi des photos en arrière-plan, signature au doigt naturelle.
2. **Django (Python), pages rendues par le serveur, PDF via WeasyPrint.** Administration fournie d'office, mais chaque action recharge la page : moins agréable et plus risqué sur un long formulaire mobile avec photos et réseau faible.
3. *Écartée :* outils tout faits (formulaire Tally + DocuSign). Ne savent ni ranger les photos par pièce ni rouvrir l'état des lieux d'entrée à la sortie.

Le bailleur a choisi l'approche 1.

## 5. Ce qui est décidé

### 5.1 Utilisateurs et accès
- Deux rôles : **bailleur** et **locataire**.
- Compte bailleur créé au démarrage à partir de variables d'environnement (identifiant + mot de passe).
- Le bailleur crée l'accès du locataire depuis son espace : identifiant + mot de passe générés, affichés une fois, à transmettre avec le lien.
- Connexion par identifiant / mot de passe, session par cookie sécurisé (httpOnly). Mots de passe hachés.

### 5.2 Le bail
Source du contenu : `Contrat de location — Logement meublé.pdf` (6 pages, sections I à XII + signatures).

Champs à remplir **par le locataire** : date et lieu de naissance, adresse actuelle, email, téléphone.

Champs à remplir **par le bailleur** : email, téléphone, date de prise d'effet, IBAN, numéro de visa Visale, cases à cocher (chauffage : individuel électrique / individuel gaz / collectif ; zone de bruit d'aérodrome : est / n'est pas ; sinistres passés : n'a pas subi / a subi), lieu et date de signature.

Les autres valeurs (identités, logement, loyer, charges, dépôt de garantie, IRL…) sont pré-remplies mais **stockées en base**, saisies une fois par le bailleur (écran « Conditions du bail ») — pas dans le code.

Déroulé :
1. Le bailleur remplit sa partie.
2. Le locataire se connecte, remplit sa partie, relit l'intégralité du bail mis en page.
3. Chacun signe : mention « Lu et approuvé » **saisie au clavier** + signature dessinée au doigt. Cette signature vaut aussi paraphe des pages et des annexes.
4. Quand les deux ont signé, le bail est **verrouillé** (plus de modification), le PDF final est généré et envoyé par email aux deux parties.

Toute modification d'un champ après une première signature annule les signatures existantes (il faut re-signer).

### 5.3 Annexes du bail
Ajoutées à la suite du PDF du bail, dans cet ordre (cf. section XII du bail) :
1. Notice d'information — `notice-information.pdf` (13 pages).
2. Dossier de diagnostic technique : DPE extrait du dossier de diagnostic technique (DDT) — *périmètre : voir §7*.
3. État des risques (ERRIAL, 10 pages).
4. L'état des lieux d'entrée et l'inventaire (envoyé comme document séparé, mentionné en annexe).

Les fichiers annexes sont **téléversés par le bailleur dans R2** depuis un écran « Annexes » (avec choix de pages pour le DDT), jamais commités.

### 5.4 L'état des lieux
Source du contenu : `État des lieux contradictoire et inventaire du mobilier — Logement meublé (1).pdf` (9 pages).

Structure reproduite :
1. Identification (type entrée / sortie, date et heure, logement, chauffage).
2. Parties (+ « représenté par »).
3. Relevé des compteurs (électricité HP/HC, eau froide, eau chaude, gaz) : n° de compteur, index entrée, index sortie.
4. Clés et moyens d'accès : remis à l'entrée, restitués à la sortie, observations.
5. Légende N / B / U / M.
6. Relevé pièce par pièce — 8 pièces : Entrée, Séjour avec cuisine ouverte, Chambre 1, Chambre 2, Salle de bain, WC, Balcon, Parking. Pour chaque élément : nature / matériau / couleur, état entrée, état sortie, observations. Chaque pièce a son bloc **Photos**.
7. Inventaire du mobilier : pièce, élément (★ = obligatoire), quantité, état entrée, état sortie, observations + bloc photos « Mobilier et équipements ».
8. Observations générales.
9. Signatures entrée et sortie : lieu, date, « Certifié exact » + signature de chaque partie.

Les valeurs déjà présentes dans le document (ex. plan de travail N « Neuf », lit 160 × 190 B « Très bon état », réfrigérateur/four/plaques N…) sont pré-remplies, modifiables.

La liste des pièces et des éléments est une **structure de données** (configuration), pas du code en dur par pièce, pour pouvoir ajouter un élément ou une ligne d'inventaire.

Saisie sur place (écran mobile, session bailleur) :
- Navigation pièce par pièce, choix de l'état par gros boutons N / B / U / M.
- **Sauvegarde automatique** de chaque champ ; indicateur « enregistré / en attente ».
- Bouton **« Prendre une photo »** par pièce : ouvre l'appareil photo arrière, photo **redimensionnée et compressée sur le téléphone**, envoyée directement dans R2, horodatée, rattachée à la pièce et à la phase (entrée / sortie). Légende optionnelle. Suppression possible avant signature.
- Si le réseau coupe : les photos restent en file d'attente sur le téléphone et repartent automatiquement.
- Fin : écran de relecture, puis signature du bailleur puis du locataire **sur le même téléphone**.
- Après les deux signatures : phase verrouillée, PDF généré (photos incluses, datées), envoyé par email aux deux parties.

Sortie : le bailleur rouvre l'état des lieux en phase « Sortie ». Les valeurs d'entrée sont affichées en lecture seule à côté ; il remplit les colonnes sortie, prend les nouvelles photos, fait signer, et un PDF comparatif (entrée + sortie, photos des deux phases) est généré et envoyé.

### 5.5 Preuve des signatures
Pour chaque signature on enregistre : signataire, date et heure, adresse IP, navigateur, mention saisie, image de la signature, et l'**empreinte SHA-256** du contenu signé. Ces éléments figurent sur une page « Certificat de signature » en fin de PDF.

### 5.6 Emails
Envoyés aux deux parties (email du locataire saisi dans le bail, email du bailleur) avec le PDF en pièce jointe. Si un PDF dépasse la limite de taille du service d'envoi, l'email contient un lien de téléchargement sécurisé et temporaire à la place.

### 5.7 Conservation
Tout (données, photos, signatures, PDF générés) est conservé jusqu'à la fin de l'état des lieux de sortie. Les PDF générés sont aussi stockés dans R2 et téléchargeables depuis l'espace de chaque partie.

### 5.8 Pile technique
- Next.js (App Router, TypeScript), déployé sur Railway.
- PostgreSQL Railway, accès via un ORM avec migrations.
- Cloudflare R2 via l'API compatible S3 ; envoi et lecture par URL pré-signées à durée courte.
- Gmail (mot de passe d'application ou API Gmail) pour les emails.
- Génération PDF côté serveur ; fusion des annexes avec une bibliothèque de manipulation PDF.
- Signature au doigt sur un canvas.

## 6. Laissé au constructeur
- Choix précis des bibliothèques (ORM, PDF, signature, sessions), du schéma de base et de l'arborescence.
- Style visuel, tant qu'il reste sobre, lisible sur téléphone et que le PDF ressemble à un document juridique propre.
- Taille cible des photos compressées et stratégie pour garder le PDF raisonnable.
- Tests : logique de verrouillage / signatures, génération PDF, droits d'accès (le locataire ne voit et ne modifie que ce qui le concerne).

### 5.9 Décisions prises par Claude (à vérifier par le bailleur)
- **Réseau sur place** : l'état des lieux fonctionne en « local d'abord » — chaque saisie, photo et signature est d'abord enregistrée sur le téléphone puis synchronisée avec le serveur dès que le réseau le permet. Rien n'est perdu si le réseau coupe (y compris au parking). Le verrouillage et l'envoi du PDF attendent que tout soit synchronisé.
- **Contenu du dépôt public** : le texte générique des clauses (loi, obligations, légende…) et la liste des pièces / éléments / inventaire sont dans le code, avec des emplacements pour les valeurs. Toutes les valeurs personnelles (noms, adresses, logement, montants, IBAN, Visale, valeurs pré-remplies) sont importées en base par un script à partir d'un fichier privé non commité (`.gitignore`), puis modifiables dans l'écran « Conditions du bail ».
- **Liste des pièces et éléments** : modifiée par le développeur (fichier de configuration), pas d'écran d'édition. Chaque état des lieux garde une **copie figée** de la structure à sa création, pour qu'une modification ultérieure ne change pas un document déjà signé. Une ligne libre « Autre élément » par pièce permet d'ajouter un élément sur place.
- **Signature du locataire sur le téléphone du bailleur** : avant de signer l'état des lieux, le locataire saisit son propre mot de passe sur l'écran ; cela est noté dans le certificat de signature.
- **Après la sortie** : rien n'est supprimé automatiquement (utile en cas de litige sur le dépôt de garantie). Le compte du locataire est désactivé après la sortie. Bail et états des lieux sont des enregistrements distincts, ce qui permet sans refonte d'accueillir un futur locataire.

## 7. Réponses du bailleur (2026-11-27)
1. **Entrée du locataire le 28/11/2026, soit le lendemain.** Livraison en deux temps :
   - **Lot 1, pour le 28 au matin** : bail complet (saisie, signatures, PDF + annexes, email) et état des lieux **d'entrée** complet (mobile, photos par pièce, signatures, PDF, email).
   - **Lot 2, après le 28** : état des lieux de sortie et PDF comparatif ; mode « local d'abord » complet (§5.9).
   - Pour le lot 1, la protection réseau est allégée : sauvegarde serveur immédiate de chaque champ, copie locale du brouillon sur le téléphone (restaurée si la page est rechargée), file de réessai pour les photos. Le bailleur prévoit un état des lieux papier en secours.
2. **Emails envoyés depuis l'adresse Gmail du bailleur** (mot de passe d'application Google), et non via Resend. Si l'offre Railway bloque le SMTP sortant, passer par l'API Gmail (HTTPS). Cela remplace Resend dans §3 et §5.8.
3. **Annexes** : pas de diagnostic électrique. Pas de contrat Visale joint (c'est l'exemplaire du bailleur, qui contient des données personnelles). *Proposition de Claude* : DPE complet (pages 14 à 23 du DDT) au lieu des seules pages 14–15, puisque la loi demande le DPE complet.
   Ordre final des annexes : notice d'information, DPE, état des risques (ERRIAL).
4. **Visale** : la phrase du bail « Le visa certifié est annexé au présent bail » devient « Le visa certifié a été remis au bailleur ». Le numéro est saisi par le bailleur.
5. **Bailleur : la propriétaire nommée dans le bail et le contrat Visale** sur tous les documents (nom stocké en base, pas dans le dépôt).
   *Décision de Claude* : le compte « bailleur » du site est celui de la bailleresse. Au moment de signer, le signataire indique son nom.
   - S'il signe une autre personne qu'elle (cas de l'état des lieux sur place), le PDF affiche « représentée par [nom] » dans la case prévue de l'état des lieux.
   - Si la personne sur place signe aussi le bail pour elle, la phrase « sans intermédiaire ni mandataire » doit être retirée : à décider par le bailleur avant la signature.
