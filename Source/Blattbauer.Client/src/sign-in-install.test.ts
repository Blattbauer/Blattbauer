// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

// GitHub comes back from signing in a teacher who has no storage location for Blattbauer yet.
jsdom.reconfigure({ url: "https://blattbauer.example/?code=abc&state=xyz" });
loadPage();
addMissingBrowserApis();
sessionStorage.setItem("blattbauer.signInRequest", JSON.stringify({ state: "xyz", verifier: "verifier", stay: true, purpose: "connect" }));
/** Whether the teacher has installed the app in the other tab. */
let installed = false;
vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
	const api: Record<string, unknown> = {
		"/github-app": { clientId: "Iv23client", slug: "blattbauer" },
		"/github-app/token": { access_token: "ghu_1", expires_in: 28800, refresh_token: "ghr_1" },
		"/github-app/api/user": { id: 42, login: "teacher", name: null, email: "teacher@example.com" },
		"/github-app/api/user/installations?per_page=100": { installations: installed ? [{ id: 7 }] : [] },
		"/github-app/api/user/installations/7/repositories?per_page=100": {
			repositories: [
				{ html_url: "https://github.com/teacher/worksheets", permissions: { push: true } },
				{ html_url: "https://github.com/teacher/archive", permissions: { push: true } },
				{ html_url: "https://github.com/colleague/shared", permissions: { push: false } },
			],
		},
	};
	const address = String(input);
	return address in api ? new Response(JSON.stringify(api[address])) : new Response(null, { status: 404 });
});
await import("./main");

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = element<HTMLFormElement>("repository-form");
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

it("guides through the two steps on GitHub when Blattbauer may save into no storage location yet", async () => {
	await until(() => !element("repository-setup").hidden, "the steps");

	expect(location.search, "GitHub's answer is taken out of the address").toBe("");
	expect(element("repository-choice").hidden).toBe(true);
	expect(element("signed-in-as").textContent).toBe("Signed in as teacher");
	const links = [...element("repository-setup").querySelectorAll<HTMLAnchorElement>("a")];
	expect(links.map(link => link.textContent)).toEqual(["Create a storage location on GitHub", "Give access on GitHub"]);
	expect(links.map(link => link.href)).toEqual(["https://github.com/new?name=worksheets&visibility=private", "https://github.com/apps/blattbauer/installations/new?suggested_target_id=42"]);
	expect(links.every(link => link.target === "_blank"), "GitHub does not always come back, so its pages open in a tab of their own").toBe(true);
	expect(element("repository-submit").hidden).toBe(true);
	expect(element("repository-try").hidden, "the teacher can try Blattbauer while an organization's owner decides").toBe(false);
});

it("lists the storage locations Blattbauer may save into on coming back from GitHub, and chooses none of several", async () => {
	installed = true;

	document.dispatchEvent(new Event("visibilitychange"));
	await until(() => !element("repository-choice").hidden, "the storage locations");

	expect([...form.querySelectorAll("label")].filter(label => label.querySelector("[type=radio]")).map(label => label.textContent), "only those Blattbauer may save into").toEqual(["teacher/archive", "teacher/worksheets"]);
	expect(form.querySelector("input:checked")).toBeNull();
	expect(element("repository-submit").hidden).toBe(false);
	expect(element("repository-submit").textContent).toBe("Connect");
	expect(element("repository-try").hidden).toBe(true);
	expect(element<HTMLDetailsElement>("author").open, "name and email rarely need changing").toBe(false);
	expect(element("author-summary").textContent).toBe("Name and email in every version: teacher");
	expect(field("email").value).toBe("teacher@example.com");
});

it("keeps the choice and what the teacher typed when the list is read again", async () => {
	form.querySelector<HTMLInputElement>("[value='https://github.com/teacher/worksheets']")!.click();
	field("name").value = "Ada";
	field("name").dispatchEvent(new Event("input"));
	expect(element("author-summary").textContent).toBe("Name and email in every version: Ada");

	element("refresh-list").click();
	await new Promise(resolve => setTimeout(resolve, 100));

	expect(form.querySelector<HTMLInputElement>("input:checked")!.value).toBe("https://github.com/teacher/worksheets");
	expect(field("name").value).toBe("Ada");
});

it("forgets the sign-in when cancelled, and offers signing in again, the trial and the access token", () => {
	element("repository-cancel").click();

	expect(sessionStorage.getItem("blattbauer.signedIn")).toBeNull();
	expect(element("first-start").hidden).toBe(false);
	expect(element("sign-in-choice").hidden).toBe(false);
	expect(element("sign-in-label").textContent).toBe("Sign in with GitHub");
	expect(element<HTMLInputElement>("stay-signed-in").checked, "staying signed in is for one's own device only").toBe(false);
	expect(element("try-choice").hidden).toBe(false);
	expect(element("use-token").hidden).toBe(false);
	expect(element("use-token").classList.contains("link-button")).toBe(true);
	expect(document.activeElement).toBe(element("sign-in-github"));

	element("use-token").click();
	expect(element("connection-form").hidden).toBe(false);
	expect(element("connection-step-number").textContent).toBe("Step 1 of 3");
	expect(element("use-sign-in").hidden).toBe(false);
});

it("stops writing and asks to reload when another tab replaced this browser's copy", () => {
	const otherTab = new BroadcastChannel("blattbauer");
	otherTab.postMessage({ type: "changed" });
	otherTab.close();

	return until(() => element<HTMLDialogElement>("other-tab").open, "the question to reload");
});
