/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vite";

export default defineConfig({
	define: {
		__VERSION__: JSON.stringify(execFileSync("git", ["log", "-1", "--format=%cs · %h"], { encoding: "utf8" }).trim()),
	},
	build: {
		outDir: "../Blattbauer.Web/wwwroot",
		emptyOutDir: true,
		license: { fileName: "licenses.json" },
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
				name: "Blattbauer",
				short_name: "Blattbauer",
				description: "Create worksheets, keep them as Markdown in Git and print them as PDF.",
				theme_color: "#07551b",
				background_color: "#ffffff",
				icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
			},
			workbox: {
				globPatterns: ["**/*.{js,css,html,woff2,svg,json}"],
				navigateFallbackDenylist: [/^\/git-proxy\//],
				maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
			},
		}),
	],
});
