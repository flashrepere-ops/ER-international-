# Contenus par pays, examen et série

L'application affiche le contenu d'un parcours seulement si un fichier existe pour lui. Sinon, l'élève voit « Contenu bientôt disponible ». Aucun contenu n'est partagé entre pays.

## Nom du fichier
`packs/<pays>-<examen>-<serie>.json`, en minuscules, sans accents, tirets à la place des espaces et signes.
- Togo, BAC, série D : intégré à l'application (`togo-bac-d`), pas de fichier.
- Kenya, KCSE : `packs/kenya-kcse.json`
- Ghana, WASSCE, Science : `packs/ghana-wassce-science.json`
- Algérie, BAC, Sciences expérimentales : `packs/algerie-bac-sciences-experimentales.json`
- Côte d'Ivoire, BEPC : `packs/cote-d-ivoire-bepc.json`

## Où le mettre
Dans le dépôt GitHub, dossier `packs/` (à créer au premier fichier). Aucune modification de `index.html` n'est nécessaire.

## Contenu
- `fiches` : id, m (matière), t (titre), p (liste de points), me (méthode), f (formules), min, free (1 = gratuit : 2 par matière).
- `qs` : q (question), o (4 réponses, **la bonne en premier**, l'application mélange), e (explication), c (matière), ch (chapitre, facultatif), s (situation, facultatif).
- `ann` : annales (même format que celle du Togo).
- `meta.progress` et `meta.tiles` : matières affichées sur l'accueil.

Voir `_exemple.json`.

## Contrôle avant l'envoi
`node valider-pack.mjs mon-fichier.json` vérifie : 4 réponses distinctes, explication présente, pas de doublon, 15 questions minimum par matière.

## Règle de qualité
Chaque fiche et chaque question doit venir du programme officiel du pays et de l'examen concerné (ministère, office d'examens), et chaque corrigé doit être vérifié. Un contenu faux fait perdre des points aux élèves : mieux vaut un parcours « bientôt disponible » qu'un parcours erroné.
