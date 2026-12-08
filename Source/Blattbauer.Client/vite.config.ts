/// <reference types="node" />
/// <reference types="vitest/config" />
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
	test: {
		// Every Git request of the tests starts git http-backend, which takes about a quarter of a second on Windows, so tests that sync take longer than Vitest's default 5 seconds there.
		testTimeout: 30000,
	},
	server: {
		proxy: {
			"/git-proxy": "http://localhost:5190",
			"/github-app": "http://localhost:5190",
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
