// Plugin `session-tabs` — ouverture d'onglets de sessions dans le client
// graphique, à la demande d'une session d'agent.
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
//   périodiquement, ouvre l'onglet dans le client, vérifie qu'il est bien
//   apparu, puis acquitte.
import { Plugin } from "@opencode/plugin"
import { SessionTabs } from "./rpc"
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const exec = promisify(execFile)

type TabRequest = {
  id: string
  sessionID: string
  // Clé du serveur côté client (« sidecar », URL…) — facultative : la
  // GUI la respecte, sinon elle devine (session montée, puis sidecar).
  server?: string
  focus: boolean
  created: number
}

// Événements du contrat : émis quand la file change (indicatifs — la GUI
// relit de toute façon la file).
type Emitter = { events?: { emit(type: string, data: unknown): Promise<void> } }

const QUEUE_KEY = "queue"

// Vie de la file : une demande trop ancienne ne concerne plus personne
// (fenêtre fermée, session partie) ; sans plafond, un client sans partie
// GUI — CLI — la ferait croître indéfiniment.
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_QUEUE = 50

// Forme d'un identifiant de session OpenCode.
const SESSION_ID = /^ses_[A-Za-z0-9]+$/

// Une session demandée existe-t-elle ? `null` = vérification impossible
// (CLI absente, serveur injoignable) : la demande est alors acceptée —
// la GUI sait signaler une ouverture qui n'aboutit pas.
async function sessionExists(sessionID: string): Promise<boolean | null> {
  if (!SESSION_ID.test(sessionID)) return false
  try {
    const { stdout } = await exec("opencode", ["api", "get", `/api/session/${sessionID}`], {
      timeout: 10_000,
    })
    const parsed = JSON.parse(stdout || "{}")
    return parsed?.data?.id === sessionID
  } catch (err) {
    // 404 explicite = la session n'existe pas. Tout le reste (CLI
    // absente, service injoignable) = vérification impossible : la
    // demande est acceptée — la GUI sait signaler une ouverture qui
    // n'aboutit pas.
    const e = err as { stdout?: string; stderr?: string }
    const out = `${e?.stdout ?? ""}${e?.stderr ?? ""}`
    return out.includes("SessionNotFoundError") ? false : null
  }
}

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

    // Purge : TTL puis plafond (les plus anciennes sortent d'abord).
    const purge = (): void => {
      const now = Date.now()
      for (const [id, item] of queue) {
        if (now - item.created > MAX_AGE_MS) queue.delete(id)
      }
      while (queue.size > MAX_QUEUE) {
        const oldest = queue.keys().next().value
        if (oldest === undefined) break
        queue.delete(oldest)
      }
    }

    let rpcReg: Emitter | null = null
    const emitChanged = async (): Promise<void> => {
      try {
        await rpcReg?.events?.emit?.("changed", { count: queue.size })
      } catch {
        /* événement indicatif : la GUI relit de toute façon la file */
      }
    }

    try {
      rpcReg = (await ctx.rpc.register(SessionTabs, {
        request: async (input: unknown) => {
          const req = (input ?? {}) as { sessionID?: unknown; focus?: unknown; server?: unknown }
          const sessionID = String(req.sessionID ?? "")
          if (!sessionID) return { accepted: false, reason: "sessionID absent" }
          const exists = await sessionExists(sessionID)
          if (exists === false) return { accepted: false, reason: "session inconnue" }
          // Une session déjà en file n'est pas re-demandée : la partie GUI
          // ouvrira son onglet une seule fois.
          for (const item of queue.values()) {
            if (item.sessionID === sessionID) return { accepted: true }
          }
          purge()
          const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          queue.set(id, {
            id,
            sessionID,
            server: typeof req.server === "string" && req.server ? req.server : undefined,
            focus: req.focus !== false,
            created: Date.now(),
          })
          await save()
          await emitChanged()
          return { accepted: true }
        },
        pending: async () => {
          purge()
          return { items: [...queue.values()] }
        },
        ack: async (input: unknown) => {
          const req = (input ?? {}) as { id?: unknown }
          queue.delete(String(req.id ?? ""))
          await save()
          await emitChanged()
          return { ok: true }
        },
      })) as Emitter
    } catch {
      /* RPC indisponible : rien ne casse ailleurs */
    }
  },
})
