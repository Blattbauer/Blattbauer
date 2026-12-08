// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, expect, it, vi } from "vitest";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const url = server.createRepository("worksheets");
// GitHub comes back to the start page with the code, after the teacher clicked "Sign in with GitHub" without "stay signed in".
jsdom.reconfigure({ url: `${server.origin}/?code=abc&state=xyz` });
loadPage();
addMissingBrowserApis();
sessionStorage.setItem("blattbauer.signInRequest", JSON.stringify({ state: "xyz", verifier: "verifier", stay: false, purpose: "connect" }));
const realFetch = globalThis.fetch;
/** The fields of each request for a token and each revocation, as the mock's own calls are cleared before the tests. */
const tokenRequests: Record<string, string>[] = [];
const revoked: string[] = [];
vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const address = String(input);
	const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
	if (address === "/github-app/token") {
		tokenRequests.push(Object.fromEntries(init!.body as URLSearchParams));
	}
	if (address === "/github-app/revoke") {
		revoked.push((init!.body as URLSearchParams).get("token")!);
		return new Response(null, { status: 204 });
	}
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		// The test Git server knows only its own token, so each renewed token is that one again.
		"/github-app/token": { access_token: token, expires_in: 28800, refresh_token: `ghr_${tokenRequests.length}` },
		"/github-app/api/user": { id: 42, login: "teacher", name: "Ada Teacher", email: null },
		"/github-app/api/user/installations?per_page=100": { installations: [{ id: 7 }] },
		"/github-app/api/user/installations/7/repositories?per_page=100": { repositories: [{ html_url: url, permissions: { push: true } }] },
	};
	return address in api ? json(api[address]) : realFetch(input, init);
});
await import("./main");
afterAll(() => server.stop());

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = () => element("status").textContent;
const form = element<HTMLFormElement>("repository-form");
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
const settings = () => JSON.parse(localStorage.getItem("blattbauer.settings")!);
const sessionTokens = () => JSON.parse(sessionStorage.getItem("blattbauer.tokens")!);
/** Another tab of Blattbauer, as the browser's channel between tabs sees it. */
const otherTab = new BroadcastChannel("blattbauer");
const heard: { type: string; tokens?: { token: string; refreshToken: string } }[] = [];
otherTab.onmessage = event => heard.push(event.data);

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}. Status: ${status()}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("connects the only storage location straight after signing in, with name and email from the GitHub account", async () => {
	await until(() => status() === "Saved on GitHub", "the first sync");

	expect(tokenRequests).toEqual([{ code: "abc", code_verifier: "verifier", redirect_uri: `${server.origin}/` }]);
	expect(settings()).toEqual({ url, name: "Ada Teacher", email: "42+teacher@users.noreply.github.com", login: "teacher", via: "app", stay: false, session: expect.any(String), token: "" });
	expect(sessionTokens(), "without “stay signed in” the tokens last only as long as the browser session").toMatchObject({ token, refreshToken: "ghr_1" });
	expect(sessionStorage.getItem("blattbauer.signedIn")).toBeNull();
	expect("popoverOpen" in element("settings").dataset).toBe(false);
	expect(server.show("worksheets", "first-steps.md")).toBeDefined();
});

it("shows the connection with the account, and that the sign-in ends with the browser", () => {
	element("open-settings").click();

	expect(element("connection").hidden).toBe(false);
	expect(element("connection-url").textContent).toBe("test/worksheets");
	expect(element("connection-author").textContent).toBe("Ada Teacher");
	expect(element("connection-account").textContent).toBe("Signed in as teacher");
	expect(element<HTMLInputElement>("stay-connected").checked).toBe(false);
	expect(element("stay-hint").textContent).toBe("until you close the browser");
	element("settings").hidePopover();
});

it("gives the tokens of this browser session to a new tab, which keeps its own session", async () => {
	heard.length = 0;
	otherTab.postMessage({ type: "ask", url });
	await until(() => heard.length > 0, "the answer");

	expect(heard).toEqual([{ type: "tokens", url, tokens: { token, refreshToken: "ghr_1", expiresAt: expect.any(Number) } }]);
});

it("renews the token before syncing once it is about to end, and tells the other tabs", async () => {
	heard.length = 0;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
	try {
		element("sync").click();
		await until(() => sessionTokens().refreshToken === "ghr_2", "the renewed token");
		await until(() => status() === "Saved on GitHub", "the sync");

		expect(tokenRequests.at(-1)).toEqual({ refresh_token: "ghr_1" });
		expect(sessionTokens().expiresAt).toBeGreaterThan(Date.now() + 7 * 60 * 60 * 1000);
		expect(heard[0], "a tab that renewed already would answer, as GitHub ends the old refresh token").toEqual({ type: "ask", url });
		expect(heard.slice(1), "GitHub ends the old refresh token, so the other tabs need the new one").toEqual([{ type: "tokens", url, tokens: expect.objectContaining({ refreshToken: "ghr_2" }) }]);
	} finally {
		vi.useRealTimers();
	}
});

it("keeps the sign-in lastingly once “stay signed in” is turned on, and only for the session again once it is off", () => {
	element("open-settings").click();
	const stay = element<HTMLInputElement>("stay-connected");

	stay.click();
	expect(settings()).toMatchObject({ token, refreshToken: "ghr_2", stay: true });
	expect(sessionStorage.getItem("blattbauer.tokens")).toBeNull();
	expect(element("stay-hint").textContent).toBe("until you sign out");

	stay.click();
	expect(settings()).toMatchObject({ token: "", stay: false });
	expect(sessionTokens()).toMatchObject({ token, refreshToken: "ghr_2" });
	element("settings").hidePopover();
});

it("changes the name without signing in again, listing the storage locations with the current one chosen", async () => {
	const requests = tokenRequests.length;
	element("open-settings").click();
	element("edit-connection").click();
	await until(() => form.querySelectorAll("input[type=radio]").length > 0, "the storage locations");

	expect(form.hidden).toBe(false);
	expect(element("signed-in-as").textContent).toBe("Signed in as teacher");
	expect(form.querySelector<HTMLInputElement>("input[type=radio]")!.checked).toBe(true);
	expect(form.querySelector("label")!.textContent).toBe("test/worksheetscurrent");
	expect(element<HTMLDetailsElement>("author").open, "changing the name is why the teacher came").toBe(true);
	expect(element("repository-submit").textContent).toBe("Save");
	expect(element("switch-note").hidden).toBe(true);
	field("name").value = "Ada";
	form.requestSubmit(element<HTMLButtonElement>("repository-submit"));
	await until(() => settings().name === "Ada", "the changed name");

	expect(tokenRequests.length, "no new sign-in").toBe(requests);
	expect(sessionTokens().refreshToken).toBe("ghr_2");
	expect(sessionStorage.getItem("blattbauer.signedIn")).toBeNull();
	await until(() => status() === "Saved on GitHub", "the sync");
});

it("tells when GitHub refuses the storage location although it accepts the sign-in, and tries again on coming back", async () => {
	// GitHub accepts this token for the account, but the test Git server refuses it, as after the app lost access to the repository.
	// Later than the tokens of the renewal before, as only newer tokens are taken over.
	otherTab.postMessage({ type: "tokens", url, tokens: { token: "without-access", refreshToken: "ghr_2", expiresAt: Date.now() + 100 * 3600000 } });
	await until(() => sessionTokens().token === "without-access", "the tokens of the other tab");
	element("sync").click();
	await until(() => status() === "Blattbauer may no longer save into test/worksheets.", "the refused access");

	expect(element("status-hint").textContent).toBe("Not saved on GitHub");
	expect(element("sync").textContent).toBe("What now?");
	element("sync").click();
	expect(element("access-lost").hidden).toBe(false);
	expect(element("access-lost-text").textContent).toContain("Maybe its access was removed on GitHub");
	expect(element<HTMLAnchorElement>("access-again").href).toBe("https://github.com/apps/blattbauer/installations/new");
	expect(element<HTMLAnchorElement>("access-again").target).toBe("_blank");

	otherTab.postMessage({ type: "tokens", url, tokens: { token, refreshToken: "ghr_2", expiresAt: Date.now() + 200 * 3600000 } });
	await until(() => sessionTokens().token === token, "the tokens of the other tab");
	document.dispatchEvent(new Event("visibilitychange"));
	await until(() => status() === "Saved on GitHub", "the sync after giving access again");
	expect(element("sync").textContent).toBe("Update now");
	element("access-lost-cancel").click();
	element("settings").hidePopover();
});

it("signs out by uploading, ending the token at GitHub and deleting the copy in this browser", async () => {
	heard.length = 0;
	element("open-settings").click();
	element("sign-out").click();
	await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the question");

	expect(document.querySelector("dialog.ask-dialog p")!.textContent).toBe("Blattbauer first uploads your changes. Your worksheets stay on GitHub; Blattbauer deletes the copy in this browser and ends its access here.");
	document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
	await until(() => localStorage.getItem("blattbauer.settings") === null, "signing out");
	await until(() => heard.length > 0, "telling the other tabs");

	expect(revoked).toEqual([token]);
	expect(sessionStorage.getItem("blattbauer.tokens")).toBeNull();
	expect(JSON.parse(sessionStorage.getItem("blattbauer.notice")!)).toEqual({ text: "Signed out. The copy in this browser is deleted. If others use this computer, sign out on github.com too.", logout: true });
	expect(heard, "the other tabs must not keep writing into the deleted copy").toEqual([{ type: "changed" }]);
	expect(localStorage.getItem("blattbauer.forget"), "the copy is deleted when the page starts again, before anything opens it").toBe("1");
	otherTab.close();
});
