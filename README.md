# GEOTERYAN — pool de minage DigiByte

GEO + TER + YAN : la pool de Geoffroy, Terry et Yann.

Pool privée pour miner du DGB (algorithme SHA-256) entre amis, gains partagés
au prorata du taux de hash. Pensée pour de petites machines type NerdQaxe++.

| Brique | Rôle |
|---|---|
| `node` | Nœud DigiByte Core. Télécharge la blockchain, fournit les blocs à miner, détient le portefeuille de la pool. |
| `db` | Base PostgreSQL : parts, soldes, blocs, paiements. |
| `miningcore` | Moteur de pool [Miningcore](https://github.com/blackmennewstyle/miningcore) (licence MIT), partage PPLNS. |
| `web` | Le site GEOTERYAN : tableau de bord, mineurs, soldes, blocs, paiements, guide de connexion. |
| `caddy` | HTTPS automatique devant le site. |

La version Bitcoin Cash d'origine (asicseer-pool, SPLNS) est conservée dans la branche `bch`.

## Comment les gains sont partagés (PPLNS)

La pool retient les dernières parts de travail de chacun. Quand un bloc est
trouvé puis confirmé par le réseau, sa récompense est répartie au prorata de
ces parts et ajoutée au **solde** de chaque mineur. Dès qu'un solde atteint
le minimum (`MIN_PAYMENT`, 10 DGB par défaut), la pool l'envoie
automatiquement sur l'adresse DGB du mineur.

**Important :** entre le bloc et le paiement, les DGB sont sur le portefeuille
de la pool, sur le serveur. Celui qui administre le serveur en a la garde.

## Ce qu'il faut

- Un **serveur VPS** Ubuntu 24.04 : 2 cœurs, 8 Go de RAM, 100 Go de disque
  (la blockchain DigiByte pèse environ 40 Go). Un hébergement web mutualisé ne convient pas.
- Facultatif : un **nom de domaine** dont l'enregistrement A pointe vers l'IP du serveur
  (site en HTTPS). Sans domaine, le site est servi en HTTP sur l'adresse IP.
- Ports ouverts : `80` et `443` (site), `3333` (mineurs), `12024` (réseau DigiByte, facultatif).

## Installation

Sur le serveur, installez Docker :

```bash
curl -fsSL https://get.docker.com | sh
```

Récupérez le projet :

```bash
git clone https://github.com/terrybok/yanter-pool && cd yanter-pool
```

Créez la configuration :

```bash
cp .env.example .env
```

```bash
nano .env
```

Remplissez `RPC_PASSWORD` et `DB_PASSWORD` (deux mots de passe longs et
aléatoires), et `DOMAIN` si vous avez un nom de domaine. Laissez
`POOL_DGB_ADDRESS` vide. Puis lancez tout :

```bash
docker compose up -d --build
```

La première construction prend une dizaine de minutes. Ensuite le nœud
télécharge la blockchain (plusieurs heures). Pour suivre :

```bash
docker compose logs -f --tail 20 node
```

Pendant la synchronisation, le site affiche « Pool hors ligne » : c'est
normal. Quand elle est finie, vérifiez la pool :

```bash
docker compose logs --tail 40 miningcore
```

## Sauvegarder le portefeuille (à faire tout de suite)

Au premier démarrage, le nœud crée un portefeuille `yanter` (nom technique hérité
du premier nom de la pool, à ne pas changer) et l'adresse de la
pool (visible dans `data/shared/pool-address`). Ce portefeuille reçoit les
récompenses avant redistribution. **S'il est perdu, les DGB en attente le sont aussi.**

```bash
docker compose exec node digibyte-cli -datadir=/data -rpcport=14022 -rpcuser=VOTRE_RPC_USER -rpcpassword=VOTRE_RPC_PASSWORD -rpcwallet=yanter backupwallet /data/yanter-wallet-backup.dat
```

Copiez ensuite `data/node/yanter-wallet-backup.dat` hors du serveur, en lieu sûr.

## Connecter un mineur (NerdQaxe++)

| Champ | Valeur |
|---|---|
| Stratum URL | `votre-domaine` ou l'adresse IP du serveur |
| Port | `3333` |
| Utilisateur | `votre_adresse_DGB.nom_de_la_machine` |
| Mot de passe | `x` |

Chacun met **sa propre adresse DGB** : c'est elle qui est payée.

## Réglages (`.env`)

| Variable | Effet |
|---|---|
| `POOL_FEE` + `FEE_ADDRESS` | Frais de pool en % (1 % par défaut) et adresse DGB qui les reçoit. Sans `FEE_ADDRESS`, aucun frais n'est prélevé. |
| `MIN_PAYMENT` | Solde à partir duquel un mineur est payé automatiquement. |
| `START_DIFF` | Difficulté de départ des mineurs (s'ajuste seule ensuite). |
| `MINER_NAMES` | Surnoms affichés sur le site : `adresse=Yann,adresse=Geoffroy`. |

Après une modification : `docker compose up -d`.

## À savoir

- **Fréquence des blocs.** Avec ~15 TH/s et un réseau SHA-256 autour de
  40 PH/s (relevé de juillet 2026), comptez un bloc tous les 2 à 3 jours en
  moyenne, avec de fortes variations. Le site affiche l'estimation à jour.
- **Sauvegardes.** Outre le portefeuille, le dossier `data/db` contient les
  soldes de chacun.
- **Sécurité.** Ne publiez jamais `.env`. Les ports du nœud (14022), de la base
  et de l'API Miningcore ne sont pas exposés sur Internet et doivent le rester.

## Ce qui a été vérifié, et ce qui ne l'a pas été

Vérifié : Miningcore contient bien la monnaie `digibyte-sha256` et un exemple
de configuration dont celle de GEOTERYAN est tirée ; le schéma de base de données
se charge dans PostgreSQL 16 ; le site et son API fonctionnent contre une
fausse API reproduisant les réponses de Miningcore ; l'archive DigiByte Core
indiquée dans `node/Dockerfile` existe.

Pas encore vérifié : l'ensemble `docker compose` avec un vrai nœud DigiByte
synchronisé et un vrai mineur. En particulier la construction de l'image
Miningcore (elle reprend le Dockerfile officiel du projet), la création automatique du
portefeuille par `node/entrypoint.sh`, et le calcul du temps moyen par bloc
(il suppose que le nœud renvoie la difficulté SHA-256). À contrôler au
premier lancement.

## Essayer le site sans miner

```bash
python3 dev/mock_miningcore.py /tmp/yanter-demo
```

Dans un autre terminal :

```bash
MC_API=http://localhost:4000 DATA_DIR=/tmp/yanter-demo python3 web/server.py
```

Puis ouvrez http://localhost:8080.
