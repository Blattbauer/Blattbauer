// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, expect, it, vi } from "vitest";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const own = server.createRepository("own");
// Another teacher's copy is closed in this browser; someone signs in again with an account of their own.
jsdom.reconfigure({ url: `${server.origin}/?code=abc&state=xyz` });
loadPage();
addMissingBrowserApis();
localStorage.setItem("blattbauer.settings", JSON.stringify({ url: "https://github.com/test/theirs", name: "Ben", email: "ben@example.com", login: "colleague", via: "app", token: "", stay: false }));
sessionStorage.setItem("blattbauer.signInRequest", JSON.stringify({ state: "xyz", verifier: "verifier", stay: false, purpose: "again" }));
const realFetch = globalThis.fetch;
vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const address = String(input);
	const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		"/github-app/token": { access_token: token, expires_in: 28800, refresh_token: "ghr_1" },
		"/github-app/api/user": { id: 42, login: "teacher", name: "Ada", email: null },
		"/github-app/api/user/installations?per_page=100": { installations: [{ id: 7 }] },
		"/github-app/api/user/installations/7/repositories?per_page=100": { repositories: [{ html_url: own, permissions: { push: true } }] },
	};
	return address in api ? json(api[address]) : realFetch(input, init);
});
await import("./main");
afterAll(() => server.stop());

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = () => element("status").textContent;

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}. Status: ${status()}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("deletes the other teacher's copy only after asking, and goes on with the sign-in once the page started again", async () => {
	await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the question");

	expect(document.querySelector("dialog.ask-dialog p")!.textContent).toBe("This browser holds the worksheets of Ben from test/theirs. Blattbauer deletes them, so you can continue with your own account.");
	document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
	await until(() => localStorage.getItem("blattbauer.settings") === null, "forgetting the other teacher's connection");

	expect(localStorage.getItem("blattbauer.forget")).toBe("1");
	expect(JSON.parse(sessionStorage.getItem("blattbauer.signedIn")!), "the sign-in goes on after starting again").toMatchObject({ token, purpose: "connect" });
	expect(server.show("own", "first-steps.md"), "nothing of the other teacher reaches the own storage location").toBeUndefined();
});
