# Atelier d'histoires

Editeur web local de packs audio au format archive STUdio.

## Lancer en local
```bash
npm install
npm run dev
```

## Deploiement
Le workflow GitHub Actions construit l'application et la publie sur GitHub Pages apres activation de Pages avec la source **GitHub Actions** dans Settings > Pages.

## Fonctionnalites du lot 1
- Metadonnees du pack et image de couverture 320 x 240 RGB.
- Categories reordonnables, avec son de menu par categorie.
- Histoires/chansons reordonnables, titre audio, image et fichier audio.
- Coupe debut/fin en secondes, ecoute de controle.
- Conversion audio dans le navigateur en MP3 mono 44,1 kHz, 128 kbit/s.
- Export ZIP avec `story.json`, `thumbnail.png` et `assets/` nommes par SHA-1.

Les fichiers personnels sont traites dans le navigateur. Aucun contenu de pack n'est transmis a un serveur.

## Limites de cette premiere version
- La synthese vocale Piper et l'aperçu interactif sont prevus dans les lots 2 et 3.
- Les sons natifs de menu doivent etre importes par l'utilisateur dans cette version initiale ; leur integration par defaut sera faite lorsque les fichiers sources seront disponibles.
- Le format JSON suit le modele d'archive STUdio et les transitions decrites dans le cahier des charges. Une validation finale sur l'archive Bluey de reference reste necessaire avant de garantir l'import sur appareil.
