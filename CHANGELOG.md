# Journal des évolutions

## 0.2.0 — 2026-12-11

Consolidation après revue de code — « ouvrir, observer, acquitter » :

- la GUI n'acquitte qu'après avoir **observé** l'onglet dans
  `ctx.tabs.list()` ; un échec est retenté puis abandonné avec un toast
  d'erreur après 5 tentatives ;
- le serveur **refuse les demandes pour une session inexistante**
  (`accepted: false`, `reason`) — vérification par `ctx.session.get` du
  SDK, tolérante aux pannes (fail-open) ;
- file bornée : TTL 24 h et plafond de 50 demandes (purge des plus
  anciennes) ;
- clé de serveur portable par la demande (champ `server` optionnel) ;
- polling espacé à 2 s et unique — les événements RPC ne sont pas
  consommés (non vérifiables de façon reproductible côté client) ;
- identifiants de demande aléatoires, typage allégé ;
- validation des sessions par `ctx.session.get` du SDK — fin de la CLI
  embarquée ; forme de refus observée : `Session.NotFoundError` (le
  point compte) ;
- dépôt : `CHANGELOG.md` (ce journal) ; la forme paquet npm est
  écartée pour l'instant — voir « Forme du plugin » au README, elle
  dégraderait l'annonce des features de chargement.

## 0.1.0 — 2026-12-10

Version initiale, validée en session réelle : file de demandes RPC
(`request` / `pending` / `ack`) côté serveur, consommation par la partie
GUI et `ctx.tabs.open` côté client. Bundle GUI pré-construit.
