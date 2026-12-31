import type { KatexOptions } from "katex";
import type { MathfieldElement } from "mathlive";
import { language, t } from "../i18n";
import { numbersLayout } from "./math-keyboard";
import type { RichField } from "./popover";

let loading: Promise<RichField> | undefined;
const latexSourceOpenKey = "blattbauer.latexSourceOpen";
const latexSourceFocusedKey = "blattbauer.latexSourceFocused";

/** The part of KaTeX's untyped macro context that reads the options of `\bbox` and the colours of MathLive. */
interface MacroContext {
	consumeSpaces(): void;
	future(): { text: string };
	popToken(): unknown;
	consumeArg(delimiters?: string[]): { tokens: { text: string }[] };
}

/** MathLive's palettes for the colour names of its menu, which KaTeX would otherwise show in the much brighter colours of CSS. */
const textColors: Record<string, string> = {
	"red": "#d7170b", "orange": "#fe8a2b", "yellow": "#ffc02b", "lime": "#63b215", "green": "#21ba3a", "teal": "#17cfcf", "cyan": "#13a7ec", "blue": "#0d80f2",
	"indigo": "#63c", "purple": "#a219e6", "magenta": "#eb4799", "black": "#000", "dark-grey": "#666", "grey": "#A6A6A6", "light-grey": "#d4d5d2", "white": "#ffffff",
};
const backgroundColors: Record<string, string> = {
	"red": "#fbbbb6", "orange": "#ffe0c2", "yellow": "#fff1c2", "lime": "#d0e8b9", "green": "#bceac4", "teal": "#b9f1f1", "cyan": "#b8e5c9", "blue": "#b6d9fb",
	"indigo": "#d1c2f0", "purple": "#e3baf8", "magenta": "#f9c8e0", "black": "#353535", "dark-grey": "#8C8C8C", "grey": "#D0D0D0", "light-grey": "#F0F0F0", "white": "#ffffff",
};

/**
 * Teaches KaTeX the commands MathLive writes for the upright constants and the borders of its menu, which it does not know, and the colours of its menu.
 * Trusts only the styles of these borders, so formulas cannot add links or other HTML.
 */
export const katexOptions: KatexOptions = {
	throwOnError: false,
	trust: context => context.command === "\\htmlStyle",
	strict: (errorCode: string) => errorCode === "htmlExtension" ? "ignore" : "warn",
	macros: {
		"\\exponentialE": "\\mathrm{e}",
		"\\imaginaryI": "\\mathrm{i}",
		"\\imaginaryJ": "\\mathrm{j}",
		"\\differentialD": "\\mathrm{d}",
		"\\capitalDifferentialD": "\\mathrm{D}",
		"\\bbox": bbox,
		"\\textcolor": (context: MacroContext) => `\\begingroup\\color{${paletteColor(context, textColors)}}#1\\endgroup`,
		"\\colorbox": (context: MacroContext) => {
			const color = paletteColor(context, backgroundColors);
			return `\\fcolorbox{${color}}{${color}}{#1}`;
		},
	},
};

/**
 * Reads the colour of `\textcolor` or `\colorbox`, which then cannot be written again without expanding forever.
 * `\begingroup` keeps the spacing of `\textcolor`, unlike braces, and a frame in the background colour looks like `\colorbox`.
 */
function paletteColor(context: MacroContext, palette: Record<string, string>) {
	const color = context.consumeArg().tokens.reverse().map(token => token.text).join("").trim();
	return (palette[color.toLowerCase()] ?? color).replaceAll("#", "##");
}

/** Turns MathJax's `\bbox[5px,border: 2px dashed black]`, whose options are a padding, a background colour or CSS, into an HTML style. */
function bbox(context: MacroContext) {
	context.consumeSpaces();
	if (context.future().text !== "[") {
		return "";
	}
	context.popToken();
	const options = context.consumeArg(["]"]).tokens.reverse().map(token => token.text).join("").split(",").map(option => option.trim());
	const style = options.map(option => option.includes(":") ? option : /^[\d.]+[a-z]+$/.test(option) ? `padding: ${option}` : `background-color: ${option}`);
	return `\\htmlStyle{display: inline-block; ${style.join("; ")}}`;
}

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
