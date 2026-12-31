// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import katex from "katex";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addMissingBrowserApis } from "../test/page";
import { extensions, formulaOptions, gapOptions } from "./extensions";
import { katexOptions } from "./math-field";
import { editValue } from "./popover";

vi.mock("mathlive", () => {
	class MathfieldElement extends HTMLElement {
		static fontsDirectory: string | null = "./fonts";
		static soundsDirectory: string | null = "./sounds";
		static locale = "en";
		static decimalSeparator = ".";
		latex = "";
		inserted = "";
		selection = {};
		menuItems: unknown[] = [{ id: "accent", submenu: [{ id: "accent-underline", class: "ML__center-menu", onMenuSelect: () => {} }] }];
		connectedCallback() {
			this.tabIndex = 0;
			this.dispatchEvent(new Event("mount"));
		}
		insert(latex: string) {
			this.inserted = latex;
		}
		get value() {
			return this.latex;
		}
		set value(latex: string) {
			this.latex = latex;
		}
		getValue() {
			return this.latex.replaceAll("\\placeholder{}", "");
		}
		setValue(latex: string) {
			this.latex = latex;
		}
		select() {}
		hasFocus() {
			return document.activeElement === this;
		}
	}
	customElements.define("math-field", MathfieldElement);
	Object.assign(window, { mathVirtualKeyboard: { container: null } });
	return { MathfieldElement, convertLatexToMarkup: (latex: string) => latex };
});

addMissingBrowserApis();

const editor = new Editor({ element: document.createElement("div"), extensions });
const popover = () => [...document.querySelectorAll<HTMLFormElement>(".value-popover")].at(-1)!;
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

afterAll(() => editor.destroy());

describe("formula popover where MathLive cannot run", () => {
	it("keeps the text input and the preview", async () => {
		const result = editValue(editor, new DOMRect(), { ...formulaOptions, value: "x" });

		expect(popover().querySelector("math-field")).toBeNull();
		expect(popover().querySelector(".value-preview")).not.toBeNull();
		const input = popover().querySelector("input")!;
		input.value = "x^2";
		press(input, "Enter");
		expect(await result).toBe("x^2");
	});

	it("puts the $ signs at the cursor of a gap's answer, with the cursor between them", async () => {
		const result = editValue(editor, new DOMRect(), { ...gapOptions, value: "3 km" });
		const input = popover().querySelector("input")!;
		input.setSelectionRange(2, 2);

		popover().querySelector<HTMLButtonElement>(".value-formula button")!.click();
		await vi.waitFor(() => expect(input.value).toBe("3 $$km"));

		expect([input.selectionStart, document.activeElement]).toEqual([3, input]);
		press(input, "Escape");
		await result;
	});
});

describe("formula popover with MathLive", () => {
	beforeAll(() => Object.defineProperty(document, "fonts", { value: {}, configurable: true }));
	afterAll(() => delete (document as { fonts?: unknown }).fonts);
	afterEach(() => popover()?.hidePopover());

	const open = async (value: string) => {
		const result = editValue(editor, new DOMRect(), { ...formulaOptions, value });
		await vi.waitFor(() => expect(popover()?.querySelector("math-field")).not.toBeNull());
		return { result, field: popover().querySelector<HTMLElement & { value: string }>("math-field")! };
	};

	it("edits the formula in the visual field instead of the text input and preview, and confirms with Enter", async () => {
		const { result, field } = await open("\\frac{1}{2}");

		expect(popover().querySelector("label")!.firstChild!.textContent).toBe("Formula");
		expect(popover().querySelector(".value-preview")).toBeNull();
		expect(window.mathVirtualKeyboard.container).toBe(popover());
		expect(field.value).toBe("\\frac{1}{2}");
		field.value = "\\frac{1}{\\placeholder{}}";
		press(field, "Enter");
		expect(await result).toBe("\\frac{1}{}");
	});

	it("cancels with Escape", async () => {
		const { result, field } = await open("x");

		press(field, "Escape");

		expect(await result).toBeNull();
	});

	it("shows the formula as LaTeX to edit it there as well", async () => {
		const { result, field } = await open("a^2");
		const source = popover().querySelector<HTMLInputElement>(".latex-source input")!;

		expect(source.value).toBe("a^2");
		field.value = "a^2+b^2";
		field.dispatchEvent(new Event("input"));
		expect(source.value).toBe("a^2+b^2");
		source.value = "c^2";
		source.dispatchEvent(new Event("input"));
		press(source, "Enter");
		expect(await result).toBe("c^2");
	});

	it("opens the LaTeX as the teacher left it last time", async () => {
		const first = await open("x");
		const details = () => popover().querySelector<HTMLDetailsElement>(".latex-source")!;
		expect(details().open).toBe(false);

		details().open = true;
		details().dispatchEvent(new Event("toggle"));
		press(first.field, "Escape");
		await first.result;
		const second = await open("y");

		expect(details().open).toBe(true);
		details().open = false;
		details().dispatchEvent(new Event("toggle"));
		press(second.field, "Escape");
		expect(localStorage.getItem("blattbauer.latexSourceOpen")).toBe("false");
	});

	it("focuses the LaTeX or the visual field as the teacher left it last time", async () => {
		const source = () => popover().querySelector<HTMLInputElement>(".latex-source input")!;
		const details = () => popover().querySelector<HTMLDetailsElement>(".latex-source")!;
		const first = await open("x");
		details().open = true;
		details().dispatchEvent(new Event("toggle"));
		source().focus();
		press(source(), "Escape");
		await first.result;

		const second = await open("y");
		expect(document.activeElement).toBe(source());
		second.field.focus();
		press(second.field, "Escape");
		await second.result;

		const third = await open("z");
		expect(document.activeElement).toBe(third.field);
		source().focus();
		details().open = false;
		details().dispatchEvent(new Event("toggle"));
		press(third.field, "Escape");
		await third.result;

		const fourth = await open("w");
		expect(document.activeElement).toBe(fourth.field);
		press(fourth.field, "Escape");
	});

	it("offers a sum key with the product on shift on the numbers keyboard", async () => {
		await open("x");
		const [numbers] = window.mathVirtualKeyboard.layouts as [{ rows: ({ latex?: string; shift?: string } | string)[][] }];
		const keys = numbers.rows.flat().filter(key => typeof key !== "string");

		expect(keys).toContainEqual(expect.objectContaining({ latex: "\\sum_{#?}^{#?}", shift: "\\prod_{#?}^{#?}" }));
		press(popover().querySelector("math-field")!, "Escape");
	});

	it("double underlines from the accent menu, after the underline", async () => {
		const { result, field } = await open("x");
		const [accent] = (field as unknown as { menuItems: { submenu: { id: string; class: string; label: () => string; onMenuSelect: () => void }[] }[] }).menuItems;
		const [, double] = accent.submenu;

		expect(accent.submenu.map(item => item.id)).toEqual(["accent-underline", "accent-double-underline"]);
		expect(double.class).toBe("ML__center-menu");
		expect(double.label()).toBe("\\underline{\\underline{x}}");
		double.onMenuSelect();
		expect((field as unknown as { inserted: string }).inserted).toBe("\\underline{\\underline{#@}}");
		press(field, "Escape");
		await result;
	});

	it("confirms with the return key of the virtual keyboard, but not when the field only loses focus", async () => {
		const { result, field } = await open("x");
		let settled = false;
		void result.then(() => settled = true);

		field.blur();
		field.dispatchEvent(new Event("change"));
		await new Promise(resolve => setTimeout(resolve));
		expect(settled).toBe(false);
		field.focus();
		field.dispatchEvent(new Event("change"));

		expect(await result).toBe("x");
	});
});

describe("gap popover with MathLive", () => {
	beforeAll(() => Object.defineProperty(document, "fonts", { value: {}, configurable: true }));
	afterAll(() => delete (document as { fonts?: unknown }).fonts);

	const open = async (value: string, cursor: number) => {
		const result = editValue(editor, new DOMRect(), { ...gapOptions, value });
		const input = popover().querySelector("input")!;
		input.setSelectionRange(cursor, cursor);
		popover().querySelector<HTMLButtonElement>(".value-formula button")!.click();
		await vi.waitFor(() => expect(popover().querySelector("math-field")).not.toBeNull());
		return { result, input, field: popover().querySelector<HTMLElement & { value: string }>("math-field")! };
	};

	it("keeps the text input and puts a formula from the visual field at its cursor with Enter, then confirms the answer", async () => {
		const { result, input, field } = await open("3 km", 2);

		expect(document.activeElement).toBe(field);
		field.value = "\\cdot10^5";
		press(field, "Enter");

		expect(popover().querySelector("math-field")).toBeNull();
		expect([input.value, input.selectionStart, document.activeElement]).toEqual(["3 $\\cdot10^5$km", 13, input]);
		expect(popover().querySelector(".value-preview .katex")).not.toBeNull();
		press(input, "Enter");
		expect(await result).toBe("3 $\\cdot10^5$km");
	});

	it("goes back to the answer without the formula on Escape", async () => {
		const { result, input, field } = await open("x", 1);

		field.value = "y";
		press(field, "Escape");

		expect(popover().querySelector("math-field")).toBeNull();
		expect([input.value, document.activeElement]).toEqual(["x", input]);
		press(input, "Escape");
		expect(await result).toBeNull();
	});

	it("puts the formula in with the return key of the virtual keyboard instead of confirming the answer", async () => {
		const { result, input, field } = await open("", 0);
		let settled = false;
		void result.then(() => settled = true);

		field.value = "x^2";
		field.dispatchEvent(new Event("change"));
		await new Promise(resolve => setTimeout(resolve));

		expect([settled, input.value]).toEqual([false, "$x^2$"]);
		press(input, "Enter");
		expect(await result).toBe("$x^2$");
	});
});

describe("KaTeX options", () => {
	it("shows the borders of MathLive's menu, but no other HTML", () => {
		const element = document.createElement("span");
		katex.render("\\bbox[5px,border: 2px dashed black]{x+3}+\\bbox [yellow]{5}+\\bbox{6}+\\href{https://example.org}{7}", element, katexOptions);

		expect([...element.querySelectorAll<HTMLElement>(".katex-html [style*='inline-block']")].map(box => [box.style.padding, box.style.border, box.style.backgroundColor, box.textContent]))
			.toEqual([["5px", "2px dashed black", "", "x+3"], ["", "", "yellow", "5"]]);
		expect(element.querySelector(".katex-error, a")).toBeNull();
	});

	it("shows the colours of MathLive's menu in its palette and keeps other colours", () => {
		const element = document.createElement("span");
		katex.render("\\textcolor{lime}{3}+\\textcolor{Blue}{x}+\\textcolor{#ff0000}{5}+\\textcolor{dark-grey}{6}+\\colorbox{yellow}{7}+\\bbox[#00ff00]{8}", element, katexOptions);

		expect([...element.querySelectorAll<HTMLElement>(".katex-html [style*='color']")].map(part => part.style.color || part.style.backgroundColor))
			.toEqual(["rgb(99, 178, 21)", "rgb(13, 128, 242)", "rgb(255, 0, 0)", "rgb(102, 102, 102)", "rgb(255, 241, 194)", "rgb(0, 255, 0)"]);
		expect(element.querySelector(".katex-error")).toBeNull();
	});

	it("keeps the spacing of coloured operators", () => {
		const spacing = (latex: string) => katex.renderToString(latex, katexOptions).match(/mspace|mbin|mrel|mord/g);

		expect(spacing("x\\textcolor{red}{+3}=5")).toEqual(spacing("x+3=5"));
	});
});
