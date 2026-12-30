import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-vue"],
  manifestVersion: 3,
  manifest: {
    name: "PageEase",
    description: "A privacy-first web experience enhancer.",
    permissions: ["storage", "activeTab", "scripting"],
    optional_host_permissions: ["http://*/*", "https://*/*"],
  },
  zip: {
    artifactTemplate: "pageease-chrome-mv3-{{version}}.zip",
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
