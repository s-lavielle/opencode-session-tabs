# opencode-session-tabs

Ouvrir une session OpenCode dans un **onglet** de l'interface graphique,
à la demande d'une session d'agent.

Quand un agent crée et fait vivre d'autres sessions (l'API serveur
`POST /api/session`, `…/prompt`, `…/message` le permet), il ne peut pas
les **afficher** : `ctx.tabs.open()` n'existe que dans le processus du
client, et aucune route serveur ne commande l'ouverture d'un onglet. Ce
plugin fait le pont — c'est la pièce qui manquait pour orchestrer
plusieurs sessions interactives depuis une session mère.

## Principe

```
session d'agent ──POST /api/rpc/session-tabs/request──▶ plugin serveur (file)
                                                          │
                     plugin GUI (poll ~1 s) ◀── pending ──┘
                          │
                          ├──▶ ctx.tabs.open({server, id})   → onglet ouvert
                          └──▶ ack                           → file purgée
```

- **Partie serveur** (`index.ts`) : une file de demandes d'ouverture,
  dédupliquée par session, persistée dans le storage du plugin, exposée
  par un contrat RPC (`request` / `pending` / `ack`, événement `changed`).
- **Partie GUI** (`gui-src/` → `gui-experimental.cjs`) : relit la file
  périodiquement, ouvre l'onglet (`ctx.tabs.open` — idempotent, une
  session déjà ouverte garde son onglet), acquitte.

## Installation

1. copier ce répertoire dans `<config-dir>/plugins/session-tabs/` ;
2. ajouter `"./plugins/session-tabs"` au tableau `plugins` de
   l'`opencode.jsonc` ;
3. redémarrage inutile : la config et les plugins se rechargent à chaud.

Vérification : `opencode api get /api/plugin` doit lister `session-tabs`
avec les features `server`, `rpc`, `gui`.

## Usage

Depuis n'importe quelle session d'agent (ou un script) :

```sh
opencode api post /api/rpc/session-tabs/request \
  --data '{"input":{"sessionID":"ses_…","focus":false}}'
```

La demande est mise en file, puis consommée par le client : l'onglet
apparaît en quelques secondes. Sans le plugin, la session créée existe
mais reste à ouvrir à la main dans la liste des sessions.

## Support par client

| Client | Plugins GUI | Ouverture d'onglets |
|---|---|---|
| OpenCode Desktop | natif | ✅ |
| UI web (≤ 2.3.2) | nécessite le patch du pont web (les plugins GUI ne se chargent pas sans lui) | ✅ avec le patch |
| CLI / TUI | non chargés (extension différente : `./tui`) | ❌ — la file reste en attente |

Le plugin doit être installé sur le serveur auquel le client est
connecté (les requêtes RPC sont relatives à la page).

## Développement

La partie GUI se construit depuis `gui-src/` :

```sh
cd gui-src && npm install && npm run build   # → ../gui-experimental.cjs
```

Le bundle CommonJS unique est **pré-construit et commité** : l'app ne
charge pas de second chunk. Les modules fournis par l'app
(`@opencode/plugin/gui`, `solid-js`, `effect`) restent externes.

### Forme du plugin

Le plugin se charge en **répertoire local** : `index.ts` (serveur),
`rpc.ts` (contrat) et `gui-experimental.cjs` (GUI) à la racine. C'est la
forme qui fait annoncer les trois features (`server`, `rpc`, `gui`) par
le serveur — l'ajout d'un `package.json` avec `exports` les fait
déclarer autrement par le chargeur et masque `rpc`. La forme **paquet
npm** (avec ses entrées compilées) viendra le jour d'une publication :
`opencode plugin add`.

## Protocole d'ouverture

Ouvrir, **observer**, acquitter : la demande n'est acquittée qu'une fois
l'onglet visible dans `ctx.tabs.list()` — un échec silencieux (clé de
serveur fausse, session disparue) ne consomme pas la demande, qui est
retentée à la passe suivante puis abandonnée avec un toast d'erreur
après 5 tentatives.

Côté serveur, une demande pour une session inexistante est refusée
(`accepted: false`, `reason: "session inconnue"`) ; la vérification
elle-même est tolérante aux pannes — si elle ne peut pas s'exécuter, la
demande est acceptée et la GUI sait signaler une ouverture qui
n'aboutit pas.

## Limites connues

- la clé de serveur est suggérée par la demande (champ `server`
  optionnel), sinon devinée (session montée ou `sidecar`) : non
  éprouvé en multi-serveurs ;
- le polling est la voie unique (2 s) : les événements RPC (`changed`)
  ne sont pas consommés — leur nom n'est pas vérifiable de façon
  reproductible côté client ;
- les requêtes RPC sont relatives à la page : le plugin doit tourner sur
  le serveur auquel le client est connecté ;
- API GUI **expérimentale** (`./gui-experimental`) : les signatures
  peuvent bouger entre versions d'OpenCode.

## Licence

MIT — voir [LICENSE](LICENSE).
