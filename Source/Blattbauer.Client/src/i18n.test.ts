// @vitest-environment jsdom
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { language, setLanguage, sheetLanguage, t, translatedAttributes, translatePage } from "./i18n";
import { loadPage } from "./test/page";

afterEach(() => setLanguage("en"));

describe("translations", () => {
	it("starts in English in an English browser and remembers the chosen language", () => {
		expect(language).toBe("en");

		setLanguage("de");

		expect(language).toBe("de");
		expect(localStorage.getItem("blattbauer.language")).toBe("de");
	});

	it("translates texts and fills in their values", () => {
		setLanguage("de");

		expect(t("Updating with GitHub failed: {error}", { error: "offline" })).toBe("Abgleich mit GitHub fehlgeschlagen: offline");
		expect(t("A text without translation")).toBe("A text without translation");
		expect(t("Page {page} of {pages}")).toBe("Seite {page} von {pages}");
	});

	it("puts texts onto a worksheet in its own language, or in the language of the interface when it has none Blattbauer knows", () => {
		setLanguage("en");

		expect([sheetLanguage("de"), sheetLanguage("de-AT"), sheetLanguage(undefined), sheetLanguage("fr")]).toEqual(["de", "de", "en", "en"]);
		expect(t("Points to pass", {}, sheetLanguage("de"))).toBe("Punkte zum Bestehen");
		setLanguage("de");
		expect([sheetLanguage("en"), sheetLanguage(""), sheetLanguage(3)]).toEqual(["en", "de", "de"]);
		expect(t("Points to pass", {}, sheetLanguage("en"))).toBe("Points to pass");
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
		expect(document.getElementById("edit-connection")!.textContent).toBe("Bearbeiten");
		expect(document.querySelector("[name=interface-language][value=en]")!.parentElement!.textContent).toBe("English");
	});

	it("has a German text for every fixed text of the page", () => {
		loadPage();
		setLanguage("de");
		const texts = [...document.body.querySelectorAll("*")].flatMap(element => [
			...[...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.nodeValue!.trim()),
			...translatedAttributes.map(name => element.getAttribute(name) ?? ""),
		]);
		const sameInGerman = /^(\d+|Blattbauer|Blatt|bauer|Atkinson Hyperlegible Next|Andika|Playpen Sans|English|Deutsch|Details|Link|Normal|Orange|Enter|Repository|GitHub|\{\w+\}|https:\/\/.*)$/;

		expect([...new Set(texts)].filter(text => text && t(text) === text && !sameInGerman.test(text))).toEqual([]);
	});

	it("has a German text for every text the code shows", () => {
		setLanguage("de");
		const code = readdirSync("src", { recursive: true, encoding: "utf8" })
			.filter(file => file.endsWith(".ts") && !file.includes("test"))
			.map(file => readFileSync(`src/${file}`, "utf8"));
		const texts = code.flatMap(source => [...source.matchAll(/\bt\("([^"]+)"/g)].map(match => match[1]));

		expect(texts.length).toBeGreaterThan(50);
		expect([...new Set(texts)].filter(text => t(text) === text)).toEqual([]);
	});
});
