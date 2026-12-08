// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

loadPage();
addMissingBrowserApis();
const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network in browser-only mode"));
await import("./main");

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

describe("first start", () => {
	it("offers to try Blattbauer first next to connecting GitHub, with an access token where the server has no GitHub App", async () => {
		expect("popoverOpen" in element("settings").dataset).toBe(true);
		expect(element("first-start").hidden).toBe(false);
		expect(element("connection-form").hidden).toBe(true);
		expect(element("try-first").textContent).toBe("Try it first");
		// Asking the server for the GitHub App fails without network.
		await new Promise(resolve => setTimeout(resolve, 100));

		expect(element("sign-in-choice").hidden).toBe(true);
		expect(element("use-token").hidden).toBe(false);
		expect(element("use-token").classList.contains("link-button"), "the only way to connect is a button").toBe(false);
	});

	it("guides through connecting GitHub step by step, with a token page prepared for the storage location", () => {
		const form = element<HTMLFormElement>("connection-form");
		const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
		const next = () => form.requestSubmit(element<HTMLButtonElement>("connection-submit"));
		element("use-token").click();

		expect(form.hidden).toBe(false);
		expect(element("first-start").hidden).toBe(true);
		expect(element("connection-step-number").textContent).toBe("Step 1 of 3");
		expect(document.activeElement).toBe(field("url"));
		expect(element("connection-back").hidden).toBe(true);
		expect(element("connection-submit").textContent).toBe("Next");
		expect(form.querySelector<HTMLAnchorElement>("a[href^='https://github.com/new']")!.href).toBe("https://github.com/new?name=worksheets&visibility=private");

		next();
		expect(element("connection-step-number").textContent, "an empty address keeps the first step").toBe("Step 1 of 3");
		field("url").value = "https://github.com/teacher/worksheets";
		next();

		expect(element("connection-step-number").textContent).toBe("Step 2 of 3");
		expect(document.activeElement).toBe(field("name"));
		field("name").value = "Teacher";
		field("email").value = "teacher@example.com";
		next();

		expect(element("connection-step-number").textContent).toBe("Step 3 of 3");
		expect(document.activeElement).toBe(field("token"));
		expect(element("connection-submit").textContent).toBe("Connect");
		const link = new URL(element<HTMLAnchorElement>("token-link").href);
		expect(link.origin + link.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
		expect(Object.fromEntries(link.searchParams)).toMatchObject({ target_name: "teacher", contents: "write", expires_in: "none" });
		expect(link.searchParams.get("name")).toMatch(/^Blattbauer \d{4}-\d{2}-\d{2}$/);
		expect(element("token-repository").textContent).toContain("select worksheets.");

		element("connection-back").click();
		expect(element("connection-step-number").textContent).toBe("Step 2 of 3");
		element("connection-cancel").click();

		expect(element("first-start").hidden).toBe(false);
		expect(document.activeElement).toBe(element("use-token"));
	});

	it("creates and lists a worksheet only in this browser, without any network", async () => {
		element("try-first").click();
		await until(() => status()?.startsWith("Your worksheets are only in this browser"), "the browser-only start");

		expect(element("status-hint").textContent).toBe("Only in this browser");
		expect(element("sync").textContent).toBe("Connect GitHub");
		await until(() => element("file-name").textContent === "First Steps", "the getting started worksheet");
		expect(document.querySelector(".ProseMirror")!.textContent).toContain("This worksheet shows you how Blattbauer works");

		element("file-button").click();
		await until(() => !element("library").hidden, "the library");
		element("library-new").click();
		await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the name question");
		document.querySelector<HTMLInputElement>("dialog.ask-dialog input")!.value = "Fractions";
		document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
		await until(() => element("file-name").textContent === "Fractions", "the new worksheet");
		element("file-button").click();
		await until(() => document.querySelectorAll("#library-list .entry").length === 2, "the library");

		expect([...document.querySelectorAll("#library-list strong")].map(title => title.textContent).sort()).toEqual(["First Steps", "Fractions"]);
		await until(() => document.querySelectorAll("#history li").length > 0, "the history");
		expect(fetched.mock.calls.map(([url]) => String(url)).filter(url => !url.endsWith(".woff2") && url !== "/github-app"), "only the app's own fonts are fetched, which the service worker serves offline, and whether the server offers signing in with GitHub, which offline it does not").toEqual([]);
	});

	it("offers to connect GitHub later from the version history", () => {
		expect(element("sync").title).toBe("Opens the form to connect GitHub, which keeps your worksheets safe and brings them to your other devices");

		element("sync").click();

		expect("popoverOpen" in element("settings").dataset).toBe(true);
		expect(element("browser-only").hidden).toBe(false);
		expect(element("try-choice").hidden).toBe(true);
		expect(element("delete-browser-copy").hidden).toBe(false);
		element("use-token").click();
		expect(element("connection-form").hidden).toBe(false);
		element("connection-cancel").click();
		expect(element("browser-only").hidden).toBe(false);
	});

	it("deletes the worksheets in this browser after asking, for shared computers", async () => {
		element("delete-browser-copy").click();
		await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the question");
		expect(document.querySelector("dialog.ask-dialog p")!.textContent).toBe("Delete the worksheets in this browser? They are saved nowhere else and are gone afterwards.");
		document.querySelector<HTMLButtonElement>("dialog.ask-dialog button.primary")!.click();
		await until(() => localStorage.getItem("blattbauer.settings") === null, "forgetting the trial");

		expect(localStorage.getItem("blattbauer.forget"), "the copy is deleted when the page starts again, before anything opens it").toBe("1");
	});
});
