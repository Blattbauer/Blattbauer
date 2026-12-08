// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

// GitHub comes back from installing in the tab the install page opened in, which does not know the sign-in of the first tab.
jsdom.reconfigure({ url: "https://blattbauer.example/?installation_id=7&setup_action=install" });
loadPage();
addMissingBrowserApis();
vi.spyOn(globalThis, "fetch").mockImplementation(async input =>
	String(input) === "/github-app" ? new Response(JSON.stringify({ clientId: "Iv23client", slug: "blattbauer" })) : new Response(null, { status: 404 }));
await import("./main");

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

it("sends the teacher back to the tab they came from to choose the storage location", async () => {
	for (let waited = 0; element("installed").hidden; waited += 50) {
		expect(waited, "the note").toBeLessThan(20000);
		await new Promise(resolve => setTimeout(resolve, 50));
	}

	expect(element("installed").textContent).toBe("Blattbauer is installed. Close this tab and choose your storage location in the Blattbauer tab you came from.");
	expect("popoverOpen" in element("settings").dataset).toBe(true);
	expect(location.search).toBe("");
});
