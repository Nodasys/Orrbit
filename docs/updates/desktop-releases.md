# Releases de l'application Windows

Cette chaîne met à jour l'application Electron installée chez les utilisateurs.
Elle est distincte du worker de mise à jour des instances auto-hébergées décrit
dans [architecture.md](./architecture.md).

## Commande

Depuis Windows et un dépôt propre :

```powershell
npm run release
npm run release -- "Corrections et améliorations"
npm run release -- 0.2.0 "Version majeure"
```

La version est facultative et vaut par défaut le prochain patch. Les notes sont
également facultatives. `release:desktop` est un alias explicite de `release`.

## Prérequis privés

- un certificat Authenticode de confiance dans `WIN_CSC_LINK` ou
  `WINDOWS_CSC_LINK`, avec son mot de passe dans la variable correspondante ;
- la clé privée du manifeste dans
  `%USERPROFILE%\.orrbit\desktop-update-private.pem`, sauvegardée hors ligne ;
- l'accès SSH `contabo`.
- GitHub CLI authentifié avec accès au dépôt privé `Nodasys/Orrbit`.

Ni le certificat, ni son mot de passe, ni la clé privée ne doivent être
commités. La clé publique intégrée à l'application n'est pas secrète.

## Ce que la commande garantit

1. dépôt `main` propre et synchronisé avec `origin/main`, version supérieure,
   feed HTTPS et clés cohérentes ;
2. synchronisation de `package.json`, `apps/desktop/package.json`, `VERSION` et
   du lockfile, puis validations complètes du dépôt ;
3. build NSIS et signature Authenticode ;
4. cycle réel installation/lancement/désinstallation ;
5. correspondance exacte entre le SHA-256 du binaire et le rapport
   `windows-installer-validation.json` en mode release publique ;
6. signature RSA/SHA-256 du paquet et manifeste de compatibilité ;
7. transfert atomique sur le VPS de l'installateur, du rapport de validation et
   du manifeste publié en dernier ; un installateur versionné existant n'est
   jamais remplacé par des octets différents ;
8. vérification depuis Caddy puis depuis Internet du manifeste exact, de sa
   politique `no-store`, du rapport, de la taille et du SHA-256 téléchargé de
   l'installateur ;
9. commit et push de la version sur `main`, tag signé logiquement `vX.Y.Z`, puis
   création et vérification de la GitHub Release avec les deux artefacts exacts ;
10. conservation des cinq derniers installateurs et résumé distinct de chaque
   étape. Le test in-app depuis l'ancienne version reste une acceptation séparée
   et n'est jamais déclaré réussi automatiquement.

Si une étape échoue avant publication, les fichiers de version et l'éventuel
commit local sont restaurés. Après publication, la commande échoue encore si le
feed public ou la GitHub Release ne correspondent pas exactement aux artefacts.
Elle ne publie jamais un binaire non signé et ne résume jamais un simple merge
comme une release complète.

## Hébergement et amorçage

Le feed stable est
`https://vmi3475237.contaboserver.net/desktop-updates/manifest.json`. Caddy sert
le manifeste sans cache et les installateurs avec un cache immuable.

Un ancien installateur dont `update-config.json` ne contient pas ce feed ne peut
pas le découvrir rétroactivement. Le premier installateur signé qui l'intègre
doit donc être distribué manuellement. Toutes les versions suivantes vérifient,
téléchargent et proposent automatiquement la mise à jour.

## Manifest desktop

Le manifeste desktop est consommé directement par le processus principal
Electron. Il contient une signature RSA/SHA-256 encodée en base64 et pointe vers
un `.exe` Authenticode valide. Ce n'est pas le manifeste Ed25519 `.tar.gz`
validé par `updateManifestSchema` pour les instances.
