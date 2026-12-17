import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://pollingdata.uk",
  output: "static",
  trailingSlash: "never",
  build: {
    format: "file"
  }
});
