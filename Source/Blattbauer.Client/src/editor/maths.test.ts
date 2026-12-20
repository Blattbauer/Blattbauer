// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { mathsCells, toggleCell } from "../format/maths";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { extensions } from "./extensions";
import { mathsTemplates, renderMaths, withValue } from "./maths";

addMissingBrowserApis();

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function load(source: string): Editor {
	editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
	return editor;
}

const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });

describe("primary maths formats", () => {
	it("works out the cells of each format", () => {
		expect(mathsCells("numberwall", { base: "4 7 2" })).toEqual(["4", "7", "2", "11", "9", "20"]);
		expect(mathsCells("chain", { start: "5", ops: "+3 *2 -6 :4" })).toEqual(["5", "8", "16", "10", "2.5"]);
		expect(mathsCells("triangle", { inner: "4 7 9" })).toEqual(["4", "7", "9", "11", "16", "13"]);
		expect(mathsCells("placevalue", { places: "4", decimals: "2", rows: "2", numbers: "045 1.5" })).toEqual(["", "", "4", "5", "", "", "", "", "", "1", "5", ""]);
		expect(mathsCells("hundred", {})?.at(-1)).toBe("100");
	});

	it("keeps hidden cells in order, so the same cells are always written the same", () => {
		expect(toggleCell({ base: "1 2", hide: "2" }, 0)).toEqual({ base: "1 2", hide: "0 2" });
		expect(toggleCell({ base: "1 2", hide: "2" }, 2)).toEqual({ base: "1 2" });
	});

	it("marks hidden cells and draws every template", () => {
		const wall = document.createElement("div");
		wall.innerHTML = renderMaths("numberwall", { base: "4 7 2", hide: "5" });

		expect([...wall.querySelectorAll("[data-hidden]")].map(cell => cell.textContent)).toEqual(["20"]);
		expect(wall.querySelector(".maths-wall-row")!.textContent).toBe("20");
		for (const { kind, data } of mathsTemplates) {
			expect(renderMaths(kind, data), kind).toMatch(/^<(div|svg)/);
		}
	});

	it("puts the English and German place names on the sheet, so the style sheet shows those of the sheet's language", () => {
		const table = document.createElement("div");
		table.innerHTML = renderMaths("placevalue", { places: "7", decimals: "1", rows: "1" });

		const names = (language: string) => [...table.querySelectorAll(".maths-heading")].map(heading => heading.querySelector(`.maths-${language}`)?.textContent ?? heading.textContent);

		expect(names("de")).toEqual(["M", "HT", "ZT", "T", "H", "Z", "E", "z"]);
		expect(names("en")).toEqual(["M", "HTh", "TTh", "Th", "H", "T", "O", "t"]);
		expect(table.querySelector("[data-decimal]")!.textContent).toBe("tz");
	});

	it("turns the hands of the clock to the time and hides them on the worksheet only when asked", () => {
		expect(renderMaths("clock", { time: "3:30" })).toContain(`<g class="maths-hands"><line class="maths-hour-hand" y2="-24" transform="rotate(105)"/><line class="maths-minute-hand" y2="-38" transform="rotate(180)"/></g>`);
		expect(renderMaths("clock", { time: "3:30", hide: "" })).toContain(`<g class="maths-hands" data-hidden>`);
		expect(renderMaths("clock", {})).not.toContain("maths-hands");
	});

	it("shades the first parts of a fraction", () => {
		const bar = renderMaths("fraction", { shape: "bar", parts: "4", shaded: "3", hide: "" });

		expect(bar.match(/class="maths-shaded" data-hidden/g)).toHaveLength(3);
		expect(renderMaths("fraction", { shape: "circle", parts: "1", shaded: "1" })).toContain(`<circle r="50" class="maths-shaded"/>`);
	});

	it("shades groups of parts one after another, each in its colour or grey", () => {
		const bar = document.createElement("div");
		bar.innerHTML = renderMaths("fraction", { shape: "bar", parts: "6", shaded: "3 1 1", colors: "blue gray" });

		expect([...bar.querySelectorAll("rect")].map(rect => rect.getAttribute("class") && (rect.getAttribute("data-color") ?? "grey")))
			.toEqual(["blue", "blue", "blue", "grey", "grey", null]);
	});

	it("accepts only groups that fit into the parts, and no more colours than groups", () => {
		const valid = (data: Record<string, string>) => mathsCells("fraction", { shape: "bar", parts: "20", ...data }) !== undefined;

		expect(valid({ shaded: "15 5", colors: "blue green" })).toBe(true);
		expect(valid({ shaded: "0" })).toBe(true);
		expect(valid({ shaded: "15 6" })).toBe(false);
		expect(valid({ shaded: "15 0" })).toBe(false);
		expect(valid({ shaded: "15", colors: "blue green" })).toBe(false);
		expect(valid({ shaded: "15", colors: "pink" })).toBe(false);
	});

	it("tidies typed values and adapts what depends on them", () => {
		expect(withValue("numberwall", { base: "4 7 2", hide: "1 5" }, "base", " 3, 4 ")).toEqual({ base: "3 4", hide: "1" });
		expect(withValue("placevalue", { places: "4", decimals: "1", rows: "1" }, "numbers", "12,5 7")).toEqual({ places: "4", decimals: "1", rows: "2", numbers: "12.5 7" });
		expect(withValue("fraction", { shape: "bar", parts: "8", shaded: "6" }, "parts", "4")).toEqual({ shape: "bar", parts: "4", shaded: "4" });
		expect(withValue("fraction", { shape: "bar", parts: "8", shaded: "3 4", colors: "blue green" }, "parts", "5")).toEqual({ shape: "bar", parts: "5", shaded: "3 2", colors: "blue green" });
		expect(withValue("fraction", { shape: "bar", parts: "8", shaded: "3 4", colors: "blue green" }, "parts", "3")).toEqual({ shape: "bar", parts: "3", shaded: "3", colors: "blue" });
		expect(withValue("clock", { time: "3:45" }, "time", "")).toEqual({});
		expect(withValue("magic", { numbers: "2 7 6 9 5 1 4 3 8" }, "numbers", "1 2 3")).toBeUndefined();
	});
});

describe("primary maths blocks in the editor", () => {
	it("hides and shows a cell when the teacher clicks it", () => {
		load("::numberwall{base=\"4 7 2\" hide=\"5\"}\n");
		const cell = (index: number) => editor!.view.dom.querySelector<HTMLElement>(`[data-cell="${index}"]`)!;

		cell(3).click();
		expect(markdown()).toBe("::numberwall{base=\"4 7 2\" hide=\"3 5\"}\n");
		cell(5).click();
		cell(3).click();
		expect(markdown()).toBe("::numberwall{base=\"4 7 2\"}\n");
	});

	it("changes its numbers with its tools and keeps the old ones when the new ones do not fit", () => {
		load("::chain{start=5 ops=\"+3 *2\" hide=\"1 2\"}\n");
		const input = (key: string) => editor!.view.dom.querySelector<HTMLInputElement>(`.maths-tools [data-key=${key}]`)!;
		expect(input("ops").value).toBe("+3 *2");
		expect(input("ops").placeholder).toBe("+3 *2 -4 :2");
		expect(input("ops").parentElement!.textContent).toBe("Steps ");

		input("ops").value = "+3";
		input("ops").dispatchEvent(new Event("change"));
		expect(markdown()).toBe("::chain{start=5 ops=+3 hide=1}\n");

		input("start").value = "five";
		input("start").dispatchEvent(new Event("change"));
		expect(markdown()).toBe("::chain{start=5 ops=+3 hide=1}\n");
		expect(input("start").value).toBe("5");
	});

	it("colours each shaded group of a fraction with its swatches and writes grey as no colour", () => {
		load("::fraction{shape=bar parts=20 shaded=\"15 5\"}\n");
		const swatch = (group: number, color: string) => editor!.view.dom.querySelectorAll(".maths-colors")[group].querySelector(`[data-color=${color}]`)!.parentElement as HTMLButtonElement;

		swatch(1, "green").click();
		expect(markdown()).toBe("::fraction{shape=bar parts=20 shaded=\"15 5\" colors=\"gray green\"}\n");
		swatch(0, "blue").click();
		expect(markdown()).toBe("::fraction{shape=bar parts=20 shaded=\"15 5\" colors=\"blue green\"}\n");
		expect(swatch(0, "blue").getAttribute("aria-pressed")).toBe("true");
		swatch(1, "gray").click();
		swatch(0, "gray").click();
		expect(markdown()).toBe("::fraction{shape=bar parts=20 shaded=\"15 5\"}\n");
	});

	it("shows the clock hands only in the solution when the teacher ticks it", () => {
		load("::clock{time=3:45}\n");
		const solutionOnly = editor!.view.dom.querySelector<HTMLInputElement>(".maths-tools input[type=checkbox]")!;

		solutionOnly.checked = true;
		solutionOnly.dispatchEvent(new Event("change"));
		expect(markdown()).toBe("::clock{time=3:45 hide}\n");
		expect(editor!.view.dom.querySelector(".maths-hands")!.hasAttribute("data-hidden")).toBe(true);
	});
});
