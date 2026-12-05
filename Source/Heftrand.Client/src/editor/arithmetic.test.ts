// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { layoutExercise, renderArithmetic } from "./arithmetic";

/** The squares row by row, one character each, with the lines as dashes in rows of their own above the row they stand on. */
function picture(exercise: string, solution = true): string[] {
	const layout = layoutExercise(exercise);
	const lines: string[] = [];
	for (let row = 0; row < layout.rows; row++) {
		const rules = layout.rules.filter(rule => rule.row === row && (solution || !rule.solution));
		if (rules.length > 0) {
			lines.push([...Array(layout.cols).keys()].map(col => rules.some(rule => col >= rule.from && col <= rule.to) ? "-" : " ").join("").trimEnd());
		}
		const squares = Array<string>(layout.cols).fill(" ");
		for (const cell of layout.cells.filter(cell => cell.row === row && (solution || !cell.solution))) {
			squares[cell.col] = cell.text;
		}
		lines.push(squares.join("").trimEnd());
	}
	return lines;
}

describe("written calculation", () => {
	it("writes sums one below the other with their carries above the line", () => {
		expect(picture("347 + 285")).toEqual([
			" 347",
			"+285",
			" 11",
			"----",
			" 632",
		]);
		expect(picture("999+1+20")).toEqual([
			"  999",
			"+   1",
			"+  20",
			" 111",
			"-----",
			" 1020",
		]);
	});

	it("writes differences with the carries of subtracting by adding up", () => {
		expect(picture("802 - 469")).toEqual([
			" 802",
			"-469",
			" 11",
			"----",
			" 333",
		]);
	});

	it("writes products with the partial products below, each ending under its digit", () => {
		expect(picture("56 · 34")).toEqual([
			"56·34",
			"-----",
			" 168",
			"  224",
			"  1",
			" ----",
			" 1904",
		]);
		expect(picture("347 * 6")).toEqual([
			"347·6",
			"-----",
			" 2082",
		]);
	});

	it("writes long division with the quotient after the equals sign and the remainders below", () => {
		expect(picture("936 : 4")).toEqual([
			"936:4=234",
			"13",
			" 16",
			"  0",
		]);
		expect(picture("1237 : 12")).toEqual([
			"1237:12=103 R 1",
			" 03",
			"  37",
			"   1",
		]);
	});

	it("leaves the squares of results and steps empty on the worksheet", () => {
		expect(picture("347 + 285", false)).toEqual([" 347", "+285", "", "----", ""]);
		expect(picture("56 · 34", false)).toEqual(["56·34", "-----", "", "", "", ""]);
		expect(picture("936 : 4", false)).toEqual(["936:4=", "", "", ""]);
	});

	it("names what it cannot calculate", () => {
		for (const exercise of ["", "347", "3,5 + 1", "3 + 4 - 1", "2 · 3 · 4", "x + 1", "12345678 + 1"]) {
			expect(() => layoutExercise(exercise), exercise).toThrow("Write an exercise like 347 + 285, 802 - 469, 56 · 34 or 936 : 4");
		}
		expect(() => layoutExercise("4 - 5")).toThrow("The result of a subtraction must not be negative");
		expect(() => layoutExercise("4 : 0")).toThrow("Nothing can be divided by 0");
	});

	it("draws each exercise in squares of 5 mm side by side, and an error for an exercise it cannot read", () => {
		const element = document.createElement("div");
		element.innerHTML = renderArithmetic("347 + 285\n4 : 0");

		const svg = element.querySelector("svg")!;
		expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["30mm", "30mm"]);
		expect(element.querySelectorAll("text.arithmetic-solution")).toHaveLength(5);
		expect(element.querySelector(".arithmetic-error")!.textContent).toBe("4 : 0: Nothing can be divided by 0");
	});
});
