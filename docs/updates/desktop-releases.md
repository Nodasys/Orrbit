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

Ni le certificat, ni son mot de passe, ni la clé privée ne doivent être
commités. La clé publique intégrée à l'application n'est pas secrète.

## Ce que la commande garantit

1. dépôt propre, version supérieure, feed HTTPS et clés cohérentes ;
2. validations complètes du dépôt ;
3. incrément de version, build NSIS et signature Authenticode ;
4. cycle réel installation/lancement/désinstallation ;
5. correspondance exacte entre le SHA-256 du binaire et le rapport
   `windows-installer-validation.json` en mode release publique ;
6. signature RSA/SHA-256 du paquet et manifeste de compatibilité ;
7. transfert atomique sur le VPS, vérification distante, puis contrôle du feed
   et de la taille de l'installateur ;
8. conservation des cinq derniers installateurs.

Si une étape échoue avant publication, les fichiers de version sont restaurés.
Après publication, ils restent modifiés afin d'être commités. La commande ne
publie jamais un binaire non signé.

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
