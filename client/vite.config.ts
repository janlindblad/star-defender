import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths so the built client works when served from /play/ by the game server.
  base: "./",
  // Listen on the network so other machines can open the dev client.
  server: { host: true },
});
