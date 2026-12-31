// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseFigure } from "./figure";
import { insertLine, suggest, syntaxAt, textHelp } from "./figure-help";

const at = (source: string) => suggest(source, source.length);
const texts = (source: string) => at(source).items.map(item => item.text);
const current = (source: string) => {
	const syntax = syntaxAt(source, source.length)!;
	return syntax.args[syntax.current];
};

function helpFor(source: string) {
	const label = document.createElement("label");
	const input = label.appendChild(document.createElement("textarea"));
	input.value = source;
	const [syntax, help] = textHelp(input);
	document.body.replaceChildren(label, syntax, help);
	return { input, syntax, help, list: label.querySelector(".figure-suggestions") as HTMLElement };
}

const type = (input: HTMLTextAreaElement, text: string) => {
	for (const data of text) {
		input.setRangeText(data, input.selectionStart, input.selectionEnd, "end");
		input.dispatchEvent(new InputEvent("input", { inputType: "insertText", data }));
	}
};
const press = (input: HTMLTextAreaElement, key: string, options: KeyboardEventInit = {}) => input.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true, ...options }));

describe("figure text help", () => {
	it("suggests the elements at the start of a line, and the word being written is what a suggestion replaces", () => {
		expect(at("A = (0, 0)\nseg")).toEqual({ from: 11, items: [{ text: "segment", note: "Segment" }] });
		expect(texts("cu")).toEqual(["cube", "cuboid", "cube-net", "cuboid-net"]);
		expect(texts("")).toContain("circle");
	});

	it("suggests the points of the figure and the options the element takes after its keyword", () => {
		const source = "A = (0, 0)\nB = (4, 0)\nsegment A ";

		expect(texts(source)).toEqual(["A", "B", "ends=", "label-offset=", "color=", "style=", "solution"]);
		expect(texts(`${source}B c`)).toEqual(["color="]);
		expect(texts("A = (0, 0) h")).toEqual(["hidden"]);
		expect(texts("A = (0, 0)\ncircle A 2 color=red ")).toEqual(["A", "fill=", "style=", "solution"]);
	});

	it("suggests the values of an option after its equals sign", () => {
		expect(texts("segment A B color=")).toEqual(["red", "blue", "green", "orange", "purple", "gray"]);
		expect(texts("segment A B ends=arr")).toEqual(["arrow", "arrows"]);
		expect(texts("segment A B ends=")).toEqual(["none", "marks", "arrow", "arrows", "inward"]);
		expect(texts("ray A 30° ends=")).toEqual(["none"]);
		expect(texts("A = (0, 0) label=below")).toEqual(["below-left", "below-right"]);
	});

	it("suggests nothing for numbers, texts in quotes, words written in full or lines it does not know", () => {
		expect(texts("circle A 2")).toEqual([]);
		expect(texts("segment A B \"5 c")).toEqual([]);
		expect(texts("circle")).toEqual([]);
		expect(texts("A = (0, 0)\nsegment A")).toEqual([]);
		expect(texts("Mo: 12")).toEqual([]);
	});

	it("shows how the line at the cursor is written and the argument the cursor is at", () => {
		expect(syntaxAt("segment A ", 10)).toMatchObject({ keyword: "segment", args: ["point", "point", "\"label\""], current: 1, options: ["ends=", "label-offset=", "color=", "style=", "solution"] });
		expect(current("segment A B color=red ")).toBe("\"label\"");
		expect(syntaxAt("segment A B \"5 cm\" ", 19)!.current).toBe(-1);
		expect(current("polygon A B C D ")).toBe("point …");
		expect(current("reflect A B C in P")).toBe("point");
		expect(current("text (1, 2) ")).toBe("\"text\"");
		expect(current("P = ")).toBe("(x, y)");
		expect(syntaxAt("circle A 2\nwobble", 3)!.keyword).toBe("circle");
		expect(syntaxAt("wobble", 3)).toBeUndefined();
	});

	it("puts a line on the empty line at the cursor, above the line when the cursor is at its start, and else below it", () => {
		expect(insertLine("A = (0, 0)\n\ngrid", 11, "circle A 2")).toEqual({ source: "A = (0, 0)\ncircle A 2\ngrid", cursor: 21 });
		expect(insertLine("A = (0, 0)\ngrid", 11, "circle A 2")).toEqual({ source: "A = (0, 0)\ncircle A 2\ngrid", cursor: 21 });
		expect(insertLine("A = (0, 0)\ngrid", 3, "circle A 2")).toEqual({ source: "A = (0, 0)\ncircle A 2\ngrid", cursor: 21 });
		expect(insertLine("", 0, "grid")).toEqual({ source: "grid", cursor: 4 });
	});

	it("adds each element of its list at the cursor, written so the figure can draw it", () => {
		const { input, help } = helpFor("A = (0, 0)\nB = (4, 0)\nC = (1, 3)\nD = (0, 3)");
		const changes: string[] = [];
		input.addEventListener("input", () => changes.push(input.value));
		input.setSelectionRange(input.value.length, input.value.length);

		for (const add of help.querySelectorAll("button")) {
			add.click();
		}

		expect(help.querySelectorAll("button").length).toBeGreaterThan(30);
		expect(changes).toHaveLength(help.querySelectorAll("button").length);
		expect(parseFigure(input.value).errors).toEqual([]);
		expect(input.value.split("\n").slice(4, 6)).toEqual(["P = (1, 1)", "segment A B \"5 cm\""]);

		input.setSelectionRange(0, 0);
		help.querySelector<HTMLButtonElement>("[aria-label='Add Squared paper']")!.click();

		expect(input.value.split("\n")[0]).toBe("grid");
		expect(input.selectionStart).toBe(4);
	});

	it("opens suggestions while typing and takes the chosen one with Enter, keeping Escape from closing the dialog", () => {
		const { input, list, syntax } = helpFor("A = (0, 0)\nB = (4, 0)\n");
		input.setSelectionRange(input.value.length, input.value.length);

		type(input, "se");

		expect(list.hidden).toBe(false);
		expect([...list.querySelectorAll("li")].map(item => item.textContent)).toEqual(["segmentSegment"]);
		expect(input.getAttribute("aria-activedescendant")).toBe(list.firstElementChild!.id);

		expect(press(input, "Enter")).toBe(false);
		type(input, " A ");

		expect(input.value.endsWith("segment A ")).toBe(true);
		expect(list.hidden).toBe(true);
		expect(syntax.querySelector(".current")!.textContent).toBe("point");

		press(input, " ", { ctrlKey: true });
		press(input, "ArrowDown");
		press(input, "Enter");
		type(input, " col");
		press(input, "Enter");

		expect(input.value.endsWith("segment A B color=")).toBe(true);
		expect(list.hidden).toBe(false);

		const escape = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
		let reached = false;
		document.body.addEventListener("keydown", () => reached = true);
		input.dispatchEvent(escape);

		expect([list.hidden, escape.defaultPrevented, reached]).toEqual([true, true, false]);
		expect(press(input, "Enter")).toBe(true);
	});
});
