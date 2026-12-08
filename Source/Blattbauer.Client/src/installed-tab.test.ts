// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

// GitHub comes back from installing in the tab the install page opened in, while the first tab has a connection.
jsdom.reconfigure({ url: "https://blattbauer.example/?installation_id=7&setup_action=install" });
loadPage();
addMissingBrowserApis();
localStorage.setItem("blattbauer.settings", JSON.stringify({ url: "https://github.com/teacher/worksheets", token: "ghu_1", name: "Ada", email: "ada@example.com", login: "teacher" }));
const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async input =>
	String(input) === "/github-app" ? new Response(JSON.stringify({ clientId: "Iv23client", slug: "blattbauer" })) : new Response(null, { status: 404 }));
await import("./main");

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

it("sends the teacher back to the tab they came from, without opening the storage location a second time", async () => {
	for (let waited = 0; element("settings-notice").hidden; waited += 50) {
		expect(waited, "the note").toBeLessThan(20000);
		await new Promise(resolve => setTimeout(resolve, 50));
	}
	await new Promise(resolve => setTimeout(resolve, 200));

	expect(element("notice-text").textContent).toBe("Done on GitHub. You can close this tab and continue in the Blattbauer tab you came from.");
	expect("popoverOpen" in element("settings").dataset).toBe(true);
	expect(element("connection").hidden).toBe(true);
	expect(element("start-links").hidden).toBe(true);
	expect(location.search).toBe("");
	expect(fetched.mock.calls.filter(([url]) => String(url).includes("git-proxy")), "two tabs syncing the same copy at once could break it").toEqual([]);
});
