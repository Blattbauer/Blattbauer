// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { language, setLanguage, t, translatePage } from "./i18n";
import { loadPage } from "./test/page";

afterEach(() => setLanguage("en"));

describe("translations", () => {
	it("starts in English in an English browser and remembers the chosen language", () => {
		expect(language).toBe("en");

		setLanguage("de");

		expect(language).toBe("de");
		expect(localStorage.getItem("heftrand.language")).toBe("de");
	});

	it("translates texts and fills in their values", () => {
		setLanguage("de");

		expect(t("Sync failed: {error}", { error: "offline" })).toBe("Synchronisieren fehlgeschlagen: offline");
		expect(t("A text without translation")).toBe("A text without translation");
		expect(t("Page {page} of {pages}")).toBe("Seite {page} von {pages}");
	});

	it("translates the texts, hints and placeholders of the page", () => {
		setLanguage("de");
		loadPage();

		translatePage(document.body);

		expect(document.documentElement.lang).toBe("de");
		expect(document.querySelector("[data-command=task] span")!.textContent).toBe("Aufgabe");
		expect(document.querySelector("[data-command=undo]")!.getAttribute("title")).toBe("Rückgängig (Strg+Z)");
		expect(document.getElementById("title")!.getAttribute("placeholder")).toBe("Titel");
		expect(document.getElementById("history")!.dataset.empty).toBe("Noch keine gespeicherten Versionen");
		expect(document.getElementById("open-connection")!.textContent).toBe("Repository-Verbindung…");
		expect(document.querySelector("[data-language=en]")!.textContent).toBe("English");
	});

	it("has a German text for every fixed text of the page", () => {
		loadPage();
		setLanguage("de");
		const texts = [...document.body.querySelectorAll("*")].flatMap(element => [
			...[...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.nodeValue!.trim()),
			...["title", "placeholder", "aria-label", "data-empty"].map(name => element.getAttribute(name) ?? ""),
		]);
		const sameInGerman = /^(\d+|Heftrand|English|Deutsch|Details|Normal|Orange|https:\/\/.*)$/;

		expect([...new Set(texts)].filter(text => text && t(text) === text && !sameInGerman.test(text))).toEqual([]);
	});
});
