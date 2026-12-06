# Signing key

Konso's APKs are signed with `app/debug.keystore`, a key that is **public**: it is in the repository,
with the password `android`. This keeps things simple (every build can be installed over the previous
one), but anyone can sign an APK with the same key. A modified "Konso" signed with it would install
over the real app as an update and could read its data. The release APK is no longer debuggable
(it is a release build), but the key itself is still public.

Android (9 and later; Konso needs Android 10) can move an app to a new key **without uninstalling
it**: the new APK carries a "lineage", a proof signed by the old key that the new key takes over. Users
just install the update. This is the plan to do it; it needs a private key that only the owner of the
repository holds, so it cannot be done by a pull request alone.

## 1. Create the private key (once, on your own computer)

Needs a JDK (`keytool`) and the Android build tools (`apksigner`).

```bash
keytool -genkeypair -v -keystore konso-release.jks -alias konso -keyalg RSA -keysize 4096 -validity 36500
```

Keep `konso-release.jks` and its passwords safe and backed up (a password manager, an offline copy):
if they are lost, no update can ever be signed again.

## 2. Create the lineage (old key -> new key)

```bash
apksigner rotate --out konso.lineage \
  --old-signer --ks app/debug.keystore --ks-key-alias androiddebugkey --ks-pass pass:android \
  --new-signer --ks konso-release.jks --ks-key-alias konso
```

`konso.lineage` is not secret (it only contains certificates and signatures).

## 3. Give the key to GitHub Actions

In the repository: *Settings → Secrets and variables → Actions*, add:

- `KONSO_KEYSTORE`: the keystore in base64 (`base64 -w0 konso-release.jks`);
- `KONSO_KEYSTORE_PASSWORD` and `KONSO_KEY_PASSWORD`;
- commit `konso.lineage` to the repository (for example as `app/konso.lineage`).

## 4. Sign the release APK with both keys

In the *Build APK* workflow, after `assembleRelease` on `main`, sign the APK again with the old key
and the new one, with the lineage, so old installs accept it:

```bash
apksigner sign \
  --ks app/debug.keystore --ks-key-alias androiddebugkey --ks-pass pass:android \
  --next-signer --ks konso-release.jks --ks-key-alias konso \
  --ks-pass env:KONSO_KEYSTORE_PASSWORD --key-pass env:KONSO_KEY_PASSWORD \
  --lineage app/konso.lineage --rotation-min-sdk-version 28 \
  app-release.apk
apksigner verify --print-certs -v app-release.apk
```

Test builds of the branches (Konso Test) can keep the public key: they are a separate app.

## 5. Tell the app stores

- **IzzyOnDroid** checks the signing certificate of the APKs it serves: tell them about the new key
  (in the Konso entry of their repository) when the first APK signed with it is released.
- **F-Droid** signs the APKs it builds with its own key: nothing changes there.

---

# Clé de signature

Les APK de Konso sont signés avec `app/debug.keystore`, une clé **publique** : elle est dans le dépôt,
avec le mot de passe `android`. C'est simple (chaque version s'installe par-dessus la précédente),
mais n'importe qui peut signer un APK avec cette clé. Un faux « Konso » signé avec elle s'installerait
comme une mise à jour de la vraie appli et pourrait lire ses données. L'APK de release n'est plus
débogable (c'est une compilation release), mais la clé reste publique.

Android (9 et plus ; Konso demande Android 10) sait passer une appli à une nouvelle clé **sans la
désinstaller** : le nouvel APK porte une « lignée », une preuve signée par l'ancienne clé que la
nouvelle prend le relais. Les utilisateurs installent simplement la mise à jour. Voici la marche à
suivre ; elle demande une clé secrète que seul le propriétaire du dépôt détient, donc elle ne peut pas
se faire par une simple pull request.

1. **Créer la clé secrète** (une fois, sur ton ordinateur) avec `keytool` (commande ci-dessus).
   Garder `konso-release.jks` et ses mots de passe en lieu sûr et sauvegardés : s'ils sont perdus,
   plus aucune mise à jour ne pourra être signée.
2. **Créer la lignée** ancienne clé → nouvelle clé avec `apksigner rotate` (commande ci-dessus).
   `konso.lineage` n'est pas secret.
3. **Donner la clé à GitHub Actions** : *Settings → Secrets and variables → Actions*, ajouter
   `KONSO_KEYSTORE` (le fichier en base64), `KONSO_KEYSTORE_PASSWORD` et `KONSO_KEY_PASSWORD`, et
   committer `konso.lineage` (par exemple `app/konso.lineage`).
4. **Signer l'APK de release avec les deux clés** dans le workflow *Build APK*, après
   `assembleRelease` sur `main` (commande `apksigner sign … --next-signer … --lineage` ci-dessus). Les
   APK de test des branches peuvent garder la clé publique : c'est une appli à part.
5. **Prévenir les magasins** : IzzyOnDroid vérifie le certificat de signature, il faut lui signaler
   la nouvelle clé au premier APK signé avec elle ; F-Droid signe avec sa propre clé, rien ne change.
