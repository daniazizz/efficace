# Efficace

Web app personnelle pour capturer des tâches, les planifier dans la semaine heure par heure, puis les exécuter le jour venu.
Référence produit et design : le cahier des charges « Efficace » et la maquette validée.

## Pile

- Interface : Preact + TypeScript (`app/`), compilée avec esbuild, thème sombre par défaut.
- API et app : un seul Worker Cloudflare (`worker/`, construit dans `dist/_worker.js`), base Cloudflare D1 (`db/schema.sql`).
- Hébergement : Cloudflare Workers (Workers Builds), adresse `efficace.dany1002008.workers.dev`. Chaque push sur `main` déploie.

## Commandes

```bash
npm install
npm run build          # produit dist/_worker.js (app + API dans un seul fichier)
npm run dev            # serveur local avec une base D1 locale
npm run icons          # régénère les icônes (seulement si le logo change)
npm run hash-password -- "mon-mot-de-passe"   # empreinte à mettre dans settings.password_hash
```

Base locale : `npx wrangler d1 execute efficace --local --file db/schema.sql`, puis insérer `password_hash` et `session_secret` dans la table `settings`.

## Connexion

Un seul mot de passe, stocké sous forme d’empreinte PBKDF2 dans la table `settings`. Le cookie de session dure un an et se prolonge à chaque visite. Le mot de passe se change dans Réglages.
