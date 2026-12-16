import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [tailwindcss(), reactRouter()],
    optimizeDeps: {
      exclude: ["@gaulatti/bleecker"],
    },
    server: {
      // The dev server accepts only the configured frontend host (KOLIBRI_FRONTEND_URL).
      allowedHosts: command === "serve" ? [configuredFrontendHost(env.KOLIBRI_FRONTEND_URL)] : undefined,
    },
    ssr: {
      noExternal: ["@gaulatti/bleecker"],
    },
    resolve: {
      alias: [
        {
          find: "../core.js",
          replacement: "@gaulatti/bleecker/core",
        },
      ],
      tsconfigPaths: true,
    },
  };
});

function configuredFrontendHost(value: string | undefined): string {
  if (!value?.trim()) {
    throw new Error("KOLIBRI_FRONTEND_URL must be set to the frontend origin before starting the dev server");
  }
  try {
    return new URL(value.trim()).hostname;
  } catch {
    throw new Error("KOLIBRI_FRONTEND_URL must be an absolute URL, for example http://localhost:5173");
  }
}
