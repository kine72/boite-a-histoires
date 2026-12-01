# Atelier d'histoires

Éditeur web local de packs audio au format d'archive STUdio.

## Lancer en local
```bash
npm install
npm run dev
```

## Fonctionnalités
- Métadonnées du pack et image de couverture 320 × 240 RGB.
- Catégories réordonnables, sons de menu et images facultatives.
- Histoires/chansons réordonnables, images, fichiers audio et découpe début/fin.
- Prévisualisation interactive monochrome du parcours issu du story.json.
- Synthèse vocale Piper en français, avec choix de voix Siwis ou Tom.
- Génération des titres et des annonces de menu à partir du texte saisi.
- Import audio manuel conservé ; conversion à l'export en MP3 mono 44,1 kHz, 128 kbit/s.
- Export ZIP avec story.json, thumbnail.png et assets nommés par SHA-1.

## Piper et confidentialité
Le modèle vocal est téléchargé lors de sa première utilisation (environ 64 Mo par voix moyenne) puis conservé dans le stockage privé du navigateur. Après téléchargement, la synthèse peut fonctionner hors ligne. Le texte saisi et les contenus du pack ne sont pas transmis à un service de synthèse distant.

## Limites à ce stade
- Les sons natifs de secours doivent encore être ajoutés au dépôt dès réception des deux MP3 fournis par l'utilisateur. En attendant, ils peuvent être générés avec Piper ou importés manuellement.
- Le micro/enregistrement direct dans l'éditeur reste à intégrer.
- La compatibilité finale du ZIP doit être vérifiée par un import réel dans STUdio puis sur la boîte. L'aperçu valide le parcours logiciel, pas le matériel physique.
