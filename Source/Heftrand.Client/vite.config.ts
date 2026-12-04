import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vite";

export default defineConfig({
	build: {
		outDir: "../Heftrand.Web/wwwroot",
		emptyOutDir: true,
	},
	server: {
		proxy: {
			"/git-proxy": "http://localhost:5190",
		},
	},
	plugins: [
		VitePWA({
			registerType: "autoUpdate",
			manifest: {
				name: "Heftrand",
				short_name: "Heftrand",
				description: "Create worksheets, keep them as Markdown in Git and print them as PDF.",
				theme_color: "#2f6fdb",
				background_color: "#ffffff",
			},
			workbox: {
				globPatterns: ["**/*.{js,css,html,woff2}"],
				navigateFallbackDenylist: [/^\/git-proxy\//],
				maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
			},
		}),
	],
});
