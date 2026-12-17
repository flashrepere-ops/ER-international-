# ER-international — Configurer le paiement Premium

Tout est gratuit à mettre en place (Firebase Spark, Cloudflare gratuit, FedaPay en mode test).
Ne partagez jamais une clé secrète dans une conversation, une capture d'écran ou un message.

## 1. Réparer l'accès Administration (capture « Accès refusé »)

Les règles Firestore reconnaissent l'administrateur par son e-mail **vérifié**. Sur la page de connexion, touchez **Continuer avec Google** avec `pilotepower2@gmail.com` (pas e-mail + mot de passe). Revenez dans *Outils → Administration → Actualiser*.

Si cela refuse encore (le message affiche maintenant un code), ajoutez-vous comme administrateur :

1. Console Firebase → **Authentication → Utilisateurs** → copiez votre **UID** (longue suite de lettres).
2. **Firestore Database → Démarrer une collection** → nom : `admins`.
3. ID du document : collez votre UID. Ajoutez un champ `ok` (booléen) = `true`. Enregistrer.

## 2. FedaPay (le paiement Yas / Moov)

1. Créez un compte sur fedapay.com, restez en **mode Test (sandbox)**.
2. Dans le tableau de bord, cherchez **Clés API** (ou « Développeurs ») et copiez la **clé secrète de test** (elle commence par `sk_sandbox_`).
3. Cherchez **Webhooks → Créer** : adresse `https://VOTRE-SERVEUR.workers.dev/webhook` (vous l'aurez à l'étape 4), événement **transaction.approved**.
4. Plus tard, pour de vrais paiements : FedaPay demande de vérifier votre compte (documents). Ensuite, vous passerez en mode réel (étape 6).

## 3. Firebase : clé du serveur (compte de service)

1. Console Firebase → roue ⚙ → **Paramètres du projet → Comptes de service**.
2. **Générer une nouvelle clé privée** → un fichier `.json` se télécharge.
3. Vous allez coller **tout le contenu** de ce fichier dans Cloudflare (étape 4). Ensuite, supprimez le fichier de votre téléphone.
4. Aucune règle Firestore à ajouter : le serveur écrit avec son propre accès, et l'application ne peut toujours pas s'attribuer le Premium.

## 4. Cloudflare : le serveur de paiement

1. Créez un compte gratuit sur dash.cloudflare.com (e-mail seulement, sans carte).
2. **Workers & Pages → Create → Create Worker** → nom : `er-paiement` → **Deploy**.
3. **Edit code** → supprimez tout, collez le contenu de `worker.js` → **Deploy**.
4. **Settings → Variables and Secrets** :

   Secrets (type « Secret ») :
   - `FEDAPAY_SECRET_KEY` = la clé secrète de test FedaPay
   - `FIREBASE_SERVICE_ACCOUNT` = tout le contenu du fichier `.json` de l'étape 3

   Variables (type « Text ») :
   - `FEDAPAY_ENV` = `sandbox`
   - `FIREBASE_PROJECT_ID` = `link-messenger-952eb`
   - `ALLOWED_ORIGIN` = `https://flashrepere-ops.github.io`
   - `APP_URL` = `https://flashrepere-ops.github.io/ER-international-/`
   - `PRICE_XOF` = `595`
   - `PREMIUM_DAYS` = `30`
5. **Settings → Triggers → Cron Triggers → Add** : `*/15 * * * *` (rattrape tout paiement dont le message se serait perdu).
6. Ouvrez `https://er-paiement.XXXX.workers.dev/health` : vous devez lire `{"ok":true,"mode":"test"}`.

## 5. Brancher dans l'application

1. Remplacez `index.html` sur GitHub par le nouveau fichier.
2. Connectez-vous avec Google → *Outils → Administration* → carte **Paiement Premium (FedaPay)**.
3. Collez l'adresse du serveur, **Enregistrer l'adresse**, puis **Activer le paiement**.

## 6. Tester, puis passer en réel

1. Avec un compte élève de test : *Wallet → Payer … avec Yas / Moov*. Payez avec les numéros de test fournis dans la documentation FedaPay (sandbox).
2. Au retour, l'application affiche « Félicitations, tu es Premium ER, jusqu'au … ». Vérifiez dans Firestore : `er_users` (premium), `er_payments`, `transactions` (app = `er`).
3. Pour de vrais paiements, seulement quand FedaPay a validé votre compte : dans Cloudflare, remplacez `FEDAPAY_ENV` par `live` et la clé secrète par la clé **réelle** ; recréez le webhook en mode réel.

## Ce que fait le serveur

- Il crée le paiement à 595 F CFA et envoie l'élève sur la page FedaPay (Yas, Moov, etc.).
- Il active le Premium seulement après avoir **demandé lui-même à FedaPay** si le paiement est approuvé, avec le bon montant, la bonne devise et le bon élève.
- Il n'active jamais deux fois le même paiement, et reprend tout seul si une étape a échoué.
- Si l'élève ferme l'application avant la fin, le passage automatique toutes les 15 minutes active son Premium.
- Un renouvellement s'ajoute à la fin du Premium en cours.

## Limites actuelles

- Paiement en F CFA (XOF) : Togo, Bénin, Côte d'Ivoire, Burkina, Sénégal, Mali, Niger, Guinée-Bissau.
- Le portefeuille avec PIN et le bouton Recharger ne sont pas encore ouverts.
