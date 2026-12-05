// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const style = document.createElement("style");
style.textContent = readFileSync("src/style.css", "utf8");
document.head.append(style);
const rules = [...style.sheet!.cssRules].filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule);
const color = (selector: string) => rules.findLast(rule => rule.selectorText === selector)?.style.color;

describe("solution switch", () => {
	it("shows the answers in the editor as faint without the solution and in the colour of the printed solution with it", () => {
		expect([color(".gap"), color('[data-mode="worksheet"] .choice-item input:checked::after')]).toEqual(["var(--muted)", "var(--muted)"]);
		expect([color('[data-mode="solution"] .gap'), color(".choice-item input:checked::after")]).toEqual(["var(--solution)", "var(--solution)"]);
	});

	it("shows solution steps only with the solution, marked in the colour of the solution", () => {
		expect(rules.findLast(rule => rule.selectorText === '[data-mode="worksheet"] .solution-steps')?.style.display).toBe("none");
		expect(rules.findLast(rule => rule.selectorText === ".solution-steps")?.style.borderLeft).toContain("var(--solution)");
	});
});
