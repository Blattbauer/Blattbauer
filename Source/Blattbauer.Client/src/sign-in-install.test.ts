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
/** Whether the teacher has installed the app in the other tab. */
let installed = false;
vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		"https://api.github.com/user": { id: 42, login: "teacher", name: null, email: "teacher@example.com" },
		"https://api.github.com/user/installations?per_page=100": { installations: installed ? [{ id: 7 }] : [] },
		"https://api.github.com/user/installations/7/repositories?per_page=100": {
			repositories: [
				{ html_url: "https://github.com/teacher/worksheets", permissions: { push: true } },
				{ html_url: "https://github.com/colleague/shared", permissions: { push: false } },
			],
		},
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
	expect(element("repository-intro").textContent).toBe("Blattbauer is not installed on any storage location yet. Install it on GitHub, then come back to this tab.");
	expect(element("install-link").textContent).toBe("Install Blattbauer on your storage location");
	expect(element<HTMLAnchorElement>("install-link").target, "GitHub does not always come back after installing").toBe("_blank");
	expect(element<HTMLButtonElement>("repository-submit").disabled).toBe(true);
	const form = element<HTMLFormElement>("repository-form");
	expect((form.elements.namedItem("name") as HTMLInputElement).value).toBe("teacher");
	expect((form.elements.namedItem("email") as HTMLInputElement).value).toBe("teacher@example.com");
});

it("lists the storage location installed in the other tab on coming back, keeping what the teacher typed", async () => {
	const name = element<HTMLFormElement>("repository-form").elements.namedItem("name") as HTMLInputElement;
	name.value = "Ada";
	installed = true;

	document.dispatchEvent(new Event("visibilitychange"));
	await until(() => element("repository-list").querySelectorAll("label").length > 0, "the installed storage location");

	expect([...element("repository-list").querySelectorAll("label")].map(label => label.textContent), "only those Blattbauer may save into").toEqual(["teacher/worksheets"]);
	expect(element("repository-list").querySelector<HTMLInputElement>("input")!.checked).toBe(true);
	expect(element<HTMLButtonElement>("repository-submit").disabled).toBe(false);
	expect(name.value).toBe("Ada");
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
