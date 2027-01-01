// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import katex from "katex";

const style = document.createElement("style");
style.textContent = readFileSync("src/style.css", "utf8");
document.head.append(style);
const rules = [...style.sheet!.cssRules].filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule);
const color = (selector: string) => rules.findLast(rule => rule.selectorText === selector)?.style.color;

describe("solution switch", () => {
	it("shows the answers in the editor as faint without the solution and in the colour of the printed solution with it", () => {
		expect([color(".gap"), color('[data-mode="worksheet"] .choice-item input:checked::after'), color('[data-mode="worksheet"] .circle[data-correct]::after')]).toEqual(["var(--muted)", "var(--muted)", "var(--muted)"]);
		expect([color('[data-mode="solution"] .gap'), color(".choice-item input:checked::after"), color(".circle[data-correct]::after")]).toEqual(["var(--solution)", "var(--solution)", "var(--solution)"]);
	});

	it("shows solution steps only with the solution, marked in the colour of the solution", () => {
		expect(rules.findLast(rule => rule.selectorText === '[data-mode="worksheet"] .solution-steps')?.style.display).toBe("none");
		expect(rules.findLast(rule => rule.selectorText === ".solution-steps")?.style.borderLeft).toContain("var(--solution)");
	});
});

describe("print", () => {
	it("hides the header of the sheet also with a name line, as the page margin prints it", () => {
		const print = [...style.sheet!.cssRules].filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === "print")
			.flatMap(rule => [...rule.cssRules] as CSSStyleRule[]).findLast(rule => rule.selectorText === ".sheet-header")!.style;

		expect(rules.some(rule => rule.selectorText === ".sheet-header:has(> .name-line)" && rule.style.display === "grid")).toBe(true);
		expect([print.display, print.getPropertyPriority("display")]).toEqual(["none", "important"]);
	});

	it("keeps a task and an answer field each on one page, but may break between a task and the answer field below it", () => {
		const unbroken = [...style.sheet!.cssRules].filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === "print")
			.flatMap(rule => [...rule.cssRules] as CSSStyleRule[]).filter(rule => rule.style.breakInside === "avoid")
			.flatMap(rule => rule.selectorText.split(",").map(selector => selector.trim()));

		expect(unbroken).toEqual(expect.arrayContaining([".task", ".lines"]));
	});
});

describe("speed", () => {
	it("lays out the header without a rule for any element behind :has(), for which browsers restyle the whole sheet on every change", () => {
		const selectors = rules.flatMap(rule => rule.selectorText.split(",").map(selector => selector.trim()));

		expect(selectors.filter(selector => selector.startsWith(".sheet-header:has(") && /[\s>+~]\*$/.test(selector))).toEqual([]);
	});

	it("styles nothing around the sheet with :has(), for which browsers restyle every task whenever a tool is shown or hidden, on every character typed", () => {
		const nested = [...style.sheet!.cssRules].filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText !== "print").flatMap(rule => [...rule.cssRules] as CSSStyleRule[]);
		const selectors = [...rules, ...nested].flatMap(rule => rule.selectorText.split(",").map(selector => selector.trim()));

		expect(selectors.filter(selector => /^(body|main|\.layout|\.sheet):has\(/.test(selector))).toEqual([]);
	});

	it("skips blocks out of view only in the editor and on screen, as a skipped block keeps its margins to itself, which would move what is printed", () => {
		const within = (rule: CSSRule, media = ""): [string, CSSStyleRule][] => rule instanceof CSSStyleRule ? [[media, rule]]
			: [...(rule as CSSGroupingRule).cssRules ?? []].flatMap(inner => within(inner, rule instanceof CSSMediaRule ? rule.conditionText : media));
		const skipping = [...style.sheet!.cssRules].flatMap(rule => within(rule)).filter(([, rule]) => rule.cssText.includes("content-visibility"));

		expect(skipping.map(([media, rule]) => [media, rule.selectorText.startsWith("#editor > .ProseMirror > ")])).toEqual([["screen", true]]);
	});
});

describe("block tools", () => {
	it("show the caret in their fields while their block is selected", () => {
		expect(rules.findLast(rule => rule.selectorText === ".ProseMirror-hideselection :is(input, textarea)")?.style.caretColor).toBe("auto");
	});

	it("let clicks through to what they cover, such as a gap above a point summary, until their block is hovered", () => {
		const pointerEvents = (selector: string) => rules.findLast(rule => rule.selectorText.split(",").some(part => part.trim() === selector))?.style.pointerEvents;

		expect([pointerEvents(".block-colors"), pointerEvents(".score:hover > .block-colors")]).toEqual(["none", "auto"]);
	});
});

describe("headings", () => {
	it("take the header color of the sheet, and the blue of sheets without one", () => {
		const colorOf = (header: string) => rules.find(rule => rule.selectorText.includes(`.sheet[data-header-color="${header}"] :is(`) && rule.selectorText.includes(".ProseMirror h2"))?.style.getPropertyValue("--text-color").trim();

		expect(color(".ProseMirror h2")).toBe("var(--text-color, var(--sheet-accent))");
		expect(["blue", "green", "red", "orange", "purple", "gray"].map(colorOf)).toEqual(["#2f6fdb", "#2e7d32", "#c0392b", "#d9730d", "#7b3fb5", "#5f6b7a"]);
	});

	it("can have text set back to black, in the color of body text", () => {
		expect(rules.find(rule => rule.selectorText === '[data-color="black"]')?.style.getPropertyValue("--text-color").trim()).toBe("var(--ink)");
	});
});

describe("formulas", () => {
	it("keep space above a tall formula, so it does not touch the formula of the line above", () => {
		const formula = document.createElement("span");
		formula.className = "math";
		katex.render("2\\dfrac{3}{4}", formula);
		const strut = rules.findLast(rule => rule.selectorText === ".math .katex-strut")?.style;

		expect(formula.querySelector(".katex-strut")).not.toBeNull();
		expect([strut?.boxSizing, strut?.paddingTop]).toEqual(["content-box", "0.25em"]);
	});
});
