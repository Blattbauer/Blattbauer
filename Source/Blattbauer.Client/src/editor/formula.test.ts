// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseFormula } from "./formula";

describe("formulas", () => {
	it("reads terms in x as teachers write them", () => {
		const at = (formula: string, x: number) => parseFormula(formula)(x);

		expect(at("0.5x^2 - 1", 2)).toBe(1);
		expect(at("0,5x² − 1", 2)).toBe(1);
		expect(at("2(x + 1)", 3)).toBe(8);
		expect(at("(x + 1)(x - 1)", 3)).toBe(8);
		expect(at("-x^2", 3)).toBe(-9);
		expect(at("2^-1 · x", 4)).toBe(2);
		expect(at("x³ : 3 + 4 * x / 2", 3)).toBe(15);
		expect(at("3 - 2 - 1", 0)).toBe(0);
		expect(at("sin(x)^2 + cos(x)^2", 1.2)).toBeCloseTo(1);
		expect(at("√(x + 1) + sqrt x + abs(-x) + 2pi", 3)).toBeCloseTo(2 + Math.sqrt(3) + 3 + 2 * Math.PI);
		expect(at("1/x", 0)).toBe(Infinity);
	});

	it("names what it cannot read", () => {
		for (const formula of ["", "2y", "x +", "(x + 1", "x)", "x ^"]) {
			expect(() => parseFormula(formula), formula).toThrow("Write the function like y = 0.5x^2 - 1");
		}
	});
});
