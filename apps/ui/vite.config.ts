import { defineConfig } from "vite";
export default defineConfig({
  resolve: { alias: { events: "events/" } },
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["@cornerstonejs/dicom-image-loader"],
    include: ["dicom-parser"],
  },
});
