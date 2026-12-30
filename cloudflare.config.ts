import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "official",
		compatibilityDate: "2026-04-14",
		workersDev: false,
		previewUrls: false,
		assets: {
			notFoundHandling: "single-page-application",
		},
	},
});
