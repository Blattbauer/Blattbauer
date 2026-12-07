// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { quartiles } from "./chart";
import { linesOf, parseFigure, renderFigure } from "./figure";

const texts = (svg: string, className: string) => [...svg.matchAll(new RegExp(`class="${className}"[^>]*>([^<]*)<`, "g"))].map(match => match[1]);
const group = (svg: string, line: number) => new RegExp(`<g data-line="${line}"[^>]*>(.*?)</g>`).exec(svg)?.[0] ?? "";

describe("charts", () => {
	it("reads a chart and its entries as label and value, with decimal commas, options and solution", () => {
		const figure = parseFigure("barchart yname=\"Anzahl\"\nMo: 12\n\"Klasse 5a\": 2,5 color=red solution\nDi: [[8]]");

		expect(figure.errors).toEqual([]);
		expect(figure.shapes.map(shape => shape.kind === "data" ? [shape.label, shape.value, shape.numbers, shape.answer, shape.color, shape.solutionOnly] : shape.kind)).toEqual([
			"chart",
			["Mo", "12", [12], false, undefined, false],
			["Klasse 5a", "2,5", [2.5], false, "red", true],
			["Di", "[[8]]", [8], true, undefined, false],
		]);
	});

	it("names what is wrong with a chart or an entry in its line", () => {
		expect(parseFigure("Mo: 12\nhistogram\nvenn A\npiechart\nA: 0\nboxplot\nA: 3 x\nvenn A B\nA C: 1\ntree\nA//B: 1").errors).toEqual([
			{ line: 1, message: "An entry needs a chart in a line above it" },
			{ line: 2, message: "Write the class width like histogram width=5" },
			{ line: 3, message: "A Venn diagram has two or three sets, like venn A B" },
			{ line: 5, message: "Write a number above 0 after the colon, like A: 30" },
			{ line: 7, message: "Write the values after the colon, like A: 3 5 8" },
			{ line: 9, message: "Unknown set C" },
			{ line: 11, message: "Write the outcomes of a branch like A/B" },
		]);
	});

	it("draws bars from a scaled axis with the labels below and a value in a gap only in the solution", () => {
		const svg = renderFigure(parseFigure("barchart\nA: 4\nB: 7\nC: [[2]]"));

		expect(texts(svg, "figure-number")).toEqual(["0", "2", "4", "6", "8"]);
		expect(texts(svg, "figure-label")).toEqual(["A", "B", "C"]);
		expect(group(svg, 1)).toContain('<polygon class="chart-shade" data-shade="0" points="0.2,0 1,0 1,-2 0.2,-2"/>');
		expect(group(svg, 3)).toMatch(/^<g data-line="3"><g class="figure-solution"><polygon class="chart-shade"/);
	});

	it("leaves the line to and from an entry of a line chart that is only in the solution to the solution", () => {
		const svg = renderFigure(parseFigure("linechart\n1: 3\n2: 5 solution\n3: 4"));

		expect(group(svg, 2)).toContain('class="figure-solution"');
		expect(group(svg, 3)).toMatch(/<g class="figure-solution"><line x1="1.8"/);
		expect(svg.match(/class="figure-dot"/g)).toHaveLength(3);
	});

	it("labels the slices of a pie with their share in percent or in degrees, in grey levels", () => {
		const percent = renderFigure(parseFigure("piechart\nA: 50\nB: 30\nC: 20"));
		const angles = renderFigure(parseFigure("piechart angles\nA: 50\nB: [[30]]\nC: 20"));

		expect(texts(percent, "figure-label")).toEqual(["50 %", "A", "30 %", "B", "20 %", "C"]);
		expect([...percent.matchAll(/data-shade="(\d)"/g)].map(match => match[1])).toEqual(["0", "1", "2"]);
		expect(texts(angles, "figure-label")).toContain("180°");
		expect(angles).toContain('<span class="gap" style="--gap-length: 5">108°</span>');
	});

	it("finds the quartiles as the medians of the halves", () => {
		expect(quartiles([9, 2, 4, 4, 5, 6, 7])).toEqual([2, 4, 5, 7, 9]);
		expect(quartiles([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([1, 2.5, 4.5, 6.5, 8]);
		expect(quartiles([3])).toEqual([3, 3, 3, 3, 3]);
	});

	it("draws a box plot per entry on one axis", () => {
		const svg = renderFigure(parseFigure("boxplot xname=\"cm\"\nA: 0 2 4 6 8 10\nB: 5 10"));

		expect(texts(svg, "figure-number")).toEqual(["0", "2", "4", "6", "8", "10"]);
		expect(texts(svg, "figure-label")).toEqual(["cm", "A", "B"]);
		expect(group(svg, 1)).toContain('points="2,-1.9 8,-1.9 8,-2.5 2,-2.5"');
	});

	it("counts the values of a histogram in classes of the given width, from a multiple of it", () => {
		const svg = renderFigure(parseFigure("histogram width=10\nValues: 12 15 18 21 30 39,5"));

		expect(texts(svg, "figure-number")).toEqual(["0", "1", "2", "3", "10", "20", "30", "40"]);
		expect([...group(svg, 1).matchAll(/class="chart-shade" data-shade="0" points="([^"]+)"/g)].map(match => match[1])).toEqual([
			"0,0 1,0 1,-4 0,-4",
			"1,0 2,0 2,-1.333 1,-1.333",
			"2,0 3,0 3,-2.667 2,-2.667",
		]);
	});

	it("draws a tree from the paths of its branches, with the probabilities beside them", () => {
		const svg = renderFigure(parseFigure("tree\nA: 0.3\nB: 0.7\nA/A: [[0.2]]\nA/B: 0.8"));

		expect(texts(svg, "figure-label")).toEqual(["A", "0.3", "B", "0.7", "A", "", "B", "0.8"]);
		expect(svg).toContain('<span class="gap" style="--gap-length: 4">0.2</span>');
		expect(group(svg, 1)).toContain('<line x1="0" y1="1.125" x2="2.3" y2="0.45"/>');
	});

	it("puts the entries of a Venn diagram into their regions and outside", () => {
		const svg = renderFigure(parseFigure("venn A B C\nA B C: 1\nA: 2\noutside: 3"));
		const at = (text: string) => new RegExp(`<text x="([^"]+)" y="([^"]+)" class="figure-label"[^>]*>${text}<`).exec(svg)!.slice(1).map(Number);

		expect(svg.match(/<circle cx/g)).toHaveLength(3);
		expect(at("1")).toEqual([0, 0]);
		expect(at("2")[0]).toBeLessThan(-1.3);
		expect(at("3")[0]).toBeGreaterThan(2.5);
	});

	it("removes the entries with their chart", () => {
		expect(linesOf(parseFigure("barchart\nA: 1\nB: 2"), 0)).toEqual([0, 1, 2]);
	});
});
