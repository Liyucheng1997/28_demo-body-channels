import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

// Keep the original high-resolution source and legacy demo models locally.
// The prepared GLB is the only public asset used by the viewer.
export default defineConfig({
  build: { copyPublicDir: false },
  plugins: [
    {
      name: "atlas-models",
      apply: "build",
      buildStart() {
        const fileName = "models/atlas.glb";
        this.emitFile({
          type: "asset",
          fileName,
          source: readFileSync(new URL("./public/" + fileName, import.meta.url)),
        });
      },
    },
  ],
});
