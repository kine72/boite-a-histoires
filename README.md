# Atelier d'histoires

Éditeur web local de packs audio au format d'archive STUdio.

## Lancer en local
```bash
npm install
npm run dev
```

## Déploiement
Le workflow GitHub Actions construit l'application et la publie sur GitHub Pages avec la source **GitHub Actions** dans Settings > Pages.

## Fonctionnalités du lot 1
- Métadonnées du pack et image de couverture 320 × 240 RGB.
- Catégories réordonnables, avec son de menu par catégorie.
- Histoires/chansons réordonnables, titre audio, image et fichier audio.
- Coupe début/fin en secondes et écoute de contrôle.
- Conversion audio dans le navigateur en MP3 mono 44,1 kHz, 128 kbit/s.
- Export ZIP avec `story.json`, `thumbnail.png` et `assets/` nommés par SHA-1.

## Fonctionnalités du lot 2
- Prévisualisation interactive du parcours à partir du même objet `story.json` que l'export.
- Simulation de l'écran 320 × 240 en monochrome.
- Commandes molette gauche/droite, OK, Pause/Lecture et Maison.
- Lecture des sons associés aux écrans et retour au menu après une histoire.
- Diagnostics des titres vides, sons manquants et histoires inaccessibles.

## Lot 3 prévu
- Synthèse vocale Piper en français, exécutée localement dans le navigateur.
- Régénération des sons natifs de menu avec la même voix.

Les fichiers personnels sont traités dans le navigateur. Aucun contenu de pack n'est transmis à un serveur. Le déploiement de l'application elle-même nécessite une connexion Internet, mais les contenus ajoutés par l'utilisateur ne quittent pas son navigateur.

## Limites à ce stade
- Les sons natifs doivent encore être importés manuellement : les MP3 sources mentionnés dans le cahier des charges ne sont pas présents dans les fichiers accessibles au dépôt.
- Le modèle JSON suit la structure STUdio étudiée, mais la compatibilité finale doit encore être validée en important un ZIP réel dans STUdio/Lunii-QT et sur la boîte.
- L'aperçu valide le parcours décrit par le JSON généré ; il ne remplace pas encore un test sur le matériel réel.
