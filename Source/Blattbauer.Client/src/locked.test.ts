// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

// The browser was closed without "stay signed in", so the connection is known but its tokens are gone with the session.
loadPage();
addMissingBrowserApis();
const settings = { url: "https://github.com/teacher/worksheets", token: "", name: "Ada", email: "ada@example.com", login: "teacher", stay: false };
localStorage.setItem("blattbauer.settings", JSON.stringify(settings));
const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async input =>
	String(input) === "/github-app" ? new Response(JSON.stringify({ clientId: "Iv23client", slug: "blattbauer" })) : new Response(null, { status: 404 }));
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

it("keeps the copy closed until the teacher signs in again, after no other tab had the sign-in", async () => {
	await until(() => !element("locked").hidden && !element("sign-in-choice").hidden, "the closed copy");

	expect(element("status").textContent).toBe("Not signed in");
	expect(element("locked-url").textContent).toBe("teacher/worksheets");
	expect(element("locked-author").textContent).toBe("Ada was signed in here.");
	expect(element("sign-in-label").textContent).toBe("Sign in with GitHub again");
	expect(element("not-you").hidden).toBe(false);
	expect(element("use-token").hidden, "the copy belongs to a GitHub sign-in").toBe(true);
	expect(element("try-choice").hidden).toBe(true);
	expect(document.querySelector(".ProseMirror")!.textContent, "no worksheet of the teacher is shown").toBe("");
	expect(fetched.mock.calls.filter(([url]) => String(url).includes("git-proxy"))).toEqual([]);
});

it("deletes the copy after asking, when someone else uses the computer", async () => {
	element("not-you").click();
	await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the question");

	expect(document.querySelector("dialog.ask-dialog p")!.textContent, "nothing to lose in an empty copy").toBe("Delete this browser's data? It holds the copy of teacher/worksheets.");
	document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
	await until(() => localStorage.getItem("blattbauer.settings") === null, "forgetting the connection");
});
