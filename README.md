# habitat

Site privé pour un bail meublé : le locataire remplit et signe le bail en ligne, le bailleur réalise l'état des lieux
d'entrée sur téléphone (photos par pièce), et les deux PDF signés sont envoyés par email aux deux parties.

Conception : `docs/superpowers/specs/2026-11-27-habitat-design.md` · Plan : `docs/superpowers/plans/2026-11-27-habitat-lot1.md`

> Le dépôt est public : aucune donnée personnelle ici. Les valeurs du bail vivent dans `private/seed.json`
> (non versionné, modèle : `private/seed.example.json`) puis en base ; les annexes dans R2.

## Variables d'environnement

Voir `.env.example`. `SESSION_SECRET` : au moins 32 caractères aléatoires (`openssl rand -hex 24`).

## Mise en place

1. **Cloudflare R2** : créer un bucket privé et un jeton API « Object Read & Write » limité à ce bucket.
   CORS du bucket (Paramètres → CORS) :
   ```json
   [{ "AllowedOrigins": ["https://<domaine-railway>", "http://localhost:3000"], "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   ```
2. **Gmail** : compte Google → Sécurité → Validation en deux étapes → *Mots de passe des applications* → copier le code
   de 16 caractères dans `GMAIL_APP_PASSWORD`.
3. **Railway** : nouveau projet depuis le dépôt GitHub, ajouter PostgreSQL, renseigner les variables.
   Les migrations s'appliquent au démarrage.
4. Données initiales (depuis la machine locale, avec `railway run`) :
   ```bash
   railway run npm run seed -- private/seed.json
   railway run npm run annexes -- notice-information.pdf "DDT 372213.pdf" ERRIAL_….pdf
   ```

## Développement

```bash
docker run -d --name habitat-pg -e POSTGRES_PASSWORD=pg -e POSTGRES_USER=habitat -p 5544:5432 postgres:16-alpine
# créer les bases habitat_dev et habitat_test, puis :
cp .env.example .env && npx prisma migrate dev && npm run seed && npm run dev
npm test
```
