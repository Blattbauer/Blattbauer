import type { MathfieldElement } from "mathlive";
import { language, t } from "../i18n";
import { numbersLayout } from "./math-keyboard";
import type { RichField } from "./popover";

let loading: Promise<RichField> | undefined;
const latexSourceOpenKey = "blattbauer.latexSourceOpen";
const latexSourceFocusedKey = "blattbauer.latexSourceFocused";

/** Teaches KaTeX the commands MathLive writes for the upright constants, which it does not know. */
export const katexOptions = {
	throwOnError: false,
	macros: {
		"\\exponentialE": "\\mathrm{e}",
		"\\imaginaryI": "\\mathrm{i}",
		"\\imaginaryJ": "\\mathrm{j}",
		"\\differentialD": "\\mathrm{d}",
		"\\capitalDifferentialD": "\\mathrm{D}",
	},
};

/**
 * Loads MathLive when the first formula is edited, as it is large, or returns null where it cannot measure the fonts
 * to lay out formulas, like in jsdom. A failed load, for example offline before it was cached, is tried again next time.
 * MathLive loads no fonts, as KaTeX's styles bring the same ones, and plays no sounds, which would load from a folder Vite does not copy.
 */
export function visualFormula(): Promise<RichField> | null {
	if (!("fonts" in document)) {
		return null;
	}
	loading ??= import("mathlive").then(({ MathfieldElement, convertLatexToMarkup }) => {
		MathfieldElement.fontsDirectory = null;
		MathfieldElement.soundsDirectory = null;
		MathfieldElement.locale = language;
		MathfieldElement.decimalSeparator = language === "de" ? "," : ".";
		window.mathVirtualKeyboard.layouts = [numbersLayout, "symbols", "alphabetic", "greek"];
		return { label: t("Formula"), create: value => mathField(new MathfieldElement(), value, convertLatexToMarkup) };
	}, (error: unknown) => {
		loading = undefined;
		throw error;
	});
	return loading;
}

/**
 * Leaves empty boxes, like an unfilled denominator, out of the value, as KaTeX cannot show MathLive's placeholders.
 * Confirms with the return key of the virtual keyboard as with Enter, but not when a change event only means the field lost focus.
 * Shows the virtual keyboard inside the popover, so pressing its keys does not count as a click elsewhere that closes it.
 * The LaTeX below opens, and takes the focus, as the teacher left it last, so those who write LaTeX directly need not open or click it each time.
 */
function mathField(field: MathfieldElement, value: string, toMarkup: (latex: string) => string) {
	field.addEventListener("mount", () => field.menuItems = withDoubleUnderline(field, field.menuItems, toMarkup), { once: true });
	field.value = value;
	Object.defineProperty(field, "value", {
		get: () => field.getValue("latex-without-placeholders"),
		set: (latex: string) => field.setValue(latex),
	});
	const below = document.createElement("details");
	below.className = "latex-source";
	below.open = localStorage.getItem(latexSourceOpenKey) === "true";
	below.addEventListener("toggle", () => localStorage.setItem(latexSourceOpenKey, String(below.open)));
	const summary = document.createElement("summary");
	summary.textContent = "LaTeX";
	const source = document.createElement("input");
	source.value = value;
	source.autocomplete = "off";
	source.spellcheck = false;
	source.setAttribute("aria-label", t("Formula in LaTeX"));
	below.append(summary, source);
	field.addEventListener("focusin", () => window.mathVirtualKeyboard.container = field.closest("form"));
	field.addEventListener("input", () => source.value = field.value);
	field.addEventListener("change", () => field.hasFocus() && field.closest("form")?.requestSubmit());
	source.addEventListener("input", () => field.setValue(source.value, { silenceNotifications: true }));
	field.addEventListener("focusin", () => localStorage.setItem(latexSourceFocusedKey, "false"));
	source.addEventListener("focusin", () => localStorage.setItem(latexSourceFocusedKey, "true"));
	return { field, below, focus: below.open && localStorage.getItem(latexSourceFocusedKey) === "true" ? source : field };
}

type MenuItem = MathfieldElement["menuItems"][number];

/** Adds a double underline after the underline of the accent menu, as results are marked that way in school. */
function withDoubleUnderline(field: MathfieldElement, items: readonly MenuItem[], toMarkup: (latex: string) => string): MenuItem[] {
	return items.flatMap<MenuItem>(item => {
		if ("submenu" in item) {
			return [{ ...item, submenu: withDoubleUnderline(field, item.submenu, toMarkup) }];
		}
		if (!("onMenuSelect" in item) || item.id !== "accent-underline") {
			return [item];
		}
		return [item, {
			...item,
			id: "accent-double-underline",
			label: () => toMarkup(`\\underline{\\underline{${field.getValue(field.selection)}}}`),
			onMenuSelect: () => field.insert("\\underline{\\underline{#@}}", { selectionMode: "item" }),
		}];
	});
}
