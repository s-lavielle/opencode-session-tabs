// Build de la partie GUI du plugin `session-tabs`.
//
// Le preset `gui()` de `@opencode/plugin/gui/vite` compile le JSX Solid
// et émet UN fichier CommonJS (`../gui-experimental.cjs`) : l'app ne
// charge pas de second chunk. Les modules fournis par l'app
// (@opencode/*, solid-js, effect) restent externes.
import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

export default defineConfig({
  plugins: [gui({ entry: "src/gui.tsx", outFile: "../gui-experimental.cjs" })],
})
