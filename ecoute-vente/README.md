# Écoute Vente : l'assistant de la phase de découverte

Pendant la découverte, l'appli :
1. écoute avec le micro de l'ordinateur ;
2. écrit en direct ce que dit chaque personne (une couleur par voix) ;
3. quand vous cliquez sur **« Stop et analyser »**, prépare en quelques secondes la **reformulation synthèse à dire**, les **2 motivations SONCASE** et un **compte rendu** pour la suite de l'entretien.

> ⚠️ Au démarrage, l'appli affiche : **« Prévenez les participants que la conversation est enregistrée »**. Faites-le vraiment.

---

## A. Installation (une seule fois, environ 15 minutes)

### Étape 1 : installer Node.js
1. Allez sur **https://nodejs.org**
2. Téléchargez la version **LTS** et installez-la (cliquez sur « Suivant » jusqu'au bout).

### Étape 2 : récupérer le dossier de l'appli
Mettez le dossier `ecoute-vente` sur votre ordinateur (par exemple sur le Bureau).

### Étape 3 : créer la clé Claude (pour l'analyse) — obligatoire
1. Allez sur **https://console.anthropic.com** et créez un compte.
2. Menu **Billing** : ajoutez un peu de crédit (5 $ suffisent largement : une analyse coûte quelques centimes).
3. Menu **API Keys** → **Create Key** → donnez un nom (ex. « ecoute ») → **copiez la clé** (elle commence par `sk-ant-`).
   ⚠️ Elle ne s'affiche qu'une fois : collez-la tout de suite à l'étape 5.

### Étape 4 : créer la clé Deepgram (pour séparer les voix) — fortement conseillé
1. Allez sur **https://console.deepgram.com/signup** et créez un compte gratuit (Deepgram offre un crédit de départ, largement suffisant pour quelques entretiens).
2. Dans le menu, ouvrez **API Keys** → **Create a New API Key** → donnez un nom → **copiez la clé**.

> Sans clé Deepgram, l'appli marche quand même avec le micro de **Google Chrome**, mais elle ne sépare pas les voix : c'est Claude qui devine qui parle.

### Étape 5 : coller les clés dans le fichier `.env`
1. Dans le dossier `ecoute-vente`, faites une copie du fichier **`.env.example`** et renommez la copie en **`.env`** (juste « .env », rien avant le point).
   - Sur Mac, si le fichier n'apparaît pas : dans le Finder, appuyez sur **Cmd + Maj + .** pour afficher les fichiers cachés.
2. Ouvrez `.env` avec le Bloc-notes (Windows) ou TextEdit (Mac).
3. Remplacez `colle-ta-cle-claude-ici` par votre clé Claude, et `colle-ta-cle-deepgram-ici` par votre clé Deepgram. Pas d'espace, pas de guillemets.
4. Enregistrez.

### Étape 6 : installer l'appli
1. Ouvrez un terminal **dans le dossier `ecoute-vente`** :
   - **Windows** : ouvrez le dossier, cliquez dans la barre d'adresse, tapez `cmd` puis Entrée.
   - **Mac** : clic droit sur le dossier → **Nouveau terminal au dossier**.
2. Tapez :
   ```
   npm install
   ```

### Étape 7 : tester (à faire ce soir)
Dans le même terminal, tapez :
```
npm test
```
Vous devez voir des ✅, une analyse de l'exemple qui s'écrit, et **« Tout est prêt pour demain ! »**.
Si une ligne ❌ apparaît, lisez-la : elle dit quoi corriger (le plus souvent une clé mal collée dans `.env`).

---

## B. Le jour J

1. Ouvrez un terminal dans le dossier `ecoute-vente` (comme à l'étape 6) et tapez :
   ```
   npm start
   ```
2. Ouvrez **Google Chrome** à l'adresse : **http://localhost:3000**
3. Cliquez sur **« C'est fait, continuer »** après avoir prévenu les participants.
4. Cliquez sur **« Démarrer l'écoute »**. Chrome demande l'accès au micro : cliquez sur **Autoriser**.
5. **Réglage des voix (30 secondes)** : chacun dit une phrase (« Je suis Esteban », « Je suis le binôme », « Je suis le pharmacien »). Les étiquettes « Voix 1 / Voix 2 / Voix 3 » apparaissent : **cliquez dessus** et choisissez le bon nom. Vous pouvez le faire à tout moment, même pendant l'écoute.
6. Menez la découverte. Le chrono passe en rouge à 7 minutes.
7. Cliquez sur **« Stop et analyser »**. La reformulation s'affiche **en gros en premier** : vous pouvez la lire.
8. **« Copier le compte rendu »** pour le coller ailleurs, **« Sauvegarder (.md) »** pour télécharger le fichier.
   Tout est aussi sauvegardé automatiquement dans le dossier **`comptes-rendus`** (un fichier daté par entretien).

Pour arrêter l'appli : dans le terminal, **Ctrl + C**.

---

## C. Conseils pour que ça marche bien

- **Posez l'ordinateur au milieu de la table**, à égale distance des trois personnes. Évitez de parler en même temps.
- **Ordinateur plutôt que téléphone** : les navigateurs n'autorisent le micro que sur `localhost` (l'ordinateur où tourne l'appli) ou sur un site en `https`. Ouvrir l'appli depuis un téléphone sur le Wi-Fi ne donnera pas accès au micro. Si vous voulez le téléphone, il faut que l'appli tourne sur un serveur en `https` (non prévu ici).
- **Bouton « Charger l'exemple »** puis **« Relancer l'analyse »** : permet de vérifier l'analyse sans parler.
- **Si l'analyse échoue** (Internet, clé…), la transcription reste affichée et est déjà sauvegardée dans `comptes-rendus`. Vous pouvez cliquer sur « Relancer l'analyse ».
- **Si Deepgram refuse la connexion**, l'appli bascule toute seule sur le micro de Chrome (sans séparation des voix).

## D. Problèmes fréquents

| Problème | Solution |
|---|---|
| `npm` n'est pas reconnu | Node.js n'est pas installé (étape 1), ou fermez et rouvrez le terminal. |
| « Clé … absente » ou « refusée » | Vérifiez le fichier `.env` (nom exact `.env`, clé collée sans espace). Relancez `npm start`. |
| Le micro ne marche pas | Utilisez Chrome, adresse `http://localhost:3000`, autorisez le micro (icône à gauche de l'adresse). |
| Analyse trop lente (plus de 30 s) | Ajoutez la ligne `ANALYSE_MODEL=claude-sonnet-5-5` dans `.env`, puis relancez. |
| Le port 3000 est déjà pris | Ajoutez `PORT=3001` dans `.env` et ouvrez `http://localhost:3001`. |

## E. Choix techniques (pour info)

- **Transcription : Deepgram** (modèle Nova-3, français, `diarize=true`). C'est l'un des rares services qui fait **en direct** à la fois le français et la séparation des voix, avec une latence très faible et un crédit gratuit à l'inscription. Si Nova-3 n'accepte pas le français sur votre compte, l'appli repasse toute seule sur Nova-2. La clé reste sur l'ordinateur : le navigateur envoie le son au petit serveur local, qui le relaie à Deepgram.
- **Analyse : Claude Opus 5.5** (`claude-opus-5-5`) en effort « low » et en streaming : le texte commence à s'afficher en quelques secondes. Le prompt d'analyse est dans `prompt-analyse.txt` (vous pouvez le modifier).
- **Secours sans clé Deepgram** : reconnaissance vocale de Chrome (`fr-FR`).
