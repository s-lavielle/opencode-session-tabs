// Contrat RPC du plugin `session-tabs` — pont entre la partie serveur
// (index.ts) et la partie GUI (`gui-experimental.cjs`, construite depuis
// gui-src/). Ne contient que la définition : importable par les deux
// côtés sans traîner de code d'exécution.
//
// Pourquoi un RPC plutôt qu'un appel direct : les API GUI (ctx.tabs.*)
// n'existent que dans le processus du client graphique. Une session
// d'agent ne peut que *demander* l'ouverture d'un onglet (méthode
// `request`, route HTTP /api/rpc/session-tabs/request) ; la partie GUI
// consomme la file (`pending`) et ouvre l'onglet dans le client
// (`ctx.tabs.open`) avant d'acquitter (`ack`).
import { Rpc } from "@opencode/plugin/rpc"

export const SessionTabs = Rpc.define({
  id: "session-tabs",
  methods: {
    // Demande d'ouverture d'onglet pour une session. `server` (facultatif)
    // donne la clé du serveur côté client ; sans elle, la GUI la devine.
    request: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          focus: { type: "boolean" },
          server: { type: "string" },
        },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          accepted: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["accepted"],
        additionalProperties: false,
      },
    },
    // Demandes en attente de consommation par la partie GUI.
    pending: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                sessionID: { type: "string" },
                focus: { type: "boolean" },
                created: { type: "number" },
              },
              required: ["id", "sessionID", "focus", "created"],
              additionalProperties: false,
            },
          },
        },
        required: ["items"],
        additionalProperties: false,
      },
    },
    // Acquittement : la demande a été ouverte dans le client.
    ack: {
      input: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
  },
  events: {
    // Émis à chaque changement de la file (la GUI relit `pending`).
    changed: {
      schema: {
        type: "object",
        properties: { count: { type: "number" } },
        required: ["count"],
        additionalProperties: false,
      },
    },
  },
})
