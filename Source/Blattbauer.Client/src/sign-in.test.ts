// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, expect, it, vi } from "vitest";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const url = server.createRepository("worksheets");
// GitHub comes back to the start page with the code, after the teacher clicked "Sign in with GitHub" on a worksheet.
jsdom.reconfigure({ url: `${server.origin}/?code=abc&state=xyz` });
loadPage();
addMissingBrowserApis();
sessionStorage.setItem("blattbauer.signInRequest", JSON.stringify({ state: "xyz", verifier: "verifier" }));
sessionStorage.setItem("blattbauer.signInReturn", "/library/Fractions");
const realFetch = globalThis.fetch;
/** The fields of each request for a token, as the mock's own calls are cleared before the tests. */
const tokenRequests: Record<string, string>[] = [];
vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const address = String(input);
	const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
	if (address === "/github-app/token") {
		tokenRequests.push(Object.fromEntries(init!.body as URLSearchParams));
	}
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		// The test Git server knows only its own token, so each renewed token is that one again.
		"/github-app/token": { access_token: token, expires_in: 28800, refresh_token: `ghr_${tokenRequests.length}` },
		"https://api.github.com/user": { id: 42, login: "teacher", name: "Ada Teacher", email: null },
		"https://api.github.com/user/installations?per_page=100": { installations: [{ id: 7 }] },
		"https://api.github.com/user/installations/7/repositories?per_page=100": { repositories: [{ html_url: url, permissions: { push: true } }] },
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

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}. Status: ${status()}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("lists the storage locations Blattbauer is installed on after signing in, with name and email from the GitHub account", async () => {
	await until(() => form.querySelectorAll("input[type=radio]").length > 0, "the storage locations");

	expect(location.pathname, "the address the teacher left for GitHub").toBe("/library/Fractions");
	expect("popoverOpen" in element("settings").dataset).toBe(true);
	expect(element("sign-in").hidden).toBe(true);
	expect(element("connection-form").hidden).toBe(true);
	expect(form.querySelector<HTMLInputElement>("input[type=radio]")!.checked, "the only storage location").toBe(true);
	expect(form.querySelector("label")!.textContent).toBe("test/worksheets");
	expect(field("name").value).toBe("Ada Teacher");
	expect(field("email").value).toBe("42+teacher@users.noreply.github.com");
	expect(element<HTMLAnchorElement>("install-link").href).toBe("https://github.com/apps/blattbauer/installations/new?suggested_target_id=42");
	expect(tokenRequests).toEqual([{ code: "abc", code_verifier: "verifier", redirect_uri: `${server.origin}/` }]);
});

it("connects the chosen storage location with the token of the sign-in", async () => {
	form.requestSubmit(element<HTMLButtonElement>("repository-submit"));
	await until(() => status() === "Saved on GitHub", "the first sync");

	expect(settings()).toMatchObject({ url, token, name: "Ada Teacher", email: "42+teacher@users.noreply.github.com", refreshToken: "ghr_1" });
	expect(sessionStorage.getItem("blattbauer.signedIn"), "the sign-in now lives in the settings").toBeNull();
	expect("popoverOpen" in element("settings").dataset).toBe(false);
	expect(server.show("worksheets", "first-steps.md")).toBeDefined();
});

it("renews the token before syncing once it is about to end", async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
	try {
		element("sync").click();
		await until(() => settings().refreshToken === "ghr_2", "the renewed token");
		await until(() => status() === "Saved on GitHub", "the sync");

		expect(tokenRequests.at(-1)).toEqual({ refresh_token: "ghr_1" });
		expect(settings().expiresAt).toBeGreaterThan(Date.now() + 7 * 60 * 60 * 1000);
	} finally {
		vi.useRealTimers();
	}
});

it("keeps the refresh token when only the name changes in the access token form", async () => {
	element("open-settings").click();
	element("edit-connection").click();
	expect(element("sign-in").hidden, "signing in again is offered first").toBe(false);
	element("use-token").click();
	const tokenForm = element<HTMLFormElement>("connection-form");
	(tokenForm.elements.namedItem("name") as HTMLInputElement).value = "Ada";
	tokenForm.requestSubmit(element<HTMLButtonElement>("connection-submit"));
	await until(() => settings().name === "Ada", "the changed name");

	expect(settings().refreshToken).toBe("ghr_2");
});
