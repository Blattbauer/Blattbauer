// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

// GitHub comes back from installing the app, which the teacher signed in for before, but without choosing a repository.
jsdom.reconfigure({ url: "https://blattbauer.example/?installation_id=7&setup_action=install" });
loadPage();
addMissingBrowserApis();
sessionStorage.setItem("blattbauer.signedIn", JSON.stringify({ token: "ghu_1", refreshToken: "ghr_1", expiresAt: Date.now() + 28800000 }));
vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		"https://api.github.com/user": { id: 42, login: "teacher", name: null, email: "teacher@example.com" },
		"https://api.github.com/user/installations?per_page=100": { installations: [] },
	};
	const address = String(input);
	return address in api ? new Response(JSON.stringify(api[address])) : new Response(null, { status: 404 });
});
await import("./main");

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("asks to install Blattbauer when it is on no storage location yet", async () => {
	await until(() => element("repository-error").textContent === "" && !element("repository-form").hidden, "the storage locations");

	expect(location.search, "GitHub's answer is taken out of the address").toBe("");
	expect(element("repository-intro").textContent).toBe("Blattbauer is not installed on any storage location yet. Install it on GitHub and choose your storage location there.");
	expect(element("install-link").textContent).toBe("Install Blattbauer on your storage location");
	expect(element<HTMLButtonElement>("repository-submit").disabled).toBe(true);
	const form = element<HTMLFormElement>("repository-form");
	expect((form.elements.namedItem("name") as HTMLInputElement).value).toBe("teacher");
	expect((form.elements.namedItem("email") as HTMLInputElement).value).toBe("teacher@example.com");
});

it("forgets the sign-in when cancelled, and offers it again next to the access token", () => {
	element("repository-cancel").click();
	expect(sessionStorage.getItem("blattbauer.signedIn")).toBeNull();
	expect(element("first-start").hidden).toBe(false);

	element("connect-github").click();
	expect(element("sign-in").hidden).toBe(false);
	expect(element("connection-form").hidden).toBe(true);
	expect(document.activeElement).toBe(element("sign-in-github"));

	element("use-token").click();
	expect(element("sign-in").hidden).toBe(true);
	expect(element("connection-form").hidden).toBe(false);
	expect(element("connection-step-number").textContent).toBe("Step 1 of 3");
});
