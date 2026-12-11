// Plugin `session-tabs` — ouverture d'onglets de sessions dans le client
// graphique, à la demande d'une session d'agent.
//
// Installé par `plugin_config.install` (via `boilersuit asset generate
// --type module` ou la synchro) dans `<config-dir>/plugins/session-tabs/`.
//
// PROBLÈME RÉSOLU : `ctx.tabs.open()` n'existe que dans le processus du
// client graphique (Desktop / UI web) ; aucune route serveur ne commande
// l'ouverture d'un onglet. Une session d'agent peut créer et faire vivre
// d'autres sessions (POST /api/session, …/prompt) mais pas les afficher.
//
// MONTAGE : trois rôles —
// - une session d'agent demande une ouverture (`opencode api post
//   /api/rpc/session-tabs/request --data '{"input":{"sessionID":"ses_…"}}'`) ;
// - ce plugin serveur tient la file des demandes (source de vérité,
//   persistée dans son storage) et l'expose par le contrat RPC ;
// - la partie GUI (`gui-experimental.cjs`, voir gui-src/) relit la file
//   périodiquement, appelle `ctx.tabs.open` dans le client, puis acquitte.
//
// Prototype : file en mémoire persistée, ouverture par session. Les
// variantes (focus, ordre d'onglet, ouverture groupée) viendront si le
// besoin est validé.
import { Plugin } from "@opencode/plugin"
import { SessionTabs } from "./rpc"

type TabRequest = {
  id: string
  sessionID: string
  focus: boolean
  created: number
}

const QUEUE_KEY = "queue"

export default Plugin.define({
  id: "session-tabs",
  async setup(ctx) {
    // File des demandes d'ouverture — seule source de vérité. Persistée
    // pour survivre à un redémarrage du serveur pendant qu'une session
    // attend l'ouverture de son onglet.
    const queue = new Map<string, TabRequest>()
    const save = async (): Promise<void> => {
      try {
        await ctx.storage.set(QUEUE_KEY, JSON.stringify([...queue.values()]))
      } catch {
        /* storage indisponible : la file reste en mémoire */
      }
    }
    try {
      const stored = await ctx.storage.get(QUEUE_KEY)
      if (typeof stored === "string" && stored) {
        for (const item of JSON.parse(stored) as TabRequest[]) queue.set(item.id, item)
      }
    } catch {
      /* stockage illisible : on repart d'une file vide */
    }

    let seq = queue.size
    let rpcReg: any = null
    try {
      rpcReg = await ctx.rpc.register(SessionTabs, {
        request: async (input: any) => {
          const sessionID = String(input?.sessionID ?? "")
          if (!sessionID) return { accepted: false }
          // Une session déjà en file n'est pas re-demandée : la partie GUI
          // ouvrira son onglet une seule fois.
          for (const item of queue.values()) {
            if (item.sessionID === sessionID) return { accepted: true }
          }
          const id = `req-${Date.now()}-${++seq}`
          queue.set(id, {
            id,
            sessionID,
            focus: input?.focus !== false,
            created: Date.now(),
          })
          await save()
          try {
            await rpcReg?.events?.emit?.("changed", { count: queue.size })
          } catch {
            /* événement indicatif : la GUI relit de toute façon la file */
          }
          return { accepted: true }
        },
        pending: async () => ({ items: [...queue.values()] }),
        ack: async (input: any) => {
          queue.delete(String(input?.id ?? ""))
          await save()
          try {
            await rpcReg?.events?.emit?.("changed", { count: queue.size })
          } catch {
            /* idem */
          }
          return { ok: true }
        },
      })
    } catch {
      /* RPC indisponible : rien ne casse ailleurs */
    }
  },
})
