// @vitest-environment jsdom
import type { JSONContent } from "@tiptap/core";
import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n";
import { addMissingBrowserApis, fire, press } from "../test/page";
import { enableTemplateMenu, type Template } from "./template-menu";

addMissingBrowserApis();

const template = (name: string, group: string, keywords = ""): Template => ({ name, group, keywords, preview: "<svg></svg>", content: { type: "figure", attrs: { source: name } } });
const templates = [
	template("Empty", "Start empty"),
	template("Triangle", "Shapes", "sides seiten"),
	template("Right triangle", "Shapes", "pythagoras"),
	template("Angle", "Angles"),
	template("Bar chart", "Charts"),
];

describe("template menu", () => {
	let menu: HTMLElement;
	let inserted: JSONContent[];
	const search = () => menu.querySelector("input")!;
	const texts = (selector: string) => [...menu.querySelectorAll(selector)].map(item => item.firstChild!.nextSibling?.textContent ?? item.textContent);
	const open = () => {
		menu.dispatchEvent(Object.assign(new Event("beforetoggle"), { newState: "open" }));
		menu.showPopover();
	};
	const type = (query: string) => {
		search().value = query;
		fire(search(), "input");
	};

	beforeEach(() => {
		setLanguage("en");
		localStorage.clear();
		menu = document.body.appendChild(document.createElement("div"));
		menu.id = "test-menu";
		menu.popover = "auto";
		inserted = [];
		enableTemplateMenu(menu, templates, "Search", content => inserted.push(content));
		open();
	});

	it("puts the empty starts in a row above the templates, which follow by group", () => {
		expect(texts(".template-row .template")).toEqual(["Empty"]);
		expect(texts(".template-list > *")).toEqual(["Shapes", "Triangle", "Right triangle", "Angles", "Angle", "Charts", "Bar chart"]);
	});

	it("finds templates by their keywords, their English and translated names and their groups, and Enter inserts the first one found", () => {
		type("pythagoras");
		expect(texts(".template-list .template")).toEqual(["Right triangle"]);

		setLanguage("de");
		open();
		type("triangle");
		expect(texts(".template-list .template")).toEqual(["Dreieck", "Rechtwinkliges Dreieck"]);

		type("säulen");
		expect(texts(".template-list .template")).toEqual(["Säulendiagramm"]);
		expect(menu.querySelector(".template-list small")!.textContent).toBe("Diagramme");
		expect(menu.querySelector(".template-start")!.hasAttribute("hidden")).toBe(true);

		press(search(), "Enter");
		expect(inserted).toEqual([{ type: "figure", attrs: { source: "Bar chart" } }]);
		expect("popoverOpen" in menu.dataset).toBe(false);
	});

	it("tells when nothing is found", () => {
		type("cylinder");

		expect(menu.querySelector(".template-list")!.textContent).toBe("No template found");
	});

	it("lists the templates used last first when it opens again, with an empty search", () => {
		type("bar");
		press(search(), "Enter");
		open();
		menu.querySelector<HTMLButtonElement>(".template-list .template:nth-of-type(2)")!.click();
		open();

		expect(search().value).toBe("");
		expect(texts(".template-list > *").slice(0, 3)).toEqual(["Recently used", "Triangle", "Bar chart"]);
	});

	it("goes through the templates with the arrow keys and back up into the search", () => {
		press(search(), "ArrowDown");
		expect(document.activeElement!.textContent).toBe("Empty");
		press(document.activeElement!, "ArrowRight");
		expect(document.activeElement!.textContent).toBe("Triangle");
		press(document.activeElement!, "ArrowUp");
		press(document.activeElement!, "ArrowUp");
		expect(document.activeElement).toBe(search());
	});
});
