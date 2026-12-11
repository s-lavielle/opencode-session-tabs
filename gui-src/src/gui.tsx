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
// Données : uniquement par le pont RPC du plugin. La file vit côté
// serveur (storage du plugin), jamais devinée côté UI. Lecture en fetch
// direct : `ctx.client` se résout côté web sur un client de repli qui
// refuse tout appel (« The server that runs this plugin is unavailable »)
// — la route HTTP /api/rpc/session-tabs/*, elle, authentifie avec les
// identifiants de la page.
import { Command, Plugin } from "@opencode/plugin/gui"

type TabRequest = {
  id: string
  sessionID: string
  focus: boolean
  created: number
}

const RPC = "/api/rpc/session-tabs"

const definition = Plugin.define({
  i18n: {
    en: {
      "command.open": "Open pending session tabs",
      "toast.opened": "Session opened in a tab",
    },
    fr: {
      "command.open": "Ouvrir les onglets de sessions en attente",
      "toast.opened": "Session ouverte dans un onglet",
    },
  },
})

export default Plugin.define({
  ...definition,
  setup(ctx) {
    // Clé du serveur qui porte les sessions : celle d'une session déjà
    // montée dans le client, sinon l'app serveur elle-même (« sidecar »),
    // sinon le premier serveur listé.
    const resolveServer = (): string | undefined => {
      const fromSession = ctx.sessions.list().find((s) => s.server)?.server?.id
      if (fromSession) return fromSession
      const ids = ctx.servers.list()
      return ids.find((id) => id === "sidecar") ?? ids[0]
    }

    const rpc = async (method: string, input: unknown): Promise<any | null> => {
      const res = await fetch(`${RPC}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input }),
        credentials: "same-origin",
      })
      if (!res.ok) return null
      const body: any = await res.json()
      return body?.output ?? null
    }

    // Une passe : lit la file, ouvre les onglets, acquitte. Jamais
    // bloquant — un échec réseau est repris à la passe suivante.
    let running = false
    const poll = async (): Promise<void> => {
      if (running) return
      running = true
      try {
        const out = await rpc("pending", {})
        const items: TabRequest[] = out?.items ?? []
        for (const item of items) {
          const server = resolveServer()
          if (!server) continue
          // Une session déjà ouverte garde son onglet : l'appel est
          // idempotent, y compris après rechargement de la fenêtre.
          ctx.tabs.open({ server, id: item.sessionID }, { focus: item.focus })
          await rpc("ack", { id: item.id })
          ctx.toast.show({ title: ctx.t("toast.opened") })
        }
      } catch {
        /* serveur injoignable : repris à la passe suivante */
      } finally {
        running = false
      }
    }

    const timer = setInterval(() => void poll(), 1000)
    void poll()

    // Relecture à la demande, depuis la palette de commandes.
    ctx.add(
      Command,
      (): Command => ({
        id: "open-pending",
        title: ctx.t("command.open"),
        run: () => void poll(),
      }),
    )

    return () => clearInterval(timer)
  },
})
