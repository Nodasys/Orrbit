# Déploiement VPS Orrbit

## Architecture

La production courante est accessible sur `https://vmi3475237.contaboserver.net`.

```text
Internet :80/:443
        |
      Caddy 2.10.2 (TLS, redirection HTTP, WebSocket)
        |
      API Orrbit :4000 (réseau Docker, non publié)
        |
        +-- PostgreSQL 16.10 (réseau interne)
        +-- Redis 7.4.5 + AOF (réseau interne)
        +-- worker média (réseau interne)
```

Les données sont sous `/opt/orrbit/data`, les secrets sous `/opt/orrbit/config` et les
releases sous `/opt/orrbit/releases`. `/opt/orrbit/current` pointe vers la release active.
Les cinq conteneurs utilisent `restart: unless-stopped`. MinIO n'est pas déployé : Orrbit
utilise son stockage local testé, monté dans `/opt/orrbit/data/uploads`.

Seuls SSH, HTTP et HTTPS sont publiés. PostgreSQL, Redis et l'API n'ont aucun port hôte.
HTTP sert la validation ACME et redirige vers HTTPS. Caddy renouvelle le certificat
automatiquement et relaie nativement Socket.IO/WebSocket.

## Configuration

Le modèle sans secret est [`deploy/vps/.env.example`](../deploy/vps/.env.example). La
configuration réelle est `/opt/orrbit/config/.env`, mode `0600`, et ne doit jamais être
copiée dans le dépôt. Les variables essentielles sont :

- `ORRBIT_DOMAIN`, `PUBLIC_BASE_URL`, `APP_BASE_URL` et `CORS_ORIGIN` ;
- `POSTGRES_*`, `DATABASE_URL`, `REDIS_PASSWORD` et `REDIS_URL` ;
- les deux secrets JWT, `ENCRYPTION_MASTER_KEY` et `UPDATER_INTERNAL_TOKEN` ;
- les chemins et rétentions `BACKUP_*` ;
- les paramètres de stockage local et de taille des pièces jointes.

Les valeurs CORS `null` et `http://localhost:5173` couvrent respectivement l'exécutable
Electron (`file://`) et son serveur de développement. Elles n'accordent aucun accès sans
authentification Orrbit.

## Premier déploiement et mises à jour

Depuis Windows PowerShell, à la racine du dépôt :

```powershell
pwsh deploy/vps/deploy.ps1 -Domain vmi3475237.contaboserver.net
```

Le premier passage installe Docker depuis le dépôt officiel, crée l'utilisateur `orrbit`,
génère les secrets, configure UFW, Fail2ban, les mises à jour de sécurité et SSH par clé.
Les passages suivants sautent le bootstrap, créent une archive depuis les fichiers Git,
excluent secrets/caches/données, sauvegardent, construisent seulement l'image API, appliquent
les migrations, attendent les healthchecks et activent atomiquement la nouvelle release.

Le compte `orrbit` appartient au groupe Docker, qui équivaut à un accès root. Il est réservé
au déploiement. L'alias `ssh contabo` reste root par clé uniquement afin de préserver l'accès
existant ; les mots de passe SSH sont désactivés.

Les cinq dernières releases sont conservées. Une migration de base n'est jamais annulée
automatiquement : en cas d'échec, l'image précédente revient, la base reste intacte et le
script signale qu'il faut vérifier la compatibilité.

## Release de l'application Windows

La procédure complète et ses garanties sont décrites dans
[`docs/updates/desktop-releases.md`](./updates/desktop-releases.md).

Une release interne sans certificat et une release stable publique se font avec
des commandes distinctes :

```powershell
npm run release:internal -- 0.1.2 "Internal release notes"
npm run release:stable -- 1.0.0 "Public release notes"
```

Stable exige toujours Authenticode `Valid`. Internal/Development accepte honnêtement
`NotSigned`, mais conserve le manifeste RSA signé, la signature du hash du paquet, SHA-256,
la taille exacte, HTTPS et tous les contrôles de compatibilité. Sans version, la commande
incrémente le patch. Elle exécute les validations dans Windows Sandbox, construit
l'installateur x64, transfère les artefacts atomiquement vers le sous-dossier du canal, publie le manifeste en
dernier, vérifie le feed HTTPS public et le SHA-256 téléchargé, puis crée la GitHub Release
avec l'installateur exact et `windows-installer-validation.json`. La clé privée de manifeste est conservée uniquement dans
`%USERPROFILE%\.orrbit\desktop-update-private.pem` ; elle doit être sauvegardée hors ligne.
`/desktop-updates/manifest.json` reste l'alias historique de Stable. Les feeds canoniques
sont `/desktop-updates/stable/manifest.json` et
`/desktop-updates/development/manifest.json`.

Le `update-worker` décrit dans `docs/updates/` installe les paquets `.tar.gz`
des instances auto-hébergées, notamment Raspberry Pi. Il n'est volontairement
pas utilisé pour remplacer le backend central : les mises à jour du VPS passent
par `deploy/vps/deploy.ps1`, avec sauvegarde, healthchecks et rollback de la
release applicative.

## Exploitation

Définir une fois les raccourcis dans une session SSH :

```bash
current="$(readlink -f /opt/orrbit/current)"
release="${current##*/}"
export ORRBIT_RELEASE="$release"
compose=(docker compose --env-file /opt/orrbit/config/.env -f "$current/deploy/vps/docker-compose.yml")
```

Commandes usuelles :

```bash
"${compose[@]}" ps
"${compose[@]}" logs -f --tail=200 api media-worker caddy
"${compose[@]}" restart
"${compose[@]}" stop
"${compose[@]}" up -d
curl -fsS https://vmi3475237.contaboserver.net/health
```

Ne jamais exécuter `docker compose down -v`. Les journaux Docker tournent à 5 fichiers de
10 Mo par service et journald est borné à 500 Mo / 14 jours.

## Sauvegarde et restauration

L'API déclenche elle-même la sauvegarde quotidienne à `BACKUP_SCHEDULE_UTC` et applique les
rétentions quotidienne, hebdomadaire et mensuelle. Les archives sont chiffrées avec le
fichier `/opt/orrbit/config/backup-passphrase`.

```bash
sudo -u orrbit bash /opt/orrbit/current/deploy/vps/backup.sh manual
sudo -u orrbit bash /opt/orrbit/current/deploy/vps/backup.sh manual --restore-test
sudo -u orrbit bash /opt/orrbit/current/deploy/vps/restore.sh <backup-id>
```

La restauration exige de saisir `RESTORE <backup-id>`, crée d'abord une sauvegarde de
sécurité, arrête l'API et le worker, conserve les copies de récupération puis valide la
santé. Le test `--restore-test` restaure dans une base temporaire et ne remplace jamais la
production.

Une copie sur le même VPS ne protège pas de sa perte. Le point d'extension existant est
`BACKUP_REMOTE_DEST` (destination rclone). Ne l'activer qu'après avoir configuré une
destination hors site et testé une restauration.

## Rollback

```bash
find /opt/orrbit/releases -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r
sudo -u orrbit bash /opt/orrbit/current/deploy/vps/rollback.sh <release-id>
```

Le rollback sauvegarde d'abord, redémarre l'ancienne image et ne revient jamais en arrière
sur les migrations. Si l'ancienne API n'est pas saine, la release courante est restaurée.

## Connexion Electron

La version de production utilise par défaut :

```text
https://vmi3475237.contaboserver.net
```

Il n'est donc plus nécessaire de saisir cette adresse. Le bouton « utiliser une autre
instance » reste disponible dès l'écran de connexion. Le choix est conservé dans
`instance-connection.json`, testé via
`/api/instance/bootstrap`, et utilisé par REST et Socket.IO sans recompilation. Une URL
distante HTTP est refusée dans l'exécutable ; HTTP reste autorisé pour localhost et pour le
build Raspberry explicitement sélectionné. « Utiliser une autre instance » permet de
revenir au backend local.

Après le premier déploiement, récupérer une seule fois le compte administrateur initial :

```bash
sudo cat /opt/orrbit/config/initial-admin-credentials
```

Changer immédiatement ce mot de passe dans Orrbit, puis supprimer ce fichier précis :

```bash
sudo rm -f /opt/orrbit/config/initial-admin-credentials
```

Les autres comptes de démonstration ont reçu des mots de passe aléatoires non conservés.

## Urgence et contrôles

```bash
ssh contabo
ufw status verbose
fail2ban-client status sshd
journalctl -u docker -b --no-pager
docker logs --tail=200 orrbit-api
ss -lntup
docker exec orrbit-postgres pg_isready -U orrbit -d orrbit
```

Ne jamais publier 4000, 5432, 6379, 9000 ou 9001. Ne jamais copier `.env`,
`backup-passphrase` ou les identifiants initiaux dans un ticket ou un journal. Orrbit
chiffre le transport et certaines données au repos selon ses garanties existantes ; ce
déploiement n'ajoute ni ne revendique de chiffrement de bout en bout.
