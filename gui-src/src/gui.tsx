// Partie GUI du plugin `session-tabs` — ouverture des onglets demandés.
//
// Construite par gui-src/ (`npm run build`) en `gui-experimental.cjs` à
// la racine du plugin : le chargeur de plugins locaux d'OpenCode prend ce
// fichier (API GUI expérimentale, Desktop et onglet web ≥ v2.2.0).
//
// Rôle unique : consommer la file du pont RPC (`rpc.ts`, tenue par la
// partie serveur) et appeler `ctx.tabs.open` dans le client graphique —
// seule porte d'entrée des onglets depuis une session d'agent.
//
// Protocole d'ouverture : ouvrir, **observer**, acquitter. L'onglet n'est
// confirmé (acquitté + toast) qu'une fois visible dans `ctx.tabs.list()`
// — un échec silencieux (clé de serveur fausse, session disparue) ne
// consomme pas la demande : elle est retentée à la passe suivante, puis
// abandonnée avec un toast d'erreur après MAX_ATTEMPTS.
//
// Données : uniquement par le pont RPC du plugin. La file vit côté
// serveur (storage du plugin), jamais devinée côté UI. Lecture en fetch
// direct : `ctx.client` se résout côté web sur un client de repli qui
// refuse tout appel (« The server that runs this plugin is unavailable »)
// — la route HTTP /api/rpc/session-tabs/*, elle, authentifie avec les
// identifiants de la page (donc : même serveur que la page).
import { Command, Plugin } from "@opencode/plugin/gui"

type TabRequest = {
  id: string
  sessionID: string
  server?: string
  focus: boolean
  created: number
}

const RPC = "/api/rpc/session-tabs"
const POLL_MS = 2000
const MAX_ATTEMPTS = 5

const definition = Plugin.define({
  i18n: {
    en: {
      "command.open": "Open pending session tabs",
      "toast.opened": "Session opened in a tab",
      "toast.failed": "Could not open the session in a tab",
    },
    fr: {
      "command.open": "Ouvrir les onglets de sessions en attente",
      "toast.opened": "Session ouverte dans un onglet",
      "toast.failed": "Impossible d'ouvrir la session dans un onglet",
    },
  },
})

export default Plugin.define({
  ...definition,
  setup(ctx) {
    // Clé du serveur qui porte les sessions : celle suggérée par la
    // demande, sinon celle d'une session déjà montée dans le client,
    // sinon l'app serveur elle-même (« sidecar »), sinon la première
    // listée.
    const resolveServer = (hint?: string): string | undefined => {
      if (hint && ctx.servers.get(hint)) return hint
      const fromSession = ctx.sessions.list().find((s) => s.server)?.server?.id
      if (fromSession) return fromSession
      const ids = ctx.servers.list()
      return ids.find((id) => id === "sidecar") ?? ids[0]
    }

    const rpc = async (method: string, input: unknown): Promise<unknown> => {
      const res = await fetch(`${RPC}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input }),
        credentials: "same-origin",
      })
      if (!res.ok) return null
      const body = (await res.json()) as { output?: unknown }
      return body?.output ?? null
    }

    // Tentatives d'ouverture par demande : au-delà de MAX_ATTEMPTS la
    // demande est abandonnée (acquittée) avec un toast d'erreur.
    const attempts = new Map<string, number>()
    const tabShown = (sessionID: string): boolean =>
      ctx.tabs.list().some((tab) => tab.session?.id === sessionID)

    // Une passe : lit la file, ouvre ce qui doit l'être, confirme ce qui
    // l'est. Jamais bloquant — un échec réseau est repris à la passe
    // suivante.
    let running = false
    const poll = async (): Promise<void> => {
      if (running) return
      running = true
      try {
        const out = (await rpc("pending", {})) as { items?: TabRequest[] } | null
        const items: TabRequest[] = out?.items ?? []
        for (const item of items) {
          // Onglet observé : c'est bon — acquittement et confirmation.
          if (tabShown(item.sessionID)) {
            await rpc("ack", { id: item.id })
            attempts.delete(item.id)
            ctx.toast.show({ title: ctx.t("toast.opened") })
            continue
          }
          const tried = attempts.get(item.id) ?? 0
          if (tried >= MAX_ATTEMPTS) {
            // Toujours rien : la demande est perdue (session disparue,
            // serveur introuvable). On n'empile pas les tentatives.
            await rpc("ack", { id: item.id })
            attempts.delete(item.id)
            ctx.toast.show({ title: ctx.t("toast.failed") })
            continue
          }
          const server = resolveServer(item.server)
          if (!server) continue
          // Une session déjà ouverte garde son onglet : l'appel est
          // idempotent, y compris après rechargement de la fenêtre.
          ctx.tabs.open({ server, id: item.sessionID }, { focus: item.focus })
          attempts.set(item.id, tried + 1)
        }
      } catch {
        /* serveur injoignable : repris à la passe suivante */
      } finally {
        running = false
      }
    }

    const timer = setInterval(() => void poll(), POLL_MS)
    void poll()

    // Relance sur l'événement `changed` du RPC, quand le client le
    // consomme — le polling reste la voie fiable (le client web ne
    // consomme pas toujours les événements de plugin).
    let unsubscribe: (() => void) | undefined
    try {
      const data = ctx.servers.get(resolveServer() ?? "")?.data
      unsubscribe = data?.on?.("rpc.session-tabs.changed", () => void poll())
    } catch {
      /* événements indisponibles : le polling suffit */
    }

    // Relecture à la demande, depuis la palette de commandes.
    ctx.add(
      Command,
      (): Command => ({
        id: "open-pending",
        title: ctx.t("command.open"),
        run: () => void poll(),
      }),
    )

    return () => {
      clearInterval(timer)
      try {
        unsubscribe?.()
      } catch {
        /* rien à nettoyer */
      }
    }
  },
})
