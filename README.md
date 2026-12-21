# Nihongo Reader — Catalogue Externe (GitHub Pages)

Ce dépôt contient uniquement les textes, livres, livres-jeux, RPG et illustrations de **Nihongo Reader**, servis gratuitement via **GitHub Pages** afin de découpler les ajouts de contenu du build de l'application Web et Android.

## 1. Créer le dépôt sur GitHub et pousser ce dossier

```bash
cd gh-pages-content
git init -b main
git add .
git commit -m "Initial Nihongo Reader content catalog"
git remote add origin https://github.com/<VOTRE_PSEUDO>/<NOM_DU_DEPOT>.git
git push -u origin main
```

*(Le dépôt doit être **public** pour utiliser GitHub Pages gratuitement.)*

## 2. Activer GitHub Pages

1. Ouvrez votre dépôt sur GitHub → **Settings → Pages**.
2. Dans **Build and deployment** :
   - **Source** : `Deploy from a branch`
   - **Branch** : `main` / `/ (root)` → **Save**
3. Votre catalogue est ensuite accessible à :
   `https://<VOTRE_PSEUDO>.github.io/<NOM_DU_DEPOT>/manifest.json`

## 3. Connecter l'application Nihongo Reader

Dans l'environnement de l'application (ou lors du build Web/Android), définissez :

```env
VITE_CONTENT_BASE_URL="https://<VOTRE_PSEUDO>.github.io/<NOM_DU_DEPOT>"
```

## 4. Ajouter un nouveau livre plus tard

1. Placez les illustrations optimisées dans `images/`.
2. Ajoutez votre fichier `.json` dans `texts/`, `books/`, `gamebooks/` ou `rpg-gamebooks/` avec des chemins d'images relatifs (`"images/mon_image.jpg"`).
3. Poussez sur `main` (ou lancez `node scripts/build-manifest.mjs` localement avant de push) : le workflow GitHub Actions valide le JSON, les traductions ligne par ligne et régénère `manifest.json` automatiquement.

## 5. Vocabulaire centralisé & affichage adaptatif (`displayByJlpt`)

Les sources de vocabulaire se trouvent dans `vocabulary/*.json` et sont fusionnées dans `vocabulary.json` par `node scripts/build-manifest.mjs`.

Chaque entrée peut inclure la propriété optionnelle `displayByJlpt` pour adapter l'affichage des kanji selon le niveau JLPT du lecteur tout en conservant des textes en kanji canoniques :

```json
{
  "word": "友達",
  "basicForm": "友達",
  "kanji": "友達",
  "reading": "ともだち",
  "displayByJlpt": { "N4": "友だち" }
}
```

- **Clés autorisées** : `N5`, `N4`, `N3`, `N2`, `N1` (chaînes non vides, sans balises furigana `{漢字|かな}`).
- **Héritage descendant** : pour un niveau de lecture `T`, le lecteur retient la clé la plus proche `≥ T`. Il est donc inutile de dupliquer des niveaux identiques (`{ "N4": "友だち" }` couvre N5 et N4, puis affiche `友達` dès N3).
- **Verbes / adjectifs** : utiliser la forme dictionnaire (ex. `"遊ぶ"` → `{ "N4": "あそぶ" }`).
- **Validation** : exécuter `npm run validate:vocab` (ou `node scripts/validate-vocabulary.mjs --quiet-info`) avant de commiter.

