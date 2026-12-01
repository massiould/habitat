# Habitat SaaS — plusieurs bailleurs, plusieurs logements, plusieurs locataires

Date : 2026-12-01
Statut : à valider par le porteur du projet
Remplace la section « non-objectifs » du design du 2026-11-27 (« plusieurs logements, plusieurs locataires, inscription libre »).

Légende : ce qui n'est pas marqué a été décidé par le porteur du projet. **[choix de l'assistant]** marque une décision prise pendant la conception, à corriger si elle ne convient pas.

## 1. Intention

Habitat devient un logiciel en ligne **vendu à des bailleurs particuliers**. Un bailleur s'inscrit seul, paie **par locataire**, et gère depuis son téléphone plusieurs logements : bail en ligne signé par les parties, acte de cautionnement, état des lieux d'entrée et de sortie avec photos, quittances de loyer.

Aujourd'hui l'app sert un seul bailleur (le porteur du projet), un seul logement, un seul bail, un seul locataire. Ce cas réel, en production, doit continuer à fonctionner **sans aucune perte ni modification** de ses données.

Le succès : un bailleur inconnu s'inscrit, paie, crée son logement, invite son locataire (et son garant), et obtient bail, caution, état des lieux signés et quittances, sans aide. Le porteur du projet peut faire le support de tous les comptes.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Comptes bailleurs en libre inscription : email + mot de passe, email vérifié par code (mécanisme qui existe déjà pour les locataires).
- Un bailleur gère **plusieurs biens**. Chaque bien est loué de l'une de deux façons, au choix du bailleur pour chaque bien :
  - **en entier** : un bail commun signé par un ou plusieurs locataires (colocation à bail unique), un état des lieux commun, une quittance commune ;
  - **par chambres** : chaque chambre a son bail, son locataire, son état des lieux (chambre + parties communes) et ses quittances.
- Deux types de bail : **meublé** (loi 89-462, titre I bis) et **vide / non meublé** (titre I). La garantie se choisit entre Visale, la caution d'une personne physique et aucune garantie.
- **Acte de cautionnement** généré par l'app et signé en ligne par le garant (§5.6).
- **État des lieux de sortie** et fin de bail (§5.7).
- Annexes du bail **par bien**, déposées par le bailleur (DPE, état des risques, etc.). La notice d'information réglementaire est fournie par l'app selon le type de bail.
- Structure de l'état des lieux **par bien** : pièces, éléments, compteurs, clés et mobilier (en meublé), éditables par le bailleur à partir d'un modèle de départ.
- **Abonnement mensuel facturé par locataire actif** (Stripe), avec un **essai gratuit de 30 jours**.
- Rôle **Admin** (le porteur du projet) : voit tous les comptes et leur abonnement, et peut « voir comme » un bailleur pour le support.
- Isolation stricte : un bailleur ne voit jamais les données d'un autre bailleur ; un locataire ou un garant ne voit que ses propres baux.

**Non-objectifs (pour plus tard)**
- Bail mobilité, bail étudiant 9 mois, bail commercial, location saisonnière.
- Avenants (entrée ou sortie d'un colocataire en cours de bail commun) : pour l'instant, on fait un nouveau bail.
- Plusieurs bailleurs sur un même bien (indivision, SCI) ; gestionnaire ou agence avec plusieurs mandants.
- Révision IRL automatique, relances d'impayés, encaissement des loyers.
- Retenues sur le dépôt de garantie calculées par l'app (l'état des lieux de sortie compare les deux états, sans chiffrer de retenue).
- Signature électronique qualifiée.
- Marque blanche, application mobile native.

**Anti-objectifs (échec même si « ça marche »)**
- **Toute perte ou altération des données actuelles** : bail signé, état des lieux, signatures, photos, compte locataire, quittances, PDF déjà stockés sur R2.
- Un bailleur, un locataire ou un garant qui voit, même une fois, une donnée d'un autre compte, y compris une photo ou un PDF via une URL.
- Des données personnelles ou des clés dans le dépôt Git, qui est **public**.
- Un document généré juridiquement faux : mentions de meublé dans un bail vide, dépôt de garantie au-delà du plafond, acte de cautionnement sans les mentions obligatoires, cumul caution et assurance loyers impayés interdit.
- L'admin qui signe ou modifie un document à la place d'une partie.
- Un bailleur qui peut cesser de payer pour un locataire encore dans les lieux en « terminant » le bail d'un clic.

## 3. Contraintes

- La stack actuelle est conservée : Next.js 15, Prisma 6 / PostgreSQL (Railway), stockage R2, Mailjet, iron-session, react-pdf + pdf-lib.
- Déploiement Railway depuis `main`, avec les migrations appliquées au démarrage (`prisma migrate deploy` dans `npm start`). Toute migration doit être **additive et rétro-compatible** avec les données existantes, et aucune migration ne supprime de ligne existante.
- Le dépôt est public : le contenu juridique générique peut y être, les données des clients jamais.
- Mobile d'abord (l'état des lieux se fait sur place).
- RGPD : les clients sont des particuliers qui stockent des données de leurs locataires et garants, et l'app est leur sous-traitant. Il faut des CGU, une politique de confidentialité et une mention de l'accès support avant l'ouverture des ventes. Leur rédaction est hors périmètre technique, mais l'app doit permettre de les afficher et de les faire accepter.

## 4. Approches considérées (isolation des données)

1. **Une base partagée, chaque donnée rattachée à un compte bailleur.** Une colonne de rattachement sur les tables, un point d'accès unique qui filtre selon l'utilisateur connecté, et des tests d'isolation. Les données actuelles restent en place (on ajoute le rattachement). Simple à opérer, une seule migration pour tous.
2. **La même chose, plus la Row-Level Security de PostgreSQL.** La base refuse elle-même les lignes d'un autre compte. Plus sûr, mais plus complexe avec Prisma (il faut un contexte par requête).
3. **Une base par bailleur.** Isolation maximale, mais N bases à migrer et à payer : disproportionné.

**Choix (validé)** : l'approche 1, en faisant évoluer l'app existante par étapes, puis l'ajout de la RLS (approche 2) **avant l'ouverture des ventes**.

## 5. Ce qui a été décidé

### 5.1 Modèle

- **Compte (Account)** : un bailleur payant, ou le compte du porteur du projet, gratuit. Il porte l'état d'abonnement Stripe et l'acceptation des CGU.
- **Personne (User)** : une identité de connexion (email + mot de passe). Une même personne peut être bailleur d'un compte, locataire sur un ou plusieurs baux, ou garant, y compris chez des bailleurs différents. Les droits viennent de ses rattachements (membre d'un compte, locataire d'un bail, garant d'un bail), pas d'un rôle unique. **[choix de l'assistant]**
  - L'email devient l'identifiant de connexion. Le locataire actuel garde son identifiant `locataire-XXXX` et son mot de passe.
- **Admin** : un compte de connexion **séparé** du compte bailleur du porteur du projet, désigné par variable d'environnement. Il n'existe pas d'interface pour créer des admins. **[choix de l'assistant]**
- **Bien (Property)** : appartient à un compte. Il a :
  - une adresse et une description ;
  - un mode de location (`ENTIER` | `CHAMBRES`) et un type de bail par défaut (meublé / vide) ;
  - des annexes ;
  - une structure d'état des lieux (parties communes + pièces) ;
  - l'**identité légale du bailleur** : nom, adresse, email, téléphone, IBAN. Elle est saisie par bien, parce qu'un bien peut appartenir à un proche du titulaire du compte, comme dans le cas du porteur du projet. Elle est **figée dans le bail au moment de la signature**. **[choix de l'assistant]**
  - les champs de **zone d'encadrement des loyers**, obligatoires quand le bien s'y trouve : loyer de référence, loyer de référence majoré, complément de loyer et sa justification, loyer du précédent locataire. **[choix de l'assistant]**
- **Chambre (Unit)** : pour un bien loué par chambres, chaque chambre a sa propre structure de pièce. Un bien loué en entier n'a pas de chambre.
- **Bail (Lease)** : rattaché à un bien, et à une chambre si le bien est loué par chambres. Il a un type (`MEUBLE` | `VIDE`), une garantie, des conditions financières, des dates et un statut (brouillon, en signature, signé, terminé). Un bail a **un ou plusieurs locataires**, plusieurs seulement en mode `ENTIER`.
- **Colocation à bail unique** **[choix de l'assistant]** :
  - loyer et dépôt de garantie globaux ;
  - clause de solidarité en option (cochée par le bailleur) ;
  - une garantie par colocataire ;
  - **chaque colocataire signe** avant le verrouillage du bail ;
  - une seule quittance au nom de tous les colocataires, envoyée à chacun.
- **Signature**, **Inventory**, **Photo**, **RentReceipt** : ils sont déjà rattachés à un bail ou à un état des lieux. On garantit qu'ils remontent tous à un compte.

### 5.2 Reprise des données existantes (aucune perte)

Une migration crée :
- le compte du porteur du projet, marqué **gratuit à vie** ;
- un bien « loué en entier », à partir de l'adresse, de la description et de l'identité du bailleur du bail actuel ;
- le rattachement du bail, de l'état des lieux, des photos, des quittances, des annexes et des deux utilisateurs existants à ce compte et à ce bien.

La structure d'état des lieux actuelle (`INVENTORY_STRUCTURE`, déjà copiée dans `Inventory.structure`) reste celle de ce bien.

Les PDF déjà générés ne sont jamais régénérés. Les clés R2 existantes (`leases/…`, `inventories/…`, `receipts/…`, `annexes/…`) restent valides, et les nouvelles clés sont préfixées par compte.

Avant le déploiement de cette étape : sauvegarde de la base de production, puis répétition de la migration sur une copie de la base de production.

### 5.3 Contenu des baux

- Le texte actuel (meublé, Visale, clauses du porteur) devient le **modèle meublé**, débarrassé de ce qui est propre au logement du porteur, qui devient des champs.
- Un **modèle vide** est rédigé selon le contrat type du décret n° 2015-587 (titre I) : durée de 3 ans (bailleur personne physique), dépôt ≤ 1 mois de loyer hors charges, pas d'inventaire du mobilier.
- Les plafonds légaux sont contrôlés à la saisie : dépôt de garantie de 2 mois en meublé, 1 mois en vide.
- Le texte du bail est fixe. Le bailleur dispose d'une zone libre « clauses particulières », affichée avec un avertissement : les clauses contraires à la loi (art. 4 de la loi 89-462) sont réputées non écrites. **[choix de l'assistant]**
- La relecture juridique des deux modèles **et de l'acte de cautionnement** par un professionnel est un prérequis à l'ouverture des ventes (hors technique).

### 5.4 Admin / support

- Tableau admin : liste des comptes, nombre de biens et de locataires actifs, état d'abonnement, date d'inscription.
- « Voir comme » : l'admin navigue dans un compte bailleur **en lecture seule**, avec un bandeau visible. Chaque accès est journalisé (qui, quel compte, quand). Aucune signature ni modification n'est possible dans ce mode.
- Hors « voir comme », l'admin peut suspendre un compte et renvoyer un email d'accès.

### 5.5 Paiement

- Stripe Checkout + portail client Stripe, avec des webhooks pour l'état d'abonnement.
- Le prix est fixé par locataire actif et par mois. Le montant est configuré dans Stripe, pas dans le code.
- **L'inscription est gratuite.** La **première invitation d'un locataire** déclenche un **essai gratuit de 30 jours**, **sans carte bancaire**.
- La carte bancaire est demandée **à la fin des 30 jours**. L'app prévient le bailleur dans son tableau de bord et par email, 7 jours puis 1 jour avant la fin de l'essai. **[choix de l'assistant pour les rappels]**
- Si l'essai se termine sans carte enregistrée, le compte passe dans l'état « sans abonnement » décrit plus bas. Rien n'est supprimé, et l'enregistrement de la carte rétablit tout. **[choix de l'assistant]**
- **Locataire actif** : une personne rattachée comme locataire à un bail invité ou signé, et pas encore terminé. La quantité de l'abonnement Stripe suit ce nombre. Les garants ne comptent pas.
- Un locataire cesse de compter quand le bail est **terminé par un état des lieux de sortie signé** (§5.7), pas sur un simple clic du bailleur. Seule exception : un bail jamais signé, qu'on peut annuler.
- Sans abonnement actif, le bailleur garde l'accès en lecture à ses documents et peut les télécharger. Il ne peut plus inviter de locataire ni lancer de signature.

### 5.6 Acte de cautionnement (personne physique)

- Quand la garantie d'un bail (ou d'un colocataire) est « caution d'une personne physique », le bailleur saisit l'identité et l'email du garant, le montant maximal garanti et la durée de l'engagement.
- L'app génère l'acte de cautionnement, avec :
  - le montant du loyer et ses conditions de révision ;
  - la reproduction de l'avant-dernier alinéa de l'art. 22-1 de la loi 89-462 ;
  - la mention exigée par l'art. 2297 du Code civil (engagement de payer ce que doit le locataire en cas de défaillance, dans la limite d'un montant en principal et accessoires écrit en toutes lettres et en chiffres).
- Le garant reçoit une invitation par email, crée son accès (même mécanisme que le locataire : email vérifié par code), lit le bail, dont il reçoit un exemplaire, et l'acte.
- **Il recopie lui-même la mention** dans un champ de saisie, sans pré-remplissage ni copier-coller. L'app vérifie que le texte recopié correspond à la mention attendue, puis il signe. **[choix de l'assistant sur la forme de la saisie]**
- Interdits contrôlés par l'app :
  - pas de caution personne physique en plus de Visale pour le même locataire ;
  - pas de caution si le bailleur déclare une assurance loyers impayés, sauf pour un locataire étudiant ou apprenti (art. 22-1).
- Le bail peut être signé avant l'acte de cautionnement. L'app affiche alors « caution en attente » au bailleur.
- En colocation, l'acte précise le colocataire garanti. L'engagement prend fin selon les règles de l'art. 8-1 quand ce colocataire quitte les lieux.
- Le garant voit dans son espace l'acte signé et le bail, mais ni les quittances ni l'état des lieux. **[choix de l'assistant]**

### 5.7 État des lieux de sortie et fin de bail

- Le bailleur lance l'état des lieux de sortie depuis le bail. La structure est celle de l'état des lieux d'entrée : les pièces, éléments, compteurs et clés sont pré-remplis avec l'état d'entrée, et le bailleur saisit l'état de sortie, avec des photos.
- Le PDF de sortie présente l'entrée et la sortie côte à côte, élément par élément.
- La signature suit le même parcours que l'état des lieux d'entrée : paraphes, signature des deux parties, relecture par le locataire depuis son compte.
- La signature de l'état des lieux de sortie **termine le bail** : il est marqué « terminé » avec sa date de fin, et ses locataires cessent d'être facturés.
- Après la fin du bail, le locataire garde l'accès **en lecture** à son bail, ses états des lieux et ses quittances. **[choix de l'assistant pour la durée : tant que le compte du bailleur existe]**

### 5.8 Données personnelles

- Les CGU sont acceptées par le bailleur à l'inscription.
- Les locataires et les garants acceptent la politique de confidentialité à leur première connexion. Le locataire actuel le fera à sa prochaine connexion. **[choix de l'assistant]**

## 6. Découpage en étapes

Chaque étape est déployée seule, et l'app actuelle reste fonctionnelle à chaque étape.

1. **Comptes et biens** : modèle Account / Property / Unit, personnes et rattachements, rattachement de tout l'existant (§5.2), point d'accès unique filtré, tests d'isolation. Le porteur du projet voit un tableau de bord « mes biens » avec son unique bien, et tout le reste fonctionne comme avant.
2. **Plusieurs biens et baux** : création de biens (en entier ou par chambres), identité du bailleur par bien, structure d'état des lieux par bien, annexes par bien, invitation des locataires par bail (une invitation ne supprime plus le locataire existant), colocation à bail unique.
3. **Modèles de bail meublé / vide**, garanties, encadrement des loyers, clauses particulières.
4. **Acte de cautionnement** et espace garant.
5. **État des lieux de sortie** et fin de bail.
6. **Inscription libre** des bailleurs, CGU et confidentialité, rôle Admin et « voir comme ».
7. **Paiement Stripe** par locataire actif, essai de 30 jours.
8. **RLS PostgreSQL** et revue de sécurité, puis ouverture des ventes.

Chaque étape comprend :
- une migration testée sur une copie de la base de production ;
- des tests automatisés, dont des tests d'isolation ;
- une vérification manuelle que le bail, l'état des lieux, les photos, les quittances et la connexion du locataire actuels fonctionnent encore.

## 7. Laissé au builder

- Les noms exacts des tables et des colonnes, et la forme du point d'accès unique.
- Les préfixes des nouvelles clés R2.
- L'organisation des écrans (liste des biens, fiche bien, fiche bail, espace garant), en restant cohérent avec l'interface actuelle (AppShell, cartes, mobile d'abord).
- Le format du journal d'accès admin.
- Le modèle de départ de l'état des lieux d'un nouveau bien, à dériver de la structure actuelle.
- La tolérance de la vérification de la mention recopiée par le garant (casse, espaces, ponctuation).
