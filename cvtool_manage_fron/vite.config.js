import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 安全读取环境变量，带默认值
function getEnv(key, defaultValue) {
  try {
    return import.meta.env[key] || defaultValue;
  } catch {
    return defaultValue;
  }
}

const API_PROXY_TARGET = getEnv("VITE_API_PROXY_TARGET", "http://localhost:8080");
const API_PROXY_PATH = getEnv("VITE_API_PROXY_PATH", "/api/v1");

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(getEnv("VITE_PORT", "5174")) || 5174,
    host: getEnv("VITE_HOST", "0.0.0.0"),
    proxy: {
      [API_PROXY_PATH]: {
        target: API_PROXY_TARGET,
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
