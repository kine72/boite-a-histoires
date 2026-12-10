import { defineConfig } from "vite";
export default defineConfig({
  base: "/boite-a-histoires/",
  define: { __BUILD_DATE__: JSON.stringify(new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })) },
});
