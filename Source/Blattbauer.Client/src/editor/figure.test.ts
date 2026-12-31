// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { addLines, angleAt, editLine, figureTemplates, inUnits, linesOf, movePoint, nextPointName, parseFigure, renderFigure, stretchSegment, turnRay, withOption, withQuoted } from "./figure";

const texts = (svg: string, className: string) => [...svg.matchAll(new RegExp(`class="${className}"[^>]*>([^<]*)<`, "g"))].map(match => match[1]);
const place = (svg: string, className: string, text: string) => {
	const [, x, y] = new RegExp(`<text x="([^"]+)" y="([^"]+)" class="${className}"[^>]*>${text}<`).exec(svg)!;
	return { x: Number(x), y: -Number(y) };
};

describe("figures", () => {
	it("reads points, shapes and labels", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 0)\nC = (0, 4) hidden\n\ntriangle A B C sides\nright-angle A\nsegment A B \"5 cm\"");

		expect(figure.errors).toEqual([]);
		expect(figure.points.get("C")).toEqual({ x: 0, y: 4, hidden: true, solutionOnly: false, line: 2 });
		expect(figure.shapes.map(shape => [shape.kind, shape.line])).toEqual([["polygon", 4], ["angle", 5], ["segment", 6]]);
	});

	it("names the line and the reason of what it cannot read, and draws the rest", () => {
		const figure = parseFigure("A = (0, 0)\nsegment A X\nwobble\nB = (1, two)\nray A 30°");

		expect(figure.errors).toEqual([
			{ line: 2, message: "Unknown point X" },
			{ line: 3, message: "Not understood: wobble" },
			{ line: 4, message: "Write coordinates like (2, 1.5)" },
		]);
		expect(figure.shapes).toHaveLength(1);
	});

	it("labels the points outside and the sides of a triangle after the opposite corner, in true size", () => {
		const svg = renderFigure(parseFigure("A = (0, 0)\nB = (4, 0)\nC = (0, 3)\ntriangle A B C sides"));

		expect(texts(svg, "figure-point")).toEqual(["A", "B", "C"]);
		expect(texts(svg, "figure-label")).toEqual(["c", "a", "b"]);
		expect(svg).toMatch(/viewBox="\S+ \S+ ([\d.]+) ([\d.]+)" width="\1cm" height="\2cm"/);
	});

	it("puts side labels outside, clear of the side", () => {
		const triangle = renderFigure(parseFigure("A = (0, 0)\nB = (4, 0)\nC = (0, 3)\ntriangle A B C sides"));
		const arrow = renderFigure(parseFigure("A = (0, 0)\nB = (3, 0)\nC = (4, 1)\nD = (3, 2)\nE = (0, 2)\npolygon A B C D E\nsegment B C \"1,4\""));
		const label = place(arrow, "figure-label", "1,4");

		expect(place(triangle, "figure-label", "c").y).toBeLessThan(-0.25);
		expect(label.x - label.y).toBeGreaterThan(3 + 0.4 * Math.SQRT2);
	});

	it("moves the labels of crossing diagonals off the crossing", () => {
		const svg = renderFigure(parseFigure("A = (0, 0)\nB = (5, -2)\nC = (10, 0)\nD = (5, 2)\npolygon A B C D\nsegment A C \"10 cm\"\nsegment B D \"6 cm\""));
		const across = place(svg, "figure-label", "10 cm");
		const up = place(svg, "figure-label", "6 cm");

		expect(Math.abs(across.x - 5)).toBeGreaterThan(1);
		expect(Math.abs(up.y)).toBeGreaterThan(0.5);
	});

	it("puts the name of a point away from the lines at it and off lines running through it", () => {
		const corner = renderFigure(parseFigure("S = (0, 0)\nA = (2, 0)\nB = (0, 2)\nsegment S A\nsegment S B"));
		const onRay = renderFigure(parseFigure("S = (0, 0) hidden\nA = (2, 0)\nray S 0°"));

		expect(place(corner, "figure-point", "S").x).toBeLessThan(0);
		expect(place(corner, "figure-point", "S").y).toBeLessThan(0);
		expect(Math.abs(place(onRay, "figure-point", "A").y)).toBeGreaterThan(0.25);
	});

	it("draws a dot at the centre of a circle or an arc", () => {
		const dot = `<circle class="figure-dot" cx="0" cy="0" r="0.05"/>`;

		expect(renderFigure(parseFigure("M = (0, 0)\ncircle M 2"))).toContain(dot);
		expect(renderFigure(parseFigure("M = (0, 0)\narc M 2 30° 150°"))).toContain(dot);
	});

	it("draws a dot at both ends of a segment, unless other ends are chosen, or the end is hidden or a corner", () => {
		const dots = (source: string) => [...renderFigure(parseFigure(`A = (0, 0)\nB = (2, 0)\n${source}`)).matchAll(/class="figure-dot" cx="([^"]+)"/g)].map(match => match[1]);

		expect(dots("segment A B")).toEqual(["0", "2"]);
		expect(dots("C = (4, 0)\nsegment A B\nsegment B C"), "B would be lost on the straight line").toEqual(["0", "2", "4"]);
		for (const ends of ["none", "marks", "arrow", "arrows", "inward"]) {
			expect(dots(`segment A B ends=${ends}`), ends).toEqual([]);
		}
		expect(dots("C = (4, 0)\nsegment A B ends=none\nsegment B C"), "none removes the dot at B although the other segment ends there").toEqual(["4"]);
		expect(dots("C = (4, 0) hidden\nsegment B C")).toEqual(["0", "2"]);
		expect(dots("C = (0, 2)\ntriangle A B C\nsegment A B \"2 cm\"")).toEqual([]);
	});

	it("draws a dot at a point a line runs through or a ray starts at, unless it is hidden", () => {
		const dot = `<circle class="figure-dot" cx="0" cy="0" r="0.05"/>`;

		expect(renderFigure(parseFigure("A = (0, 0)\nline A 30°"))).toContain(dot);
		expect(renderFigure(parseFigure("A = (0, 0)\nray A 30°"))).toContain(dot);
		expect(renderFigure(parseFigure("A = (0, 0) hidden\nline A 30°"))).not.toContain(dot);
		expect(renderFigure(parseFigure("A = (0, 0) hidden\nray A 30°"))).not.toContain(dot);
	});

	it("draws a dot at the vertex of a straight angle, but not where the sides of an angle bend", () => {
		const dot = `<circle class="figure-dot" cx="0" cy="0" r="0.05"/>`;

		expect(renderFigure(parseFigure("S = (0, 0)\nray S 20°\nray S 200°"))).toContain(dot);
		expect(renderFigure(parseFigure("S = (0, 0)\nray S 0°\nray S 50°"))).not.toContain(dot);
		expect(renderFigure(parseFigure("S = (0, 0)\nline S 0°\nray S 135°"))).not.toContain(dot);
	});

	it("leaves out the dots but not the names with ends=none, at a segment or the start of a ray", () => {
		const segment = renderFigure(parseFigure("A = (0, 0)\nB = (2, 0)\nsegment A B ends=none"));
		const ray = renderFigure(parseFigure("A = (0, 0)\nray A 30° ends=none"));

		expect(segment).toContain('<g data-line="2"><line x1="0" y1="0" x2="2" y2="0"/></g>');
		expect(texts(segment, "figure-point")).toEqual(["A", "B"]);
		expect(ray).not.toContain("figure-dot");
		expect(texts(ray, "figure-point")).toEqual(["A"]);
		expect(parseFigure("A = (0, 0)\nray A 30° ends=marks").errors).toEqual([{ line: 2, message: "Unknown ends marks" }]);
	});

	it("puts the name of a point where the teacher placed it", () => {
		const figure = parseFigure("A = (0, 0) label=below\nB = (2, 0)\nsegment A B");

		expect(place(renderFigure(figure), "figure-point", "A")).toEqual({ x: 0, y: -0.26 });
		expect(parseFigure("A = (0, 0) label=sideways").errors[0].message).toBe("Place labels above, below, left, right or like above-left");
	});

	it("shows a measured angle, and asks for one with its answer for the solution", () => {
		const svg = renderFigure(parseFigure("S = (0, 0) hidden\nray S 0°\nray S 65°\nray S 90°\nangle S 0° 65°\nangle S 65° 90° \"?\"\nangle S 0° 90° \"α\" solution=\"90°\""));

		expect(texts(svg, "figure-label")).toEqual(["65°"]);
		expect(texts(svg, "figure-ask")).toEqual(["?", "α"]);
		expect(texts(svg, "figure-answer")).toEqual(["25°", "90°"]);
		expect(texts(svg, "figure-point")).toEqual([]);
	});

	it("measures the angle between three points without going around the outside", () => {
		const svg = renderFigure(parseFigure("A = (0, 0)\nB = (4, 0)\nC = (1, 1)\nangle C A B"));

		expect(texts(svg, "figure-label")).toEqual(["45°"]);
	});

	it("marks a right corner of a triangle with an arc and a dot", () => {
		const svg = renderFigure(parseFigure("A = (0, 0)\nB = (3, 0)\nC = (0, 4)\ntriangle A B C\nright-angle A"));

		expect(svg).toContain('class="figure-arc"');
		expect(svg).toContain('class="figure-dot"');
		expect(parseFigure("A = (0, 0)\nright-angle A").errors[0].message).toBe("A is no corner of a triangle or polygon");
	});

	it("adds a handle with a larger grip to drag every point, and wide strokes to click parts, only when asked", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 1) hidden\nsegment A B");
		const svg = renderFigure(figure, { handles: true });

		expect(renderFigure(figure)).not.toContain("figure-handle");
		expect(renderFigure(figure)).not.toContain("figure-hits");
		expect([...svg.matchAll(/class="figure-handle" data-point="(\w)"/g)].map(match => match[1])).toEqual(["A", "B"]);
		expect([...svg.matchAll(/class="figure-handle figure-grip" data-point="(\w)"/g)].map(match => match[1])).toEqual(["A", "B"]);
		expect(svg).toContain('<g class="figure-hits" aria-hidden="true"><g data-line="2"><line x1="0" y1="0" x2="2" y2="-1"/>');
	});

	it("moves the names of points clear of their handles only when handles are drawn", () => {
		const figure = parseFigure("A = (0, 0) label=left");
		const nameX = (svg: string) => Number(/<text x="([-\d.]+)"[^>]*>A<\/text>/.exec(svg)![1]);

		expect(nameX(renderFigure(figure, { handles: true })), "the handle would otherwise cover the name").toBeCloseTo(nameX(renderFigure(figure)) - 0.14);
	});

	it("leaves out the visible handle of a point an arrow points at, but keeps its grip", () => {
		const visible = (source: string) => [...renderFigure(parseFigure(source), { handles: true }).matchAll(/class="figure-handle" data-point="(\w)"/g)].map(match => match[1]);
		const grips = (source: string) => [...renderFigure(parseFigure(source), { handles: true }).matchAll(/class="figure-handle figure-grip" data-point="(\w)"/g)].map(match => match[1]);
		const points = "A = (0, 0)\nB = (2, 0)\nC = (0, 2)\n";

		expect(visible(points + "segment A B ends=arrow\nsegment A C"), "an arrow tip only sits at B").toEqual(["A", "C"]);
		expect(visible(points + "segment A B ends=arrows"), "arrows sit at both ends").toEqual(["C"]);
		expect(visible(points + "segment A B ends=inward"), "inward arrows point at both ends").toEqual(["C"]);
		expect(visible(points + "segment A B ends=marks"), "strokes leave room for the handle").toEqual(["A", "B", "C"]);
		expect(grips(points + "segment A B ends=arrows"), "the points stay draggable").toEqual(["A", "B", "C"]);
	});

	it("moves a point in its own line and keeps the rest as written", () => {
		const source = "A = (0, 0)\n  B=(2, 1) hidden\nsegment A B";

		expect(movePoint(source, "B", 2.54, -1.06)).toBe("A = (0, 0)\n  B=(2.5, -1.1) hidden\nsegment A B");
	});

	it("moves a point on a time line to the nearest 5 minutes, written as a clock time", () => {
		const source = "numberline x=14:00..16:00\nA = (14:00, 0) value=\"a\"";
		const figure = parseFigure(source);
		const moved = inUnits(figure, { x: 14.77 * 4, y: 0 });

		expect(figure.time).toBe(true);
		expect(movePoint(source, "A", moved.x, moved.y, figure.time)).toBe("numberline x=14:00..16:00\nA = (14:45, 0) value=\"a\"");
		expect(parseFigure("numberline x=0..10").time).toBe(false);
	});

	it("sets the length of a segment by moving its end along it", () => {
		const source = "A = (1, 1)\nB = (4, 5)\nsegment A B";
		const figure = parseFigure(source);

		expect(stretchSegment(source, figure, 2, 10)).toBe("A = (1, 1)\nB = (7, 9)\nsegment A B");
		const scaled = "axes x=0..10 y=0..10 xunit=0.5\nA = (0, 0)\nB = (2, 0)\nsegment A B";

		expect(stretchSegment(scaled, parseFigure(scaled), 3, 3)).toBe("axes x=0..10 y=0..10 xunit=0.5\nA = (0, 0)\nB = (6, 0)\nsegment A B");
	});

	it("draws every template without errors", () => {
		for (const template of figureTemplates) {
			const figure = parseFigure(template.source);

			expect(figure.errors).toEqual([]);
			expect(renderFigure(figure)).toContain("<svg");
		}
	});

	it("turns a ray by its end and the angles written with its direction along", () => {
		const source = "S = (0, 0)\nray S 0°\nray S 65°\nangle S 0° 65° \"?\"\nline S 30°\nangle S 210° 0°";
		const figure = parseFigure(source);

		expect(renderFigure(figure, { handles: true })).toContain('class="figure-handle figure-grip figure-end" data-line="2"');
		expect(turnRay(source, figure, 2, 70, 4)).toBe("S = (0, 0)\nray S 0°\nray S 70° length=4\nangle S 0° 70° \"?\"\nline S 30°\nangle S 210° 0°");
		expect(turnRay(source, figure, 4, 40, 3).split("\n").slice(4)).toEqual(["line S 40°", "angle S 220° 0°"]);
		expect(parseFigure("S = (0, 0)\nray S 0° length=4").shapes[0]).toMatchObject({ length: 4 });
	});

	it("marks the angle a click lies in, between the lines nearest to it", () => {
		const rays = parseFigure("S = (0, 0)\nray S 0°\nray S 65°\nray S 90°");
		const triangle = parseFigure("A = (0, 0)\nB = (4, 0)\nC = (1, 3)\ntriangle A B C");

		expect(angleAt(rays, { x: 1, y: 0.5 })).toBe("angle S 0° 65°");
		expect(angleAt(rays, { x: 0.1, y: 1 })).toBe("angle S 65° 90°");
		expect(angleAt(triangle, { x: 0.6, y: 0.4 })).toBe("angle B A C");
		expect(angleAt(triangle, { x: 9, y: 9 })).toBeUndefined();
	});

	it("edits the text and options of a line and keeps the rest as written", () => {
		const source = "S = (0, 0)\nangle S 0° 65° \"?\" solution=\"65°\"";

		expect(editLine(source, 1, tokens => withQuoted(tokens, "α"))).toBe("S = (0, 0)\nangle S 0° 65° \"α\" solution=\"65°\"");
		expect(editLine(source, 1, tokens => withOption(withQuoted(tokens, undefined), "solution", undefined))).toBe("S = (0, 0)\nangle S 0° 65°");
		expect(editLine("segment A B", 0, tokens => withQuoted(withOption(tokens, "solution", "5 cm"), "?"))).toBe('segment A B "?" solution="5 cm"');
	});

	it("removes a point with every line that uses it and names new points by the next free letter", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 0)\nC = (0, 2)\nsegment A B\ntriangle A B C\ncircle C 1");

		expect(linesOf(figure, 1)).toEqual([1, 3, 4]);
		expect(linesOf(figure, 5)).toEqual([5]);
		expect(nextPointName(figure)).toBe("D");
		expect(addLines("A = (0, 0)\n\n", "B = (1, 1)")).toBe("A = (0, 0)\nB = (1, 1)");
	});

	it("draws an arc counterclockwise around its centre and only as wide as it reaches", () => {
		const figure = parseFigure("M = (0, 0) hidden\nP = (0, 2)\narc M 2 -45° 45°\narc M 1 P 180°");

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[1]).toMatchObject({ kind: "arc", center: "M", radius: 1, from: { point: "P" }, to: { degrees: 180 } });
		expect(renderFigure(parseFigure("M = (0, 0) hidden\narc M 2 -45° 45°"))).toContain('viewBox="-0.15 -1.564 2.3 3.128" width="2.3cm" height="3.128cm" role="img"><g class="figure-shapes"><g data-line="1"><path d="M1.414 1.414 A2 2 0 0 0 1.414 -1.414"/>');
		expect(linesOf(figure, 1)).toEqual([1, 3]);
	});

	it("colours an element and its labels from the colours of the text, and names an unknown colour", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 0)\nsegment A B \"5 cm\" color=red\nangle B A B \"?\" solution=\"0°\" color=blue\narc A 1 0° 90° color=pink");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([{ line: 5, message: "Unknown colour pink" }]);
		expect(svg).toContain('<g data-line="2" data-color="red">');
		expect(svg).toContain('class="figure-label" data-line="2" data-color="red">5 cm<');
		expect(svg).toContain('class="figure-ask" data-line="3" data-color="blue">?<');
		expect(svg).toContain('class="figure-answer" data-line="3">0°<');
	});

	it("draws lines dashed or dotted, keeps the style out of graph formulas, and names an unknown style", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 0)\nsegment A B style=dashed color=red\ncircle A 1 style=dotted\naxes x=0..2 y=0..2\ngraph y = x style=dashed\nsegment A B style=wavy");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([{ line: 7, message: "Unknown line style wavy" }]);
		expect(svg).toContain('<g data-line="2" data-color="red" data-style="dashed">');
		expect(svg).toContain('<g data-line="3" data-style="dotted">');
		expect(figure.shapes.find(shape => shape.kind === "graph")).toMatchObject({ formula: "x", style: "dashed" });
	});

	it("ends a segment with strokes across it, an arrow at its second point, arrows at both or arrows pointing in at both, and names unknown ends", () => {
		const figure = parseFigure("A = (0, 0)\nB = (0, 4)\nsegment A B \"4 m\" ends=marks\nsegment A B ends=arrow\nsegment A B ends=arrows\nsegment A B ends=dots\nsegment A B ends=inward");
		const svg = renderFigure(figure);
		const arrowAtB = `<path d="M-0.1 -3.75 L0 -4 L0.1 -3.75"/>`;

		expect(figure.errors).toEqual([{ line: 6, message: "Unknown ends dots" }]);
		expect(svg).toContain(`<g data-line="6"><line x1="0" y1="0" x2="0" y2="-4"/><path d="M-0.1 0.25 L0 0 L0.1 0.25"/><path d="M0.1 -4.25 L0 -4 L-0.1 -4.25"/></g>`);
		expect(svg).toMatch(/<g data-line="2"><line x1="0" y1="0" x2="0" y2="-4"\/><line x1="0.15" y1="0" x2="-0.15" y2="0"\/><line x1="0.15" y1="-4" x2="-0.15" y2="-4"\/>/);
		expect(svg).toContain(`<g data-line="3"><line x1="0" y1="0" x2="0" y2="-4"/>${arrowAtB}</g>`);
		expect(svg).toContain(`<g data-line="4"><line x1="0" y1="0" x2="0" y2="-4"/>${arrowAtB}<path d="M0.1 -0.25 L0 0 L-0.1 -0.25"/></g>`);
	});

	it("puts the label of a segment where it was moved to from the middle, lets the editor move it, and names a wrong offset", () => {
		const figure = parseFigure("A = (0, 0)\nB = (4, 0)\nsegment A B \"4 cm\" label-offset=0.5,-1\nsegment A B \"x\" label-offset=1");

		expect(figure.errors).toEqual([{ line: 4, message: "Write the label offset like label-offset=0.5,-1" }]);
		expect(renderFigure(figure)).toContain('<text x="2.5" y="1" class="figure-label" data-line="2">4 cm</text>');
		expect(renderFigure(figure, { handles: true })).toContain('class="figure-label" data-line="2" data-movable>');
	});

	it("labels rays and straight lines beside them, clear of their point, and moves the label from the middle of that stretch", () => {
		const source = "A = (0, 0)\nB = (3, 0) hidden\n";
		const figure = parseFigure(`${source}ray A 0° "r" length=4 label-offset=0.5,-1\nline A B "g" label-offset=0,1`);

		expect(figure.errors).toEqual([]);
		expect(renderFigure(figure)).toContain('<text x="2.5" y="1" class="figure-label" data-line="2">r</text>');
		expect(renderFigure(figure), "a line through B reaches 1 cm beyond it").toContain('<text x="2" y="-1" class="figure-label" data-line="3">g</text>');
		expect(renderFigure(parseFigure(source + "line A B")), "without a name there is no label").not.toContain("figure-label");
		for (let degrees = 0; degrees < 360; degrees += 5) {
			const label = place(renderFigure(parseFigure(`A = (0, 0)\nline A ${degrees}° "g"`)), "figure-label", "g");
			const [x, y] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
			expect(x * label.y - y * label.x, `the label stays on the left of the line at ${degrees}°`).toBeGreaterThan(0);
			expect(Math.hypot(label.x, label.y), "the label keeps clear of the point").toBeGreaterThan(0.6);
		}
	});

	it("fills polygons and circles under their outline, and names an unknown fill", () => {
		const figure = parseFigure("A = (0, 0)\nB = (2, 0)\nC = (1, 2)\ntriangle A B C fill=green color=red\ncircle A 1 fill=blue\npolygon A B C fill=yellow");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([{ line: 6, message: "Unknown colour yellow" }]);
		expect(svg).toContain('<g data-line="3" data-color="red"><polygon class="figure-fill" data-color="green" points="0,0 2,0 1,-2"/><polygon points="0,0 2,0 1,-2"/></g>');
		expect(svg).toContain('<circle class="figure-fill" data-color="blue" cx="0" cy="0" r="1"/><circle cx="0" cy="0" r="1"/>');
		expect(renderFigure(parseFigure("A = (0, 0)\nB = (2, 0)\nC = (1, 2)\ntriangle A B C"))).not.toContain("figure-fill");
	});

	it("draws axes with a number at every unit, one unit to the centimetre", () => {
		const figure = parseFigure("axes x=-2..3 y=-1..2");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(texts(svg, "figure-number")).toEqual(["-2", "-1", "1", "2", "3", "-1", "1", "2", "0"]);
		expect(texts(svg, "figure-label")).toEqual(["x", "y"]);
		expect(svg).toContain('<line x1="-2" y1="0" x2="3.5" y2="0"/>');
		expect(svg).toContain('<line x1="0" y1="1" x2="0" y2="-2.5"/>');
		expect(place(svg, "figure-number", "3")).toMatchObject({ x: 3 });
		expect(parseFigure("axes x=4..-4 y=0..2").errors[0].message).toBe("Write the axes like axes x=-4..4 y=-2..6");
	});

	it("draws a graph over the axes above it, only where it stays between their bottom and top", () => {
		const figure = parseFigure("axes x=-3..3 y=-1..4\ngraph y = x^2 color=blue\ngraph y=1/x solution\nB = (1, 1)");
		const svg = renderFigure(figure);
		const path = (line: number) => new RegExp(`<g data-line="${line}"[^>]*><path d="([^"]*)"`).exec(svg)![1];
		const ys = (line: number) => [...path(line).matchAll(/[ML]-?[\d.]+ (-?[\d.]+)/g)].map(match => -Number(match[1]));

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[1]).toMatchObject({ kind: "graph", formula: "x^2", solutionOnly: false, axes: { x: { range: [-3, 3] }, y: { range: [-1, 4] } } });
		expect(figure.shapes[2]).toMatchObject({ kind: "graph", formula: "1/x", solutionOnly: true });
		expect(path(1)).toMatch(/^M-2 -4L/);
		expect(Math.max(...ys(1))).toBe(4);
		expect(svg).toContain('<g data-line="2" class="figure-solution">');
		expect(Math.min(...ys(2))).toBe(-1);
		expect(Math.max(...ys(2))).toBe(4);
		expect(path(2).match(/M/g), "the branches on either side of 0 stay apart").toHaveLength(2);
		expect(parseFigure("graph y = x").errors[0].message).toBe("A graph needs axes in a line above it");
		expect(parseFigure("axes x=-1..1 y=-1..1\ngraph y = 2z").errors[0].message).toBe("Write the function like y = 0.5x^2 - 1");
		expect(linesOf(figure, 0)).toEqual([0, 1, 2]);
	});

	it("scales each axis by its centimetres per unit, with numbers far enough apart, and takes coordinates in its units", () => {
		const figure = parseFigure("axes x=0..100 y=0..3 xunit=0.1 yunit=2 yname=\"Weg in m\" xnumbers=solution\nP = (50, 1.5)\ngraph y = x / 50");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.scale).toEqual({ x: 0.1, y: 2 });
		expect(figure.points.get("P")).toMatchObject({ x: 5, y: 3 });
		expect(inUnits(figure, { x: 5, y: 3 })).toEqual({ x: 50, y: 1.5 });
		expect(svg).toContain('<line x1="0" y1="0" x2="10.5" y2="0"/>');
		expect(svg).toContain('<line x1="0" y1="0" x2="0" y2="-6.5"/>');
		expect(texts(svg, "figure-number figure-solution")).toEqual(["10", "20", "30", "40", "50", "60", "70", "80", "90", "100", "0"]);
		expect(texts(svg, "figure-number")).toEqual(["1", "2", "3"]);
		expect(texts(svg, "figure-label")).toEqual(["x", "Weg in m"]);
		expect(/<g data-line="2"><path d="M0 0L[^"]*L10 -4"/.test(svg)).toBe(true);
		expect(parseFigure("axes x=0..1 y=0..1 xunit=0").errors[0].message).toBe("Write the centimetres per unit like xunit=0.5");
	});

	it("puts listed ticks on an axis instead of the numbered ones", () => {
		const figure = parseFigure("axes x=0..1 y=-1..1 xunit=8\nxtick 0.5 \"½\"\nxtick 1\nxtick 0,25 solution");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[1]).toMatchObject({ kind: "tick", axis: "x", value: 0.5, label: "½" });
		expect(texts(svg, "figure-number")).toEqual(["-1", "1", "½", "1"]);
		expect(texts(svg, "figure-number figure-solution")).toEqual(["0.25"]);
		expect(svg).toContain('<g data-line="1"><line x1="4" y1="0.08" x2="4" y2="-0.08"/></g>');
		expect(svg).toContain('<g data-line="3" class="figure-solution"><line x1="2"');
		expect(parseFigure("xtick 1").errors[0].message).toBe("A tick needs axes in a line above it");
		expect(linesOf(figure, 0)).toEqual([0, 1, 2, 3]);
	});

	it("draws a number line with every number, and marks its points across it with the name above and a text below", () => {
		const figure = parseFigure("numberline x=0..4 xunit=2\nA = (1.5, 0) value=\"1.5\"\nB = (3, 0) solution");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[0]).toMatchObject({ kind: "axes", numberLine: true, x: { range: [0, 4], unit: 2, name: "" } });
		expect(texts(svg, "figure-number")).toEqual(["0", "1", "2", "3", "4"]);
		expect(texts(svg, "figure-label")).toEqual(["1.5"]);
		expect(svg).toContain('<line x1="0" y1="0" x2="8.5" y2="0"/>');
		expect(svg).not.toContain('y2="-0.5"');
		expect(svg).toContain('<line class="figure-mark" x1="3" y1="-0.2" x2="3" y2="0.2"/>');
		expect(svg).toContain('<line class="figure-mark figure-solution" x1="6"');
		expect(place(svg, "figure-point", "A")).toMatchObject({ x: 3 });
		expect(place(svg, "figure-point", "A").y).toBeGreaterThan(0.2);
		expect(place(svg, "figure-label", "1.5").y).toBeLessThan(-0.55);
		expect(texts(svg, "figure-point figure-solution")).toEqual(["B"]);
		expect(parseFigure("numberline x=3").errors[0].message).toBe("Write the number line like numberline x=0..10");
	});

	it("draws a time line with clock times at each step and short ticks between them", () => {
		const figure = parseFigure("numberline x=14:00..16:00 xstep=0:30 xminor=0:15\nA = (14:45, 0)");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[0]).toMatchObject({ kind: "axes", x: { range: [14, 16], unit: 4, time: true, step: 0.5, minor: 0.25 } });
		expect(texts(svg, "figure-number")).toEqual(["14:00", "14:30", "15:00", "15:30", "16:00"]);
		expect(texts(renderFigure(parseFigure("numberline x=8:00..9:00\nxtick 8:20")), "figure-number")).toEqual(["8:20"]);
		expect(svg).toContain('<line x1="57" y1="0.05" x2="57" y2="-0.05"/>');
		expect(svg).toContain('<line x1="58" y1="0.08" x2="58" y2="-0.08"/>');
		expect(svg).not.toContain('<line x1="58" y1="0.05"');
		expect(place(svg, "figure-point", "A")).toMatchObject({ x: 59 });
		expect(parseFigure("numberline x=0..10 xminor=0").errors[0].message).toBe("Write the steps like xstep=0.5 or xminor=0:15");
	});

	it("draws nothing of a hidden point, and places the name of a number line mark where it is asked for", () => {
		const svg = renderFigure(parseFigure("numberline x=0..4\nA = (1, 0) label=below value=\"a\"\nB = (3, 0) hidden value=\"3\""));

		expect(texts(svg, "figure-label")).toEqual(["a"]);
		expect(texts(svg, "figure-point")).toEqual(["A"]);
		expect(place(svg, "figure-point", "A")).toMatchObject({ x: 1 });
		expect(place(svg, "figure-point", "A").y).toBeLessThan(-0.55);
		expect(place(svg, "figure-label", "a").y).toBeLessThan(place(svg, "figure-point", "A").y);
	});

	it("draws gaps, formulas and lines in labels as on the sheet, larger and scaled down so thin lines stay", () => {
		const figure = parseFigure("numberline x=0..1 xunit=10\nxtick 0.5 \"$\\frac{1}{2}$\"\nxtick 1 \"[[1]]\"\nA = (0.3, 0) value=\":line[]\"\ntext (0.8, 1) \"x = [[$\\sqrt{2}$]] & <b>\"");
		const svg = renderFigure(figure);
		const rich = (line: string) => new RegExp(`<g transform="translate\\(([\\d.-]+) ([\\d.-]+)\\) scale\\(0.01\\)" class="([^"]+)"${line}><foreignObject x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"><div class="figure-rich"><span>([\\s\\S]*?)</span></div></foreignObject></g>`).exec(svg);

		expect(figure.errors).toEqual([]);
		const half = rich(' data-line="1"')!;
		expect(half[3]).toBe("figure-number");
		expect(Number(half[1])).toBe(5);
		expect(half[8]).toContain('class="katex"');
		expect(Number(half[7])).toBeGreaterThan(30);
		expect(Number(half[4])).toBe(-Number(half[6]) / 2);
		expect(rich(' data-line="2"')![8]).toBe('<span class="gap" style="--gap-length: 3">1</span>');
		expect(svg).toContain('<div class="figure-rich"><span><span class="gap blank"></span></span></div>');
		const text = rich(' data-line="4"')![8];
		expect(text).toMatch(/^x = <span class="gap" style="--gap-length: 3"><span class="katex">[\s\S]*<\/span><\/span> &amp; &lt;b>$/);
		expect(texts(svg, "figure-point")).toEqual(["A"]);
	});

	it("shows any point, line or shape marked as solution only in the solution, in the colour of answers unless it has its own", () => {
		const figure = parseFigure("A = (0, 0)\nB = (3, 0)\nC = (1, 2) solution\nsegment A B \"3 cm\" solution\ntriangle A B C sides solution color=blue\nright-angle A solution\ntext (1, 1) \"Lösung\" solution\nsegment A C");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.points.get("C")!.solutionOnly).toBe(true);
		expect(figure.points.get("A")!.solutionOnly).toBe(false);
		expect(figure.shapes.map(shape => shape.solutionOnly)).toEqual([true, true, true, true, false]);
		expect(figure.shapes[1]).toMatchObject({ kind: "polygon", points: ["A", "B", "C"], sides: true });
		expect(svg).toContain('<g data-line="3" class="figure-solution">');
		expect(svg).toContain('<g data-line="4" class="figure-solution" data-color="blue">');
		expect(svg).toContain('class="figure-label figure-solution" data-line="3">3 cm<');
		expect(svg).toContain('class="figure-point figure-solution">C<');
		expect(svg).toContain('class="figure-point">A<');
		expect(svg).toContain('<g data-line="7"><line');
	});

	it("puts squared or millimetre paper behind the figure", () => {
		const squares = renderFigure(parseFigure("grid\nA = (0, 0)\nB = (1, 1)"));
		const mm = renderFigure(parseFigure("grid mm\nA = (0, 0)\nB = (1, 1)"));
		const lines = (svg: string, pattern: string) => svg.match(new RegExp(`<line${pattern} x`, "g"))?.length ?? 0;

		expect(squares).toContain('<g class="figure-grid" data-kind="squares">');
		expect(lines(squares, "")).toBe(2 * 7);
		expect(mm).toContain('<g class="figure-grid" data-kind="mm">');
		expect(lines(mm, ` class="figure-cm"`)).toBe(2 * 4);
		expect(lines(mm, ` class="figure-half"`)).toBe(2 * 3);
		expect(lines(mm, "")).toBe(2 * (31 - 7));
		expect(parseFigure("grid 5mm").errors[0].message).toBe("Write grid or grid mm");
	});

	it("prints the drawing at its size, with labels, lines and handles as large as at full size", () => {
		const source = "A = (0, 0)\nB = (4, 0)\nC = (0, 3)\ntriangle A B C sides\nsegment A B \"$\\frac{1}{2}$\"";
		const full = renderFigure(parseFigure(source), { handles: true });
		const half = renderFigure(parseFigure(`size 50%\n${source}`), { handles: true });
		const box = (svg: string) => /viewBox="\S+ \S+ ([\d.]+) ([\d.]+)" width="([\d.]+)cm" height="([\d.]+)cm"/.exec(svg)!.slice(1).map(Number);
		const [width, height, printedWidth, printedHeight] = box(half);

		expect(parseFigure("size 50%").size).toBe(0.5);
		expect(printedWidth).toBeCloseTo(width / 2);
		expect(printedHeight).toBeCloseTo(height / 2);
		expect(box(full)[2]).toBeLessThan(width);
		expect(half).toContain('style="--figure-size: 0.5"');
		expect(full).not.toContain("--figure-size");
		expect(half).toContain('scale(0.02)');
		expect(half).toContain('class="figure-handle" data-point="A" cx="0" cy="0" r="0.28"');
		expect(parseFigure("size big").errors[0].message).toBe("Write the size like size 75%");
		expect(parseFigure("size 0%").errors[0].message).toBe("Write the size like size 75%");
	});

	it("draws solids in cavalier projection in cm, with the edges behind them dashed", () => {
		const figure = parseFigure("A = (1, 1) hidden\ncube A 2\npyramid A 3 4\nprism A 4 3 2.5\ncuboid A 4 2 3 solution\ncylinder A 1 3");
		const lines = (line: number) => new RegExp(`<g data-line="${line}"[^>]*>(.*?)</g>`).exec(renderFigure(figure))![1];
		const count = (line: number, pattern: string) => lines(line).match(new RegExp(pattern, "g"))?.length ?? 0;

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[0]).toMatchObject({ kind: "solid", solid: "cube", at: "A", sizes: [2], sides: false, labels: [] });
		expect(figure.shapes[3]).toMatchObject({ kind: "solid", solid: "cuboid", sizes: [4, 2, 3], solutionOnly: true });
		expect([1, 2, 3, 4].map(line => [count(line, "<line"), count(line, "figure-dashed")])).toEqual([[12, 3], [8, 3], [9, 3], [12, 3]]);
		expect(lines(1)).toContain('<line x1="1" y1="-1" x2="3" y2="-1"/>');
		expect(lines(1)).toContain(`<line class="figure-dashed" x1="1" y1="-1" x2="1.707" y2="-1.707"/>`);
		expect(count(5, "<path")).toBe(4);
		expect(count(5, "figure-dashed")).toBe(1);
		expect(lines(5)).toContain('<line x1="0" y1="-1" x2="0" y2="-4"/>');
	});

	it("labels the edges of solids and nets with their measures or the texts in quotes", () => {
		const svg = renderFigure(parseFigure("A = (0, 0) hidden\ncuboid A 4 2 3 sides\npyramid A 3 4 \"a\" \"h\"\ncube-net A 2 sides\ncuboid-net A 3 1 2 \"a\" \"b\" \"c\"\ncylinder A 1 3 \"r\""));

		expect(texts(svg, "figure-label")).toEqual(["4 cm", "2 cm", "3 cm", "a", "h", "2 cm", "a", "b", "c", "r"]);
		expect(svg).toMatch(/<g data-line="2">(?:<line[^>]*\/>){8}<line class="figure-dashed" x1="2.03" y1="-0.53" x2="2.03" y2="-4.53"\/>/);
		expect(svg).toMatch(/<g data-line="5">.*<line x1="0" y1="-3" x2="1" y2="-3"\/><\/g>/);
	});

	it("draws the nets of a cube and a cuboid around their front face", () => {
		const svg = renderFigure(parseFigure("A = (0, 0) hidden\ncuboid-net A 3 1 2"));

		expect(svg.match(/<polygon /g)).toHaveLength(6);
		expect(svg).toContain('<polygon points="-1,0 0,0 0,-2 -1,-2"/>');
		expect(svg).toContain('<polygon points="4,0 7,0 7,-2 4,-2"/>');
		expect(svg).toContain('<polygon points="0,1 3,1 3,0 0,0"/>');
	});

	it("names what is wrong with a solid", () => {
		expect(parseFigure("A = (0, 0)\ncuboid A 4 2").errors[0].message).toBe("A number is missing");
		expect(parseFigure("A = (0, 0)\ncube A 0").errors[0].message).toBe("Sizes must be greater than 0");
		expect(parseFigure("cube B 2").errors[0].message).toBe("Unknown point B");
	});

	it("draws vectors as arrows from a point to a point or by components in the units of the axes", () => {
		const figure = parseFigure("axes x=0..4 y=0..4 xunit=2\nA = (1, 1)\nB = (2, 1)\nvector A B \"a\"\nvector B (-1, 2) \"b\" color=blue");
		const svg = renderFigure(figure);

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[1]).toMatchObject({ kind: "vector", from: "A", to: "B", label: "a" });
		expect(figure.shapes[2]).toMatchObject({ kind: "vector", from: "B", to: { x: -2, y: 2 }, label: "b", color: "blue" });
		expect(svg).toContain('<g data-line="3"><line x1="2" y1="-1" x2="4" y2="-1"/><path d="M3.75 -1.1 L4 -1 L3.75 -0.9"/></g>');
		expect(texts(svg, "figure-label")).toEqual(["a", "b", "x", "y"]);
		expect(linesOf(figure, 2)).toEqual([2, 3, 4]);
	});

	it("draws the image of a polygon mirrored, rotated or moved, with primed names, also only in the solution", () => {
		const figure = parseFigure("P = (2, 0) hidden\nQ = (2, 1) hidden\nA = (0, 0)\nB = (1, 0)\nC = (0, 1)\nreflect A B C in P Q solution\nrotate A B C around A 90° fill=green\ntranslate A B C by (3, 1)");
		const svg = renderFigure(figure);
		const corners = (index: number) => (figure.shapes[index] as { corners: { x: number; y: number }[] }).corners.map(({ x, y }) => [Math.round(x * 10) / 10 + 0, Math.round(y * 10) / 10 + 0]);

		expect(figure.errors).toEqual([]);
		expect(figure.shapes[0]).toMatchObject({ kind: "image", transform: "reflect", of: ["A", "B", "C"], by: ["P", "Q"], solutionOnly: true });
		expect(corners(0)).toEqual([[4, 0], [3, 0], [4, 1]]);
		expect(corners(1)).toEqual([[0, 0], [0, 1], [-1, 0]]);
		expect(corners(2)).toEqual([[3, 1], [4, 1], [3, 2]]);
		expect(svg).toContain('<g data-line="5" class="figure-solution"><polygon points="4,0 3,0 4,-1"/></g>');
		expect(svg).toContain('<polygon class="figure-fill" data-color="green"');
		expect(texts(svg, "figure-point figure-solution")).toEqual(["A'", "B'", "C'"]);
		expect(texts(svg, "figure-point")).toEqual(["A'", "B'", "C'", "A'", "B'", "C'", "A", "B", "C"]);
		expect(linesOf(figure, 0)).toEqual([0, 5]);
		expect(parseFigure("A = (0, 0)\nB = (1, 0)\nC = (0, 1)\nreflect A B C").errors[0].message).toBe("Write the mirror image like reflect A B C in P Q");
		expect(parseFigure("A = (0, 0)\nB = (1, 0)\nC = (0, 1)\nrotate A B C around A").errors[0].message).toBe("Write the rotation like rotate A B C around Z 90°");
		expect(parseFigure("A = (0, 0)\nB = (1, 0)\nC = (0, 1)\ntranslate A B C by").errors[0].message).toBe("Write the translation like translate A B C by (3, 1)");
		expect(parseFigure("A = (0, 0)\nB = (1, 0)\nreflect A B in A B").errors[0].message).toBe("A polygon needs at least three points");
	});

	it("keeps the lines of the new parts as written when a point moves or an option changes", () => {
		const source = "A = (0, 0) hidden\ncuboid A 4 2 3 \"a\" sides solution\nvector A (1, 2) \"v\"\nreflect A A A in A A";
		const moved = movePoint(source, "A", 1, 2);

		expect(moved.split("\n").slice(1)).toEqual(source.split("\n").slice(1));
		expect(parseFigure(moved).shapes[0]).toMatchObject({ kind: "solid", sizes: [4, 2, 3], sides: true, labels: ["a"], solutionOnly: true });
		expect(editLine(source, 2, tokens => withQuoted(tokens, "w"))).toContain('vector A (1, 2) "w"');
		expect(editLine("translate A B C by (3, 1)", 0, tokens => withOption(tokens, "fill", "red"))).toBe("translate A B C by (3, 1) fill=red");
	});

	it("draws an empty figure as room to draw into only while editing", () => {
		expect(renderFigure(parseFigure(""))).toBe("");
		expect(renderFigure(parseFigure(""), { handles: true })).toContain('width="5.3cm"');
	});
});
