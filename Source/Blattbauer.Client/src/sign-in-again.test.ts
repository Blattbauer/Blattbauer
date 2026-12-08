// @vitest-environment jsdom
import "fake-indexeddb/auto";
import LightningFS from "@isomorphic-git/lightning-fs";
import { afterAll, expect, it, vi } from "vitest";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const url = server.createRepository("worksheets");
server.commit("worksheets", "levers.md", "# Levers\n");
// The sign-in ended, so the teacher clicked "Sign in" in the status bar and comes back from GitHub.
jsdom.reconfigure({ url: `${server.origin}/?code=abc&state=xyz` });
loadPage();
addMissingBrowserApis();
localStorage.setItem("blattbauer.settings", JSON.stringify({ url, name: "Ada", email: "ada@example.com", login: "teacher", via: "app", token: "ended", refreshToken: "ghr_ended", expiresAt: 1, stay: true }));
sessionStorage.setItem("blattbauer.signInRequest", JSON.stringify({ state: "xyz", verifier: "verifier", stay: true, purpose: "again" }));
const revoked: string[] = [];
const realFetch = globalThis.fetch;
vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const address = String(input);
	const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
	if (address === "/github-app/revoke") {
		revoked.push((init!.body as URLSearchParams).get("token")!);
		return new Response(null, { status: 204 });
	}
	const body = address === "/github-app/token" ? Object.fromEntries(init!.body as URLSearchParams) : {};
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		// GitHub ended the old refresh token; the code of the new sign-in gives the token the test Git server knows.
		"/github-app/token": body.code ? { access_token: token, expires_in: 28800, refresh_token: "ghr_new" } : { error: "bad_refresh_token" },
		"/github-app/api/user": { id: 42, login: "teacher", name: "Ada Teacher", email: null },
		"/github-app/api/user/installations?per_page=100": { installations: [{ id: 7 }] },
		"/github-app/api/user/installations/7/repositories?per_page=100": { repositories: [{ html_url: url, permissions: { push: true } }, { html_url: "https://github.com/test/other", permissions: { push: true } }] },
	};
	return address in api ? json(api[address]) : realFetch(input, init);
});
const otherTab = new BroadcastChannel("blattbauer");
const heard: { type: string }[] = [];
otherTab.onmessage = event => heard.push(event.data);
await import("./main");
afterAll(() => {
	otherTab.close();
	server.stop();
});

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = () => element("status").textContent;
const settings = () => JSON.parse(localStorage.getItem("blattbauer.settings")!);

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}. Status: ${status()}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("goes straight back to the worksheets after signing in again, without the list, and tells the other tabs", async () => {
	await until(() => status() === "Saved on GitHub", "the sync with the new sign-in");

	expect(element("repository-form").hidden, "the storage location can still be reached, so there is nothing to choose").toBe(true);
	expect(settings()).toMatchObject({ url, name: "Ada", token, refreshToken: "ghr_new", login: "teacher", stay: true });
	expect(heard).toContainEqual({ type: "tokens", url, tokens: expect.objectContaining({ token, refreshToken: "ghr_new" }) });
	await until(() => element("file-name").textContent === "levers", "the worksheet of the storage location");
});

it("only forgets the sign-in when signing out offline with changes not on GitHub, keeping the copy closed until the teacher signs in again", async () => {
	await until(() => !("opening" in document.body.dataset), "the storage location to be open");
	const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
	const title = element<HTMLInputElement>("title");
	title.value = "Levers, changed offline";
	title.dispatchEvent(new Event("input"));
	element("open-settings").click();
	element("sign-out").click();
	await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the question");

	expect(document.querySelector("dialog.ask-dialog p")!.textContent).toBe("Blattbauer cannot upload your changes right now. It therefore only forgets your sign-in and keeps the worksheets in this browser until you sign in again.");
	document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
	await until(() => settings().token === "", "forgetting the sign-in");
	onLine.mockRestore();

	expect(settings()).toMatchObject({ url, name: "Ada", via: "app", stay: true });
	expect(settings().refreshToken).toBeUndefined();
	expect(revoked).toEqual([token]);
	expect(await new LightningFS("blattbauer").promises.readdir("/repo"), "the copy stays").toContain("levers.md");
	expect(JSON.parse(sessionStorage.getItem("blattbauer.notice")!).text).toBe("Signed out. Your changes that are not on GitHub yet stay in this browser until you sign in again.");
	expect(heard.at(-1), "the other tabs must forget the sign-in too").toEqual({ type: "changed" });
});
