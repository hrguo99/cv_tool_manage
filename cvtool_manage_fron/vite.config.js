import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    host: "0.0.0.0",
    proxy: {
      "/api/v1": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, "/");
          if (!normalizedId.includes("node_modules")) return undefined;
          if (
            normalizedId.includes("/react/") ||
            normalizedId.includes("/react-dom/") ||
            normalizedId.includes("/scheduler/")
          ) return "vendor-react";
          if (normalizedId.includes("recharts") || normalizedId.includes("d3-") || normalizedId.includes("victory-vendor")) return "vendor-charts";
          if (normalizedId.includes("lucide-react")) return "vendor-icons";
          if (normalizedId.includes("jszip") || normalizedId.includes("pako") || normalizedId.includes("readable-stream")) return "vendor-zip";
          return "vendor";
        },
      },
    },
  },
});
