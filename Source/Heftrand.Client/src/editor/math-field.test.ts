// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addMissingBrowserApis } from "../test/page";
import { extensions, formulaOptions } from "./extensions";
import { editValue } from "./popover";

vi.mock("mathlive", () => {
	class MathfieldElement extends HTMLElement {
		static fontsDirectory: string | null = "./fonts";
		static soundsDirectory: string | null = "./sounds";
		static locale = "en";
		static decimalSeparator = ".";
		latex = "";
		connectedCallback() {
			this.tabIndex = 0;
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
	return { MathfieldElement };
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
		expect(localStorage.getItem("heftrand.latexSourceOpen")).toBe("false");
	});

	it("offers a sum key with the product on shift on the numbers keyboard", async () => {
		await open("x");
		const [numbers] = window.mathVirtualKeyboard.layouts as [{ rows: ({ latex?: string; shift?: string } | string)[][] }];
		const keys = numbers.rows.flat().filter(key => typeof key !== "string");

		expect(keys).toContainEqual(expect.objectContaining({ latex: "\\sum_{#?}^{#?}", shift: "\\prod_{#?}^{#?}" }));
		press(popover().querySelector("math-field")!, "Escape");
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
