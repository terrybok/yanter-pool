# YANTER — pool de minage Bitcoin Cash

Pool privée pour miner du BCH entre amis, gains partagés au prorata du taux de hash.

| Brique | Rôle |
|---|---|
| `node` | Nœud Bitcoin Cash (BCHN). Télécharge la blockchain et fournit les blocs à miner. |
| `pool` | Moteur [asicseer-pool](https://github.com/cculianu/asicseer-pool) 1.5.4 (GPLv3), paiement SPLNS. |
| `web` | Le site YANTER : tableau de bord, mineurs, blocs, guide de connexion. |
| `caddy` | HTTPS automatique devant le site. |

## Comment les gains sont partagés (SPLNS)

SPLNS est une variante de PPLNS. La pool retient les dernières parts de travail
de chacun (fenêtre de 5 × la difficulté du réseau). Quand un bloc est trouvé,
la récompense est répartie au prorata de ces parts et **payée directement dans
le bloc**, sur l'adresse BCH que chaque mineur utilise comme identifiant.
La pool ne détient jamais l'argent de personne.

- Un paiement n'a lieu que lorsqu'un bloc est trouvé.
- Il est dépensable après 100 confirmations (environ 17 h).
- Les parts trop petites pour être payées sont reportées sur le bloc suivant.

## Ce qu'il faut

- Un **serveur VPS** Linux (Ubuntu ou Debian) : 4 cœurs, 8 Go de RAM, SSD de
  300 Go ou plus (la blockchain BCH pèse de l'ordre de 200 à 250 Go ; vérifiez
  la taille actuelle avant de louer). Un hébergement web mutualisé ne convient pas.
- Un **nom de domaine** dont l'enregistrement A pointe vers l'IP du serveur.
- Une **adresse BCH** à vous pour la pool (frais éventuels et poussières).
- Ports ouverts : `80` et `443` (site), `3333` (mineurs), `8333` (réseau BCH, facultatif).

## Installation

Sur le serveur, installez Docker :

```bash
curl -fsSL https://get.docker.com | sh
```

Copiez ce dossier sur le serveur, puis à l'intérieur :

```bash
cp .env.example .env
```

```bash
nano .env
```

Remplissez `DOMAIN`, `POOL_BCH_ADDRESS` et `RPC_PASSWORD` (un mot de passe long
et aléatoire). Puis lancez tout :

```bash
docker compose up -d --build
```

Le nœud commence à télécharger la blockchain : comptez de plusieurs heures à
un ou deux jours. Pour suivre l'avancement :

```bash
docker compose logs -f --tail 20 node
```

Tant que le nœud n'est pas synchronisé, la pool redémarre en boucle et le site
affiche « Pool hors ligne » : c'est normal. Ensuite :

```bash
docker compose logs --tail 30 pool
```

## Connecter un mineur

| Champ | Valeur |
|---|---|
| URL | `stratum+tcp://votre-domaine:3333` |
| Utilisateur | `votre_adresse_BCH.nom_de_la_machine` |
| Mot de passe | `x` |

Chacun met **sa propre adresse BCH** : c'est elle qui est payée. Utilisez une
adresse d'un portefeuille dont vous détenez les clés.

## Réglages (`.env`)

| Variable | Effet |
|---|---|
| `POOL_FEE` | Frais de pool en %. À `0`, tout va aux mineurs. Au-dessus de 0, le moteur reverse 20 % de ces frais à ses développeurs. |
| `START_DIFF` | Difficulté de départ des mineurs (s'ajuste seule ensuite). |
| `MINER_NAMES` | Surnoms affichés sur le site : `adresse=Yann,adresse=Terry`. |
| `COINBASE_SIG` | Texte inscrit dans les blocs trouvés. |

Après une modification : `docker compose up -d`.

Pour économiser le disque une fois la synchronisation finie, ajoutez la ligne
`-prune=20000` à la commande du service `node` dans `docker-compose.yml`
(le nœud ne garde alors que ~20 Go). Non testé ici.

## À savoir avant de se lancer

- **La chance joue beaucoup.** Le temps moyen pour trouver un bloc vaut
  `difficulté du réseau × 2³² ÷ taux de hash de la pool`. Le site l'affiche.
  Avec quelques centaines de TH/s cela se compte en mois ; avec de petits
  mineurs (type Bitaxe), en dizaines d'années. Entre deux blocs, personne
  ne touche rien.
- **Sauvegardes.** Le dossier `data/pool-logs` contient l'état des parts.
  Le perdre remet les compteurs de partage à zéro.
- **Sécurité.** Ne publiez jamais le fichier `.env`. Le port RPC du nœud
  (8332) n'est pas exposé sur Internet et doit le rester.

## Ce qui a été vérifié, et ce qui ne l'a pas été

Vérifié : le moteur compile à la version figée dans `pool/Dockerfile` ; il
accepte la configuration générée par `pool/entrypoint.sh` ; le site et son API
fonctionnent avec des fichiers de démonstration au format du moteur.

Pas encore vérifié : l'ensemble `docker compose` avec un vrai nœud BCH
synchronisé et un vrai mineur (impossible sans serveur). Les options passées à
l'image `zquestz/bitcoin-cash-node` sont à confirmer au premier lancement.

## Essayer le site sans miner

```bash
python3 dev/make_mock_logs.py /tmp/yanter-demo
```

```bash
POOL_LOG_DIR=/tmp/yanter-demo/logs DATA_DIR=/tmp/yanter-demo/data python3 web/server.py
```

Puis ouvrez http://localhost:8080.
