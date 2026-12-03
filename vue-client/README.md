# Spinal Organ Auth — client Vue 3

Interface Vue 3 du client d’administration. Elle remplace l’ancien client Vue 2.

## Démarrage

```bash
npm install
npm run dev
```

Le serveur Vite écoute par défaut sur `http://localhost:8081` et transmet les appels API vers `http://127.0.0.1:8066` en développement. La cible peut être remplacée avec `VITE_API_TARGET`.

## Commandes

- `npm run dev` : serveur de développement
- `npm run build` : compilation de production dans `dist/`
- `npm run preview` : prévisualisation du build

Depuis la racine du dépôt, `npm run dev` démarre simultanément l’API et le client. `npm run start` compile puis sert le client Vue 3 directement depuis Express.

Les routes historiques (`/UsersList`, `/Application`, `/PlatformsList`, `/Servers`, `/CodeUnique`, `/LogsList`, ainsi que les vues d’ajout, édition et détail) sont conservées.
