import katex from "katex";
import { language, t } from "../i18n";
import { chartMarks, chartTypes, mean, readEntry, wings, type Chart, type ChartType, type Entry, type Mark } from "./chart";
import { parseFormula } from "./formula";
import { katexOptions } from "./math-field";

/**
 * A geometric figure written as lines of text, one element each, in centimetres on the printed page with y pointing up:
 * `A = (0, 0)`, `A = (0, 0) hidden label=below`, `segment A B "5 cm"` with a dot at each end, `segment A B "4 m" ends=marks` with a short stroke across each end instead, `ends=arrow` or `ends=arrows` with an arrow at B or at both ends, `ends=inward` with arrows outside both ends pointing at them, or `ends=none` with nothing, `label-offset=0.5,-1` with its label moved that far from the middle of the segment, `ray S 65° "g"` with a dot at its start unless it is a corner or has `ends=none`, `line S 30° "g"`, whose labels move the same way, `triangle A B C sides`, `polygon A B C D`,
 * `circle M 2`, `arc M 2 30° 150°`, `angle S 0° 65° "?"`, `angle B A C`, `right-angle A`, `text (1, 2) "…"`, `grid` or `grid mm`,
 * `size 75%` to print the drawing at that size, with its labels and lines as they are,
 * `numberline x=0..10`, whose points are marked across it and take a text below like `value="2.5"`, or in clock times `numberline x=14:00..16:00`,
 * and `axes x=-4..4 y=-2..6` and below them `graph y = 0.5x^2 - 1` and `xtick 0.5 "½"`. `solution` at the end of a line shows the element only in the solution.
 * Axes take the centimetres per unit, like `xunit=0.1`, or per hour on a time axis, a name, like `yname="Weg in m"`, `xnumbers=solution` to show their numbers only
 * in the solution, the step between their numbers, like `xstep=0:30`, and short ticks between them, like `xminor=0:15`. Coordinates are then in the units of the first axes.
 * Elements other than points take a colour of the text colours, like `segment A B color=red`, and polygons and circles
 * a light fill of one, like `triangle A B C fill=green`, and lines a style, `style=dashed` or `style=dotted`. Charts are described in {@link chartTypes}.
 * Solids are drawn in cavalier projection from their front bottom left corner, or the centre of the base of a cylinder, in cm:
 * `cube A 3`, `cuboid A 4 2 3` (width, depth, height), `cylinder M 1.5 4` (radius, height), `prism A 4 3 2.5` (width, depth, height of the
 * triangle), `pyramid A 3 4` (side, height), and the nets `cube-net A 2` and `cuboid-net A 4 2 3` from the lower left corner of their front face.
 * They take `sides` for their measures or texts in quotes for their edges in the order of their sizes.
 * `vector A B "a"` and `vector A (3, 2)` draw arrows, and `reflect A B C in P Q`, `rotate A B C around Z 90°` and `translate A B C by (3, 1)`
 * the image A'B'C' of a polygon.
 */
export interface Figure {
	points: Map<string, Point>;
	shapes: Shape[];
	/** Squared paper with 5 mm squares or millimetre paper behind the figure. */
	grid?: "squares" | "mm";
	/** How much larger the drawing prints than its centimetres, from `size 75%`; labels and lines keep their size. */
	size: number;
	/** Centimetres per unit of the coordinates, from the first axes. */
	scale: { x: number; y: number };
	/** Whether the x coordinates are clock times, from the first axes. */
	time: boolean;
	errors: { line: number; message: string }[];
}

export interface Point {
	x: number;
	y: number;
	hidden: boolean;
	solutionOnly: boolean;
	/** Where the name goes when placing it automatically would not do, one of {@link labelPositions}. */
	label?: string;
	/** A text below the point, like its value on a number line. */
	value?: string;
	/** The line of the source that names the point, counted from 0. */
	line: number;
}

type Direction = { point: string } | { degrees: number };

type Labelled = { label: string; labelOffset?: { x: number; y: number } };

type ShapeData =
	| { kind: "segment"; from: string; to: string; ends?: SegmentEnds } & Labelled
	| { kind: "ray" | "line"; from: string; toward: Direction; length: number; ends?: "none" } & Labelled
	| { kind: "polygon"; points: string[]; sides: boolean; fill?: string }
	| { kind: "circle"; center: string; radius: number; fill?: string }
	| { kind: "arc"; center: string; radius: number; from: Direction; to: Direction }
	| { kind: "angle"; vertex: string; from: Direction; to: Direction; reflex: boolean; right: boolean; corner: boolean; label?: string; solution?: string }
	| { kind: "text"; at: { x: number; y: number } | string; text: string }
	| Axes
	| { kind: "graph"; formula: string; term: (x: number) => number; axes: Axes }
	| { kind: "tick"; axis: "x" | "y"; value: number; label?: string; axes: Axes }
	| Chart
	| Entry
	| { kind: "solid" | "net"; solid: Solid; at: string; sizes: number[]; sides: boolean; labels: string[] }
	| { kind: "vector"; from: string; to: string | { x: number; y: number }; label: string }
	| { kind: "image"; transform: "reflect" | "rotate" | "translate"; of: string[]; by: string[]; corners: { x: number; y: number }[]; fill?: string };

type Solid = "cube" | "cuboid" | "cylinder" | "prism" | "pyramid";
const solidSizes: Record<Solid, number> = { cube: 1, cuboid: 3, cylinder: 2, prism: 3, pyramid: 2 };
const transforms = {
	reflect: { keyword: "in", usage: "Write the mirror image like reflect A B C in P Q" },
	rotate: { keyword: "around", usage: "Write the rotation like rotate A B C around Z 90°" },
	translate: { keyword: "by", usage: "Write the translation like translate A B C by (3, 1)" },
};

/** A coordinate system, or a number line, which has only the x axis. */
type Axes = { kind: "axes"; numberLine: boolean; x: Axis; y: Axis };

export interface Axis {
	/** From and to, in units. */
	range: [number, number];
	/** Centimetres per unit. */
	unit: number;
	name: string;
	numbersOnlyInSolution: boolean;
	/** Whether its numbers are clock times, written like 14:30 and counted in hours. */
	time: boolean;
	/** The step between its numbers, when not chosen to fit the unit. */
	step?: number;
	/** The step between the short ticks without numbers. */
	minor?: number;
}

/** An element of the figure and the line of the source it is written in, counted from 0. */
export type Shape = ShapeData & { line: number; color?: string; style?: string; solutionOnly: boolean };

/** The colours the text can have, so a figure prints like the text around it. */
export const colors = ["red", "blue", "green", "orange", "purple", "gray"];
/** What a segment can have at its ends instead of dots: nothing, a stroke across each, an arrow at its second point, an arrow at each, or arrows outside its ends pointing at them. */
export const segmentEnds = ["none", "marks", "arrow", "arrows", "inward"] as const;
type SegmentEnds = typeof segmentEnds[number];
/** The ways a line can be drawn other than solid. */
export const lineStyles = ["dashed", "dotted"];
const defaultLength = 3;
const tokenPattern = /([\w-]+)=(?:"([^"]*)"|([^\s"]+))|"([^"]*)"|\(([^)]*)\)|(\S+)/g;
const degreesPattern = /^(-?\d+(?:\.\d+)?)°?$/;
const timePattern = /^(\d{1,2}):([0-5]\d)$/;
/** Centimetres per hour on a time axis that does not say. */
export const timeUnit = 4;
/** The positions of a point's name, counterclockwise from the right in steps of 45°. */
export const labelPositions = ["right", "above-right", "above", "above-left", "left", "below-left", "below", "below-right"];

export function parseFigure(source: string): Figure {
	const lines = source.split("\n").map(text => [...text.matchAll(tokenPattern)].map(([, key, value, bare, quoted, pair, word]): Token =>
		key !== undefined ? { key, value: value ?? bare } : quoted !== undefined ? { quoted } : pair !== undefined ? { pair } : { word }));
	const first = lines.find(tokens => tokens[0]?.word === "axes" || tokens[0]?.word === "numberline");
	const option = (name: string) => first?.find(token => token.key === name)?.value;
	const unit = (name: string) => Number(option(`${name}unit`) ?? (option(name)?.includes(":") ? timeUnit : 1)) || 1;
	const figure: Figure = { points: new Map(), shapes: [], scale: { x: unit("x"), y: unit("y") }, time: option("x")?.includes(":") ?? false, size: 1, errors: [] };
	source.split("\n").forEach((text, index) => {
		const tokens = lines[index];
		if (tokens.length === 0 || tokens[0].word?.startsWith("//")) {
			return;
		}
		try {
			readLine(figure, tokens, index, text);
		} catch (error) {
			figure.errors.push({ line: index + 1, message: (error as Error).message });
		}
	});
	return figure;
}

type Token = { key?: string; value?: string; quoted?: string; pair?: string; word?: string };

function readLine(figure: Figure, tokens: Token[], line: number, text: string) {
	const all = tokens.filter(token => token.word !== undefined).map(token => token.word!);
	const solutionOnly = all.length > 1 && all.at(-1) === "solution";
	const words = solutionOnly ? all.slice(0, -1) : all;
	const quoted = tokens.find(token => token.quoted !== undefined)?.quoted;
	const option = (name: string) => tokens.find(token => token.key === name)?.value;
	const point = (name: string | undefined) => {
		if (!name || !figure.points.has(name)) {
			throw new Error(name ? t("Unknown point {name}", { name }) : t("A point is missing"));
		}
		return name;
	};
	const direction = (word: string | undefined): Direction => {
		const degrees = degreesPattern.exec(word ?? "");
		return degrees ? { degrees: Number(degrees[1]) } : { point: point(word) };
	};
	const number = (text: string | undefined, fallback?: number) => {
		const value = text === undefined ? fallback : valueOf(text);
		if (value === undefined || !Number.isFinite(value)) {
			throw new Error(t("A number is missing"));
		}
		return value;
	};
	const labelled = (): Labelled => {
		const offset = option("label-offset")?.split(",").map(Number);
		if (offset && (offset.length !== 2 || !offset.every(Number.isFinite))) {
			throw new Error(t("Write the label offset like label-offset=0.5,-1"));
		}
		return { label: quoted ?? "", labelOffset: offset && { x: offset[0], y: offset[1] } };
	};
	const [command, ...rest] = words;
	if (tokens[1]?.word === "=" && tokens[2]?.pair !== undefined) {
		if (!/^[A-Za-z][A-Za-z0-9']*$/.test(command)) {
			throw new Error(t("Points are named with letters, like A or P1"));
		}
		const label = option("label");
		if (label !== undefined && !labelPositions.includes(label)) {
			throw new Error(t("Place labels above, below, left, right or like above-left"));
		}
		figure.points.set(command, { ...inCentimetres(figure, coordinates(tokens[2].pair)), hidden: words.includes("hidden"), solutionOnly, label, value: option("value"), line });
		return;
	}
	const [color, fill] = ["color", "fill"].map(option);
	for (const value of [color, fill]) {
		if (value !== undefined && !colors.includes(value)) {
			throw new Error(t("Unknown colour {name}", { name: value }));
		}
	}
	const style = option("style");
	if (style !== undefined && !lineStyles.includes(style)) {
		throw new Error(t("Unknown line style {name}", { name: style }));
	}
	const add = (shape: ShapeData) => figure.shapes.push({ ...shape, line, color, style, solutionOnly });
	const entry = /^(?!\s*[xy]tick\s)\s*("[^"]*"|[^":=()]+?)\s*:(.*)$/.exec(text);
	if (entry) {
		const chart = figure.shapes.filter(shape => shape.kind === "chart").at(-1);
		if (chart?.kind !== "chart") {
			throw new Error(t("An entry needs a chart in a line above it"));
		}
		const label = entry[1].replace(/^"(.*)"$/, "$1");
		let value = entry[2].trim();
		while (/(?:^|\s)(?:(?:color|style)=\S+|solution)$/.test(value)) {
			value = value.replace(/\s*\S+$/, "");
		}
		add({ kind: "data", chart, label, value, ...readEntry(chart, label, value) });
		return;
	}
	switch (command) {
		case "segment": {
			const ends = option("ends");
			if (ends !== undefined && !segmentEnds.includes(ends as SegmentEnds)) {
				throw new Error(t("Unknown ends {name}", { name: ends }));
			}
			add({ kind: "segment", from: point(rest[0]), to: point(rest[1]), ends: ends as SegmentEnds | undefined, ...labelled() });
			return;
		}
		case "ray":
		case "line": {
			const ends = command === "ray" ? option("ends") : undefined;
			if (ends !== undefined && ends !== "none") {
				throw new Error(t("Unknown ends {name}", { name: ends }));
			}
			add({ kind: command, from: point(rest[0]), toward: direction(rest[1]), length: number(option("length"), defaultLength), ends, ...labelled() });
			return;
		}
		case "triangle":
		case "polygon": {
			const names = rest.filter(word => word !== "sides").map(point);
			if (names.length < 3 || (command === "triangle" && names.length !== 3)) {
				throw new Error(command === "triangle" ? t("A triangle needs three points") : t("A polygon needs at least three points"));
			}
			add({ kind: "polygon", points: names, sides: rest.includes("sides"), fill });
			return;
		}
		case "circle":
			add({ kind: "circle", center: point(rest[0]), radius: number(rest[1]), fill });
			return;
		case "arc":
			add({ kind: "arc", center: point(rest[0]), radius: number(rest[1]), from: direction(rest[2]), to: direction(rest[3]) });
			return;
		case "angle":
		case "right-angle": {
			const right = command === "right-angle";
			const label = right ? undefined : quoted;
			const solution = option("solution");
			if (rest.length === 1 && right) {
				const corner = cornerOf(figure, point(rest[0]));
				add({ kind: "angle", vertex: rest[0], from: { point: corner[0] }, to: { point: corner[1] }, reflex: false, right, corner: true, label, solution });
			} else if (/^-?\d/.test(rest[1] ?? "")) {
				add({ kind: "angle", vertex: point(rest[0]), from: direction(rest[1]), to: direction(rest[2]), reflex: true, right, corner: false, label, solution });
			} else {
				add({ kind: "angle", vertex: point(rest[1]), from: { point: point(rest[0]) }, to: { point: point(rest[2]) }, reflex: false, right, corner: false, label, solution });
			}
			return;
		}
		case "text": {
			const at = tokens[1]?.pair !== undefined ? inCentimetres(figure, coordinates(tokens[1].pair)) : point(rest[0]);
			add({ kind: "text", at, text: quoted ?? "" });
			return;
		}
		case "grid":
			if (rest.length > 1 || (rest[0] !== undefined && rest[0] !== "mm")) {
				throw new Error(t("Write grid or grid mm"));
			}
			figure.grid = rest[0] === "mm" ? "mm" : "squares";
			return;
		case "size": {
			const percent = Number(/^(\d+)%$/.exec(rest[0] ?? "")?.[1]);
			if (rest.length !== 1 || !(percent > 0)) {
				throw new Error(t("Write the size like size 75%"));
			}
			figure.size = percent / 100;
			return;
		}
		case "axes":
		case "numberline": {
			const numberLine = command === "numberline";
			const axis = (name: "x" | "y"): Axis => {
				const [, from, to] = /^(-?\d+(?:\.\d+)?|\d{1,2}:\d\d)\.\.(-?\d+(?:\.\d+)?|\d{1,2}:\d\d)$/.exec(option(name) ?? "") ?? [];
				if (from === undefined || !(valueOf(from) < valueOf(to))) {
					throw new Error(numberLine ? t("Write the number line like numberline x=0..10") : t("Write the axes like axes x=-4..4 y=-2..6"));
				}
				const time = from.includes(":") || to.includes(":");
				const unit = Number(option(`${name}unit`) ?? (time ? timeUnit : 1));
				if (!(unit > 0)) {
					throw new Error(t("Write the centimetres per unit like xunit=0.5"));
				}
				const [step, minor] = ["step", "minor"].map(kind => {
					const written = option(`${name}${kind}`);
					if (written !== undefined && !(valueOf(written) > 0)) {
						throw new Error(t("Write the steps like xstep=0.5 or xminor=0:15"));
					}
					return written === undefined ? undefined : valueOf(written);
				});
				return { range: [valueOf(from), valueOf(to)], unit, name: option(`${name}name`) ?? (numberLine ? "" : name), numbersOnlyInSolution: option(`${name}numbers`) === "solution", time, step, minor };
			};
			const x = axis("x");
			add({ kind: "axes", numberLine, x, y: numberLine ? { range: [0, 0], unit: 1, name: "", numbersOnlyInSolution: false, time: false } : axis("y") });
			return;
		}
		case "graph":
		case "xtick":
		case "ytick": {
			const axes = figure.shapes.filter(shape => shape.kind === "axes").at(-1);
			if (axes?.kind !== "axes") {
				throw new Error(command === "graph" ? t("A graph needs axes in a line above it") : t("A tick needs axes in a line above it"));
			}
			if (command !== "graph") {
				add({ kind: "tick", axis: command === "xtick" ? "x" : "y", value: number(rest[0]?.replace(",", ".")), label: quoted, axes });
				return;
			}
			let formula = text.trim().replace(/^graph\s+(?:y\s*=)?/, "");
			while (/\s(?:(?:color|style)=\S+|solution)$/.test(formula)) {
				formula = formula.replace(/\s+\S+$/, "");
			}
			formula = formula.trim();
			add({ kind: "graph", formula, term: parseFormula(formula), axes });
			return;
		}
		case "cube":
		case "cuboid":
		case "cylinder":
		case "prism":
		case "pyramid":
		case "cube-net":
		case "cuboid-net": {
			const solid = command.replace("-net", "") as Solid;
			const sizes = Array.from({ length: solidSizes[solid] }, (_, index) => number(rest[index + 1]));
			if (sizes.some(size => size <= 0)) {
				throw new Error(t("Sizes must be greater than 0"));
			}
			const labels = tokens.filter(token => token.quoted !== undefined).map(token => token.quoted!);
			add({ kind: command.endsWith("-net") ? "net" : "solid", solid, at: point(rest[0]), sizes, sides: rest.includes("sides"), labels });
			return;
		}
		case "vector": {
			const components = tokens[2]?.pair !== undefined ? inCentimetres(figure, coordinates(tokens[2].pair)) : undefined;
			add({ kind: "vector", from: point(rest[0]), to: components ?? point(rest[1]), label: quoted ?? "" });
			return;
		}
		case "reflect":
		case "rotate":
		case "translate": {
			const { keyword, usage } = transforms[command];
			const split = rest.indexOf(keyword);
			if (split < 0) {
				throw new Error(t(usage));
			}
			const of = rest.slice(0, split).map(point);
			if (of.length < 3) {
				throw new Error(t("A polygon needs at least three points"));
			}
			const after = rest.slice(split + 1);
			const by = command === "translate" ? [] : after.slice(0, command === "reflect" ? 2 : 1).map(point);
			const [p, q] = by.map(name => figure.points.get(name)!);
			let map: (corner: { x: number; y: number }) => { x: number; y: number };
			if (command === "reflect") {
				const length = q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
				if (length === 0) {
					throw new Error(t(usage));
				}
				const d = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
				map = c => {
					const along = (c.x - p.x) * d.x + (c.y - p.y) * d.y;
					return { x: 2 * (p.x + along * d.x) - c.x, y: 2 * (p.y + along * d.y) - c.y };
				};
			} else if (command === "rotate") {
				const degrees = degreesPattern.exec(after[1] ?? "");
				if (!p || !degrees) {
					throw new Error(t(usage));
				}
				const turn = unit(Number(degrees[1]));
				map = c => ({ x: p.x + (c.x - p.x) * turn.x - (c.y - p.y) * turn.y, y: p.y + (c.x - p.x) * turn.y + (c.y - p.y) * turn.x });
			} else {
				const pair = tokens.find(token => token.pair !== undefined)?.pair;
				if (pair === undefined) {
					throw new Error(t(usage));
				}
				const shift = inCentimetres(figure, coordinates(pair));
				map = c => ({ x: c.x + shift.x, y: c.y + shift.y });
			}
			add({ kind: "image", transform: command, of, by, corners: of.map(name => map(figure.points.get(name)!)), fill });
			return;
		}
	}
	if ((chartTypes as readonly string[]).includes(command)) {
		const classWidth = Number(option("width")?.replace(",", "."));
		if (command === "histogram" && !(classWidth > 0)) {
			throw new Error(t("Write the class width like histogram width=5"));
		}
		if (command === "venn" && (rest.length < 2 || rest.length > 3)) {
			throw new Error(t("A Venn diagram has two or three sets, like venn A B"));
		}
		add({ kind: "chart", type: command as ChartType, xname: option("xname") ?? "", yname: option("yname") ?? "", classWidth, angles: rest.includes("angles"), sets: command === "venn" ? rest : [] });
		return;
	}
	throw new Error(t("Not understood: {line}", { line: command ?? "" }));
}

/** Where coordinates in the units of the axes lie on paper, in cm. */
function inCentimetres(figure: Figure, p: { x: number; y: number }) {
	return { x: p.x * figure.scale.x, y: p.y * figure.scale.y };
}

/** The coordinates in the units of the axes of a place on paper, to 0.1 or to 5 minutes, as the teacher would write them. */
export function inUnits(figure: Figure, p: { x: number; y: number }) {
	const steps = figure.time ? 12 : 10;
	return { x: Math.round(p.x / figure.scale.x * steps) / steps, y: Math.round(p.y / figure.scale.y * 10) / 10 };
}

/** A number as written, or a clock time like 14:30 in hours. */
export function valueOf(text: string): number {
	const time = timePattern.exec(text.trim());
	return time ? Number(time[1]) + Number(time[2]) / 60 : Number(text);
}

/** A number on the axis as the teacher would write it, as a clock time on a time axis. */
export function axisNumber(axis: Axis, value: number): string {
	return axis.time ? clock(value) : number(value);
}

/** Hours as a clock time like 14:30. */
export function clock(hours: number) {
	const minutes = Math.round(hours * 60);
	return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function coordinates(pair: string): { x: number; y: number } {
	const [x, y, ...more] = pair.split(",").map(valueOf);
	if (more.length > 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
		throw new Error(t("Write coordinates like (2, 1.5)"));
	}
	return { x, y };
}

/** The neighbours of a corner in the polygon that has it, so `right-angle A` marks the corner of a triangle. */
function cornerOf(figure: Figure, vertex: string): [string, string] {
	for (const shape of figure.shapes) {
		const index = shape.kind === "polygon" ? shape.points.indexOf(vertex) : -1;
		if (shape.kind === "polygon" && index >= 0) {
			const count = shape.points.length;
			return [shape.points[(index + 1) % count], shape.points[(index + count - 1) % count]];
		}
	}
	throw new Error(t("{name} is no corner of a triangle or polygon", { name: vertex }));
}

/** Replaces the coordinates of a point in its line, keeping everything else the teacher wrote, with x as a clock time on a time axis. */
export function movePoint(source: string, name: string, x: number, y: number, time = false): string {
	const round = (value: number) => String(Math.round(value * 10) / 10);
	return source.split("\n").map(line => {
		const match = /^(\s*)(\S+)(\s*=\s*)\([^)]*\)/.exec(line);
		return match && match[2] === name ? `${match[1]}${name}${match[3]}(${time ? clock(x) : round(x)}, ${round(y)})${line.slice(match[0].length)}` : line;
	}).join("\n");
}

/** Rewrites one line of the source token by token, keeping the rest of what the teacher wrote in it. */
export function editLine(source: string, line: number, edit: (tokens: string[]) => string[]): string {
	const lines = source.split("\n");
	lines[line] = edit([...lines[line].matchAll(tokenPattern)].map(match => match[0])).join(" ");
	return lines.join("\n");
}

const quote = (text: string) => `"${text.replace(/"/g, "'")}"`;

/** Sets the text in quotes among a line's tokens, before its options, or removes it when undefined. */
export function withQuoted(tokens: string[], text: string | undefined): string[] {
	const rest = tokens.filter(token => !token.startsWith("\""));
	if (text === undefined) {
		return rest;
	}
	const options = rest.findIndex(token => /^[\w-]+=/.test(token));
	const at = options < 0 ? rest.length : options;
	return [...rest.slice(0, at), quote(text), ...rest.slice(at)];
}

/** Sets an option among a line's tokens, or removes it when undefined. */
export function withOption(tokens: string[], name: string, value: string | undefined): string[] {
	const rest = tokens.filter(token => !token.startsWith(`${name}=`));
	return value === undefined ? rest : [...rest, `${name}=${/^[^\s"]+$/.test(value) ? value : quote(value)}`];
}

export function addLines(source: string, ...lines: string[]): string {
	return [source.trimEnd(), ...lines].filter(line => line !== "").join("\n");
}

export function removeLines(source: string, lines: number[]): string {
	return source.split("\n").filter((_, index) => !lines.includes(index)).join("\n");
}

/** The first free name of A to Z, then P1, P2 and so on. */
export function nextPointName(figure: Figure): string {
	for (let index = 0; ; index++) {
		const name = index < 26 ? String.fromCharCode(65 + index) : `P${index - 25}`;
		if (!figure.points.has(name)) {
			return name;
		}
	}
}

function pointsOf(shape: Shape): string[] {
	const toward = (direction: Direction) => "point" in direction ? [direction.point] : [];
	switch (shape.kind) {
		case "segment": return [shape.from, shape.to];
		case "ray":
		case "line": return [shape.from, ...toward(shape.toward)];
		case "polygon": return shape.points;
		case "circle": return [shape.center];
		case "arc": return [shape.center, ...toward(shape.from), ...toward(shape.to)];
		case "angle": return [shape.vertex, ...toward(shape.from), ...toward(shape.to)];
		case "text": return typeof shape.at === "string" ? [shape.at] : [];
		case "axes":
		case "graph":
		case "tick":
		case "chart":
		case "data": return [];
		case "solid":
		case "net": return [shape.at];
		case "vector": return [shape.from, ...typeof shape.to === "string" ? [shape.to] : []];
		case "image": return [...shape.of, ...shape.by];
	}
}

/** The line and, when it names a point or draws axes or a chart, every line using that point, those axes or that chart, so removing them leaves no line broken. */
export function linesOf(figure: Figure, line: number): number[] {
	const point = [...figure.points].find(([, candidate]) => candidate.line === line)?.[0];
	const owner = figure.shapes.find(shape => shape.line === line);
	const axes = owner?.kind === "axes";
	const graphs = axes ? figure.shapes.filter(shape => (shape.kind === "graph" || shape.kind === "tick") && shape.line > line)
		: figure.shapes.filter(shape => shape.kind === "data" && shape.chart === owner);
	return [line, ...point === undefined ? [] : figure.shapes.filter(shape => pointsOf(shape).includes(point)).map(shape => shape.line), ...graphs.map(shape => shape.line)];
}

const sameDirection = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 1e-6;

/**
 * Turns a ray or line given by its direction and sets its length. Angles at its start that were written with
 * the old direction turn along, so an angle between two rays grows or shrinks as one of them is dragged.
 */
export function turnRay(source: string, figure: Figure, line: number, degrees: number, length: number): string {
	const ray = figure.shapes.find(shape => shape.line === line);
	if (!ray || (ray.kind !== "ray" && ray.kind !== "line") || !("degrees" in ray.toward)) {
		return source;
	}
	const old = ray.toward.degrees;
	const turns = ray.kind === "line" ? [[old, degrees], [old + 180, (degrees + 180) % 360]] : [[old, degrees]];
	let result = editLine(source, line, tokens => withOption(tokens.map((token, index) => index === 2 ? `${degrees}°` : token), "length", length === defaultLength ? undefined : String(length)));
	for (const shape of figure.shapes) {
		if (shape.kind === "angle" && shape.vertex === ray.from && !shape.corner) {
			result = editLine(result, shape.line, tokens => tokens.map((token, index) => {
				const value = index >= 2 ? degreesPattern.exec(token) : null;
				const turn = value && turns.find(([from]) => sameDirection(Number(value[1]), from));
				return turn ? `${turn[1]}°` : token;
			}));
		}
	}
	return result;
}

/** Sets the length of a segment by moving its end, so it keeps its start and direction. */
export function stretchSegment(source: string, figure: Figure, line: number, length: number): string {
	const segment = figure.shapes.find(shape => shape.line === line);
	if (segment?.kind !== "segment") {
		return source;
	}
	const from = figure.points.get(segment.from)!;
	const to = figure.points.get(segment.to)!;
	const current = Math.hypot(to.x - from.x, to.y - from.y);
	const [dx, dy] = current ? [(to.x - from.x) / current, (to.y - from.y) / current] : [1, 0];
	const end = inUnits(figure, { x: from.x + dx * length, y: from.y + dy * length });
	return movePoint(source, segment.to, end.x, end.y, figure.time);
}

/** The stretch a label stands beside: a whole segment or ray, or a straight line from its point onwards, so the label keeps clear of the name of that point. */
export function labelledStretch(figure: Figure, shape: Extract<Shape, { kind: "segment" | "ray" | "line" }>): [{ x: number; y: number }, { x: number; y: number }] {
	const from = figure.points.get(shape.from)!;
	if (shape.kind === "segment") {
		return [from, figure.points.get(shape.to)!];
	}
	const direction = unit(directionTo(figure, from, shape.toward));
	const through = "point" in shape.toward ? figure.points.get(shape.toward.point)! : undefined;
	const reach = through ? Math.hypot(through.x - from.x, through.y - from.y) + 1 : shape.length;
	return [from, { x: from.x + direction.x * reach, y: from.y + direction.y * reach }];
}

/** Where an angle starts and how wide it is, in degrees counterclockwise. */
export function angleSpan(figure: Figure, shape: Extract<Shape, { kind: "angle" }>): { from: number; span: number } {
	const vertex = figure.points.get(shape.vertex)!;
	let from = directionTo(figure, vertex, shape.from);
	let span = (directionTo(figure, vertex, shape.to) - from + 360) % 360;
	if (!shape.reflex && span > 180) {
		from = (from + span) % 360;
		span = 360 - span;
	}
	return { from, span };
}

/** The directions in which drawn lines leave a point, each with how it is written. */
function directionsAt(figure: Figure, name: string): { degrees: number; toward: Direction }[] {
	const from = figure.points.get(name)!;
	const result: { degrees: number; toward: Direction }[] = [];
	const add = (toward: Direction) => {
		const degrees = directionTo(figure, from, toward);
		if (!result.some(direction => sameDirection(direction.degrees, degrees))) {
			result.push({ degrees, toward });
		}
	};
	for (const shape of figure.shapes) {
		if (shape.kind === "segment" && (shape.from === name || shape.to === name)) {
			add({ point: shape.from === name ? shape.to : shape.from });
		} else if ((shape.kind === "ray" || shape.kind === "line") && shape.from === name) {
			add(shape.toward);
			if (shape.kind === "line") {
				add({ degrees: (directionTo(figure, from, shape.toward) + 180) % 360 });
			}
		} else if (shape.kind === "polygon" && shape.points.includes(name)) {
			const index = shape.points.indexOf(name);
			const count = shape.points.length;
			add({ point: shape.points[(index + 1) % count] });
			add({ point: shape.points[(index + count - 1) % count] });
		}
	}
	return result;
}

/**
 * The line that marks the angle a click lies in: between the two lines nearest to it on either side,
 * at the nearest point where two lines meet. Undefined when the click is in no angle.
 */
export function angleAt(figure: Figure, click: { x: number; y: number }): string | undefined {
	let best: { name: string; distance: number; directions: { degrees: number; toward: Direction }[] } | undefined;
	for (const [name, vertex] of figure.points) {
		const distance = Math.hypot(click.x - vertex.x, click.y - vertex.y);
		const directions = directionsAt(figure, name);
		if (distance > 0.05 && distance < (best?.distance ?? 2.5) && directions.length >= 2) {
			best = { name, distance, directions };
		}
	}
	if (!best) {
		return undefined;
	}
	const toClick = directionOf(figure.points.get(best.name)!, click);
	const nearest = (gap: (degrees: number) => number) => best.directions.reduce((a, b) => gap(a.degrees) <= gap(b.degrees) ? a : b);
	const from = nearest(degrees => (toClick - degrees + 360) % 360);
	const to = nearest(degrees => (degrees - toClick + 360) % 360);
	if ("point" in from.toward && "point" in to.toward && (to.degrees - from.degrees + 360) % 360 <= 180) {
		return `angle ${from.toward.point} ${best.name} ${to.toward.point}`;
	}
	const written = (direction: { degrees: number; toward: Direction }) => "degrees" in direction.toward ? direction.toward.degrees : Math.round(direction.degrees);
	return `angle ${best.name} ${written(from)}° ${written(to)}°`;
}

interface Options {
	/** Draws a handle on every point and on the end of every ray given by its direction, to drag them. */
	handles?: boolean;
	/** The line of the element drawn as selected. */
	selected?: number;
	/** Room around the figure in cm, and at least 5 by 3 cm in all, to draw into. */
	margin?: number;
}

const unit = (degrees: number) => ({ x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180) });
export const directionOf = (from: { x: number; y: number }, to: { x: number; y: number }) => (Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 360) % 360;
const directionTo = (figure: Figure, from: { x: number; y: number }, toward: Direction) => "degrees" in toward ? toward.degrees : directionOf(from, figure.points.get(toward.point)!);
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** Gaps, formulas and answer lines, written in labels as in the text of the sheet. */
const richPattern = /\[\[.*?\]\]|\$[^$]+\$|:line\[\]/;
const richParts = /\[\[(.*?)\]\]|\$([^$]+)\$|(:line\[\])/g;

/**
 * HTML is laid out this many times larger than the figure and scaled down, since browsers round thin borders,
 * like those of fractions, to whole pixels before they scale.
 */
const htmlScale = 100;

/** Text with formulas between `$` signs as HTML, as in the answers of gaps. */
function withFormulas(text: string) {
	return text.split(/\$([^$]+)\$/).map((part, index) => index % 2 ? katex.renderToString(part, katexOptions) : escape(part)).join("");
}

/** A label with gaps, formulas and answer lines as HTML in the classes of the sheet, so they show and print as there. */
function richHtml(content: string) {
	let html = "";
	let last = 0;
	for (const match of content.matchAll(richParts)) {
		const [whole, answer, formula] = match;
		html += escape(content.slice(last, match.index));
		html += answer !== undefined
			? `<span class="gap" style="--gap-length: ${Math.max(3, visibleLength(answer) + 1)}">${withFormulas(answer)}</span>`
			: formula !== undefined ? katex.renderToString(formula, katexOptions) : `<span class="gap blank"></span>`;
		last = match.index + whole.length;
	}
	return html + escape(content.slice(last));
}

/** About how many characters wide a text with formulas looks, counting a LaTeX command as one. */
function visibleLength(text: string) {
	return text.replace(/\\[a-zA-Z]+/g, "x").replace(/[{}^_$\\]/g, "").length;
}

/** Half the width and height of a label with gaps, formulas and answer lines, estimated as jsdom measures nothing. */
function richSize(content: string, font: number) {
	let width = 0;
	let last = 0;
	for (const match of content.matchAll(richParts)) {
		const [whole, answer, formula] = match;
		width += content.slice(last, match.index).length * 0.5;
		width += answer !== undefined ? Math.max(3, visibleLength(answer) + 1) * 0.6 + 0.4 : formula !== undefined ? visibleLength(formula) * 0.6 : 2.5;
		last = match.index + whole.length;
	}
	width += content.slice(last).length * 0.5;
	const tall = /\\frac|\\dfrac/.test(content);
	return { w: width * font / 2, h: (tall ? 1.3 : 0.7) * font };
}
const n = (value: number) => String(Math.round(value * 1000) / 1000);
const number = (value: number) => value.toLocaleString(language);

/**
 * Draws the figure as SVG in centimetres. Labels with an answer are drawn twice, as asked on the worksheet
 * and as answered in the solution, and the style sheet shows the one of the current mode.
 */
export function renderFigure(figure: Figure, options: Options = {}): string {
	const parts: string[] = [];
	const labels: string[] = [];
	const xs: number[] = [];
	const ys: number[] = [];
	const extend = (p: { x: number; y: number }, margin = 0) => {
		xs.push(p.x - margin, p.x + margin);
		ys.push(p.y - margin, p.y + margin);
	};
	const at = (name: string) => figure.points.get(name)!;
	const along = (from: Point, toward: Direction) => directionTo(figure, from, toward);
	const strokes: [{ x: number; y: number }, { x: number; y: number }][] = [];
	const line = (a: { x: number; y: number }, b: { x: number; y: number }, dashed = false) => {
		extend(a);
		extend(b);
		strokes.push([a, b]);
		parts.push(`<line${dashed ? ` class="figure-dashed"` : ""} x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}"/>`);
	};
	const arrowhead = (tip: { x: number; y: number }, direction: { x: number; y: number }, length: number) => {
		const [left, right] = wings(tip, direction, length);
		parts.push(`<path d="M${n(left.x)} ${n(-left.y)} L${n(tip.x)} ${n(-tip.y)} L${n(right.x)} ${n(-right.y)}"/>`);
		return [left, right];
	};
	const curve = (centre: { x: number; y: number }, radius: number, from: number, span: number, height = radius) => {
		const around = (step: number) => ({ x: centre.x + unit(from + span * step / 12).x * radius, y: centre.y + unit(from + span * step / 12).y * height });
		for (let step = 0; step < 12; step++) {
			strokes.push([around(step), around(step + 1)]);
		}
	};
	let current: number | undefined;
	let color: string | undefined;
	let solutionOnly = false;
	const pending: { candidates: Box[]; content: string; className: string; attributes: string; last: boolean }[] = [];
	/**
	 * Queues a label with the places it may go, best first, given half the width and height of its text. jsdom
	 * measures no text, so the size is estimated from the font sizes of the style sheet and an average glyph width.
	 */
	const text = (content: string, className: string, places: (w: number, h: number) => { x: number; y: number }[], last = false, movable = false) => {
		const font = (className === "figure-point" ? 0.36 : className === "figure-number" ? 0.3 : 0.42) / figure.size;
		const rich = className !== "figure-point" && richPattern.test(content);
		const { w, h } = rich ? richSize(content, font) : { w: content.length * font * 0.3, h: font / 2 };
		const selected = (current !== undefined && current === options.selected ? " figure-selected" : "") + (solutionOnly ? " figure-solution" : "");
		const data = current !== undefined ? ` data-line="${current}"` : "";
		const tint = color && className !== "figure-answer" ? ` data-color="${color}"` : "";
		const grip = movable && options.handles ? " data-movable" : "";
		pending.push({ candidates: places(w, h).map(p => ({ ...p, w, h })), content, className, attributes: `class="${className}${selected}"${data}${tint}${grip}`, last });
	};
	/** A tick on an axis with its number or label, or a short one without when it has none, below the x axis and left of the y axis, or both at the corner where they cross. */
	const tick = (axes: Axes, axis: "x" | "y", value: number, label: string | undefined, onlyInSolution: boolean, corner = false) => {
		const crossing = crossingOf(axes);
		const p = axis === "x" ? { x: value * axes.x.unit, y: crossing.y * axes.y.unit } : { x: crossing.x * axes.x.unit, y: value * axes.y.unit };
		const size = label === undefined ? 0.05 : 0.08;
		if (!corner) {
			parts.push(axis === "x"
				? `<line x1="${n(p.x)}" y1="${n(-p.y + size)}" x2="${n(p.x)}" y2="${n(-p.y - size)}"/>`
				: `<line x1="${n(p.x - size)}" y1="${n(-p.y)}" x2="${n(p.x + size)}" y2="${n(-p.y)}"/>`);
		}
		if (label === undefined) {
			return;
		}
		const shown = solutionOnly;
		solutionOnly ||= onlyInSolution;
		text(label, "figure-number", (w, h) => [corner ? { x: p.x - labelGap - w, y: p.y - labelGap - h } : axis === "x" ? { x: p.x, y: p.y - size - labelGap - h } : { x: p.x - size - labelGap - w, y: p.y }]);
		solutionOnly = shown;
	};
	const ends: string[] = [];
	/** Points an arrow points at, whose visible handle would cover the arrow tip. */
	const tipped = new Set<string>();
	const away = new Map<string, { x: number; y: number }>([...figure.points.keys()].map(name => [name, { x: 0, y: 0 }]));
	const push = (name: string, degrees: number) => {
		const direction = unit(degrees);
		const sum = away.get(name)!;
		away.set(name, { x: sum.x + direction.x, y: sum.y + direction.y });
	};
	const pointNames = [...figure.points.keys()];
	const centre = pointNames.length > 0 ? mean(pointNames.map(at)) : { x: 0, y: 0 };
	const used = new Set<string>();
	const arcsAt = new Map<string, number>();
	const charts = new Map<Chart, ReturnType<typeof chartMarks>>();
	const movableLabel = ({ label, labelOffset: offset }: Labelled, a: { x: number; y: number }, b: { x: number; y: number }) => {
		if (label && offset) {
			text(label, "figure-label", () => [{ x: (a.x + b.x) / 2 + offset.x, y: (a.y + b.y) / 2 + offset.y }], false, true);
		} else if (label) {
			const normal = across(a, b);
			/** The tolerance keeps the label of a ray from the only point on one side while the ray turns. */
			const side = normal.x * ((a.x + b.x) / 2 - centre.x) + normal.y * ((a.y + b.y) / 2 - centre.y) < -1e-9 ? -1 : 1;
			text(label, "figure-label", (w, h) => besideOffMiddle(a, b, side, w, h), false, true);
		}
	};
	/** Draws a part of a chart; a part only in the solution of an entry that is not is wrapped in a group of its own. */
	const mark = (drawn: Mark) => {
		const apart = "solution" in drawn && drawn.solution && !solutionOnly;
		parts.push(apart ? `<g class="figure-solution">` : "");
		switch (drawn.kind) {
			case "line":
				line(drawn.from, drawn.to);
				break;
			case "area": {
				drawn.points.forEach(p => extend(p));
				drawn.points.forEach((p, index) => strokes.push([p, drawn.points[(index + 1) % drawn.points.length]]));
				parts.push(polygonSvg(drawn.points, color, drawn.shade));
				break;
			}
			case "circle":
				extend(drawn.centre, drawn.radius);
				curve(drawn.centre, drawn.radius, 0, 360);
				parts.push(`<circle cx="${n(drawn.centre.x)}" cy="${n(-drawn.centre.y)}" r="${n(drawn.radius)}"/>`);
				break;
			case "dot":
				extend(drawn.at);
				parts.push(`<circle class="figure-dot" cx="${n(drawn.at.x)}" cy="${n(-drawn.at.y)}" r="0.07"/>`);
				break;
			case "text": {
				const { at: place, toward } = drawn;
				text(drawn.text, drawn.small ? "figure-number" : "figure-label", (w, h) => {
					if (toward === undefined) {
						return [place];
					}
					return [clearOf(place, toward, w + labelGap, h + labelGap)];
				});
				break;
			}
		}
		parts.push(apart ? "</g>" : "");
	};

	for (const shape of figure.shapes) {
		current = shape.line;
		color = shape.color;
		solutionOnly = shape.solutionOnly;
		const classes = [shape.line === options.selected && "figure-selected", solutionOnly && "figure-solution"].filter(Boolean).join(" ");
		parts.push(`<g data-line="${shape.line}"${classes ? ` class="${classes}"` : ""}${color ? ` data-color="${color}"` : ""}${shape.style ? ` data-style="${shape.style}"` : ""}>`);
		switch (shape.kind) {
			case "segment": {
				const a = at(shape.from);
				const b = at(shape.to);
				line(a, b);
				if (shape.ends === "marks") {
					const normal = across(a, b);
					for (const end of [a, b]) {
						line({ x: end.x - normal.x * 0.15, y: end.y - normal.y * 0.15 }, { x: end.x + normal.x * 0.15, y: end.y + normal.y * 0.15 });
					}
				} else if (shape.ends && shape.ends !== "none") {
					const outward = directionOf(a, b);
					const tips = ({ arrow: [[b, outward]], arrows: [[b, outward], [a, outward + 180]], inward: [[a, outward], [b, outward + 180]] } satisfies Record<string, [Point, number][]>)[shape.ends];
					for (const [tip, degrees] of tips) {
						arrowhead(tip, unit(degrees), 0.25).forEach(wing => extend(wing));
					}
					for (const name of shape.ends === "arrow" ? [shape.to] : [shape.from, shape.to]) {
						tipped.add(name);
					}
				}
				push(shape.from, directionOf(a, b));
				push(shape.to, directionOf(b, a));
				if (shape.ends) {
					used.add(shape.from).add(shape.to);
				}
				movableLabel(shape, a, b);
				break;
			}
			case "ray":
			case "line": {
				const [from, end] = labelledStretch(figure, shape);
				const degrees = along(at(shape.from), shape.toward);
				const start = shape.kind === "line" ? { x: 2 * from.x - end.x, y: 2 * from.y - end.y } : from;
				line(start, end);
				movableLabel(shape, from, end);
				if (options.handles && "degrees" in shape.toward) {
					ends.push(...handle(" figure-end", `data-line="${shape.line}"`, end, figure.size));
				}
				push(shape.from, degrees);
				if (shape.kind === "line") {
					push(shape.from, degrees + 180);
				} else if (shape.ends || figure.shapes.some(other => (other.kind === "ray" || other.kind === "line") && other.from === shape.from && Math.abs(unit(along(at(shape.from), other.toward) - degrees).y) > 1e-6)) {
					used.add(shape.from);
				}
				break;
			}
			case "polygon": {
				const corners = shape.points.map(at);
				corners.forEach(corner => extend(corner));
				parts.push(polygonSvg(corners, shape.fill));
				const middle = mean(corners);
				const area = corners.reduce((sum, c, index) => sum + c.x * corners[(index + 1) % corners.length].y - corners[(index + 1) % corners.length].x * c.y, 0);
				shape.points.forEach((name, index) => {
					push(name, directionOf(middle, at(name)) + 180);
					used.add(name);
					const a = corners[index];
					const b = corners[(index + 1) % corners.length];
					strokes.push([a, b]);
					if (shape.sides) {
						const side = shape.points.length === 3 ? shape.points[(index + 2) % 3] : name;
						text(side.toLowerCase(), "figure-label", (w, h) => beside(a, b, area > 0 ? -1 : 1, w, h));
					}
				});
				break;
			}
			case "circle": {
				const centreOf = at(shape.center);
				extend(centreOf, shape.radius);
				curve(centreOf, shape.radius, 0, 360);
				const disc = `cx="${n(centreOf.x)}" cy="${n(-centreOf.y)}" r="${n(shape.radius)}"`;
				if (shape.fill) {
					parts.push(`<circle class="figure-fill" data-color="${shape.fill}" ${disc}/>`);
				}
				parts.push(`<circle ${disc}/>`);
				break;
			}
			case "arc": {
				const centreOf = at(shape.center);
				const from = along(centreOf, shape.from);
				const span = (along(centreOf, shape.to) - from + 360) % 360;
				const on = (degrees: number) => ({ x: centreOf.x + unit(degrees).x * shape.radius, y: centreOf.y + unit(degrees).y * shape.radius });
				const start = on(from);
				const end = on(from + span);
				[start, end, ...[0, 90, 180, 270].filter(degrees => (degrees - from + 360) % 360 <= span).map(on)].forEach(p => extend(p));
				curve(centreOf, shape.radius, from, span);
				parts.push(`<path d="M${n(start.x)} ${n(-start.y)} A${n(shape.radius)} ${n(shape.radius)} 0 ${span > 180 ? 1 : 0} 0 ${n(end.x)} ${n(-end.y)}"/>`);
				break;
			}
			case "angle": {
				const vertex = at(shape.vertex);
				const { from, span } = angleSpan(figure, shape);
				const count = arcsAt.get(shape.vertex) ?? 0;
				arcsAt.set(shape.vertex, count + 1);
				const radius = shape.right ? 0.4 : 0.55 + count * 0.18;
				const start = unit(from);
				const end = unit(from + span);
				extend(vertex, radius);
				curve(vertex, radius, from, span);
				parts.push(`<path class="figure-arc" d="M${n(vertex.x + start.x * radius)} ${n(-(vertex.y + start.y * radius))} A${n(radius)} ${n(radius)} 0 ${span > 180 ? 1 : 0} 0 ${n(vertex.x + end.x * radius)} ${n(-(vertex.y + end.y * radius))}"/>`);
				const middle = unit(from + span / 2);
				if (shape.right) {
					parts.push(`<circle class="figure-dot" cx="${n(vertex.x + middle.x * radius * 0.45)}" cy="${n(-(vertex.y + middle.y * radius * 0.45))}" r="0.04"/>`);
					break;
				}
				const place = (w: number, h: number) => {
					const clear = Math.max(...[from, from + span].map(side => {
						const normal = unit(side + 90);
						return labelGap + Math.abs(normal.x) * w + Math.abs(normal.y) * h;
					})) / Math.sin(Math.min(span, 180) / 360 * Math.PI);
					const distance = Math.max(radius + (span < 35 ? 0.5 : 0.32), Math.min(clear, radius + 1.2));
					return [{ x: vertex.x + middle.x * distance, y: vertex.y + middle.y * distance }];
				};
				const measured = `${(Math.round(span * 10) / 10).toLocaleString(language)}°`;
				if (shape.label === "?" || shape.solution !== undefined) {
					text(shape.label ?? "?", "figure-ask", place);
					text(shape.solution ?? measured, "figure-answer", place);
				} else if (shape.label !== "") {
					text(shape.label ?? measured, "figure-label", place);
				}
				break;
			}
			case "text": {
				const place = typeof shape.at === "string" ? at(shape.at) : shape.at;
				text(shape.text, "figure-label", () => [place]);
				break;
			}
			case "axes": {
				const { x: across, y: up } = shape;
				const crossing = crossingOf(shape);
				const origin = { x: crossing.x * across.unit, y: crossing.y * up.unit };
				const xEnd = { x: across.range[1] * across.unit + 0.5, y: origin.y };
				const yEnd = { x: origin.x, y: up.range[1] * up.unit + 0.5 };
				const axes = shape.numberLine ? ["x" as const] : ["x" as const, "y" as const];
				line({ x: across.range[0] * across.unit, y: origin.y }, xEnd);
				arrowhead(xEnd, { x: 1, y: 0 }, 0.2);
				if (!shape.numberLine) {
					line({ x: origin.x, y: up.range[0] * up.unit }, yEnd);
					arrowhead(yEnd, { x: 0, y: 1 }, 0.2);
				}
				const automatic = axes.filter(axis => !figure.shapes.some(other => other.kind === "tick" && other.axes === shape && other.axis === axis));
				const steps = (from: number, to: number, step: number) => Array.from({ length: Math.floor(to / step + 1e-9) - Math.ceil(from / step - 1e-9) + 1 },
					(_, index) => Number(((Math.ceil(from / step - 1e-9) + index) * step).toPrecision(12)));
				for (const axis of axes) {
					const { range: [from, to], unit: size, numbersOnlyInSolution, step = stepFor(size), minor } = shape[axis];
					const numbered = automatic.includes(axis) ? steps(from, to, step) : [];
					for (const value of numbered) {
						if (value !== crossing[axis] || shape.numberLine) {
							tick(shape, axis, value, axisNumber(shape[axis], value), numbersOnlyInSolution);
						}
					}
					for (const value of minor ? steps(from, to, minor) : []) {
						if (!numbered.some(other => Math.abs(other - value) < 1e-9)) {
							tick(shape, axis, value, undefined, false);
						}
					}
				}
				if (automatic.length === 2 && crossing.x === 0 && crossing.y === 0) {
					tick(shape, "x", 0, "0", across.numbersOnlyInSolution || up.numbersOnlyInSolution, true);
				}
				if (across.name) {
					text(across.name, "figure-label", (w, h) => [-1, 1].map(side => ({ x: xEnd.x - Math.max(0, w - 0.15), y: origin.y + side * (0.15 + labelGap + h) })), true);
				}
				if (!shape.numberLine) {
					text(up.name, "figure-label", w => [-1, 1].map(side => ({ x: origin.x + side * (0.15 + labelGap + w), y: yEnd.y })), true);
				}
				break;
			}
			case "tick":
				tick(shape.axes, shape.axis, shape.value, shape.label ?? axisNumber(shape.axes[shape.axis], shape.value), false);
				break;
			case "graph": {
				const { x: across, y: up } = shape.axes;
				const [left, right] = across.range;
				const [bottom, top] = [up.range[0] * up.unit, up.range[1] * up.unit];
				const steps = Math.ceil((right - left) * across.unit * 20);
				const at = (step: number) => {
					const x = left + (right - left) * step / steps;
					const y = shape.term(x) * up.unit;
					return Number.isFinite(y) ? { x: x * across.unit, y } : undefined;
				};
				let path = "";
				let open = false;
				let previous = at(0);
				for (let step = 1; step <= steps; step++) {
					const next = at(step);
					const piece = previous && next && clip(previous, next, bottom, top);
					if (piece) {
						path += `${open && piece[0] === previous ? "" : `M${n(piece[0].x)} ${n(-piece[0].y)}`}L${n(piece[1].x)} ${n(-piece[1].y)}`;
						strokes.push(piece);
						extend(piece[0]);
						extend(piece[1]);
					}
					open = !!piece && piece[1] === next;
					previous = next;
				}
				if (path) {
					parts.push(`<path d="${path}"/>`);
				}
				break;
			}
			case "chart": {
				const chart = shape;
				const layout = chartMarks(chart, figure.shapes.flatMap(other => other.kind === "data" && other.chart === chart ? [other] : []));
				charts.set(chart, layout);
				layout.frame.forEach(mark);
				break;
			}
			case "data": {
				const entries = figure.shapes.filter(other => other.kind === "data" && other.chart === shape.chart);
				charts.get(shape.chart)!.entries[entries.indexOf(shape)].forEach(mark);
				break;
			}
			case "solid":
			case "net": {
				const origin = at(shape.at);
				used.add(shape.at);
				const measures = shape.labels.length > 0 ? shape.labels : shape.sides ? shape.sizes.map(size => `${number(size)} cm`) : [];
				const label = (index: number, a: { x: number; y: number }, b: { x: number; y: number }, side: number) => {
					if (measures[index]) {
						text(measures[index], "figure-label", (w, h) => besideOffMiddle(a, b, side, w, h));
					}
				};
				if (shape.kind === "net") {
					const [l, d, h] = shape.solid === "cube" ? [shape.sizes[0], shape.sizes[0], shape.sizes[0]] : shape.sizes;
					const p = (x: number, y: number) => ({ x: origin.x + x, y: origin.y + y });
					for (const [x, y, w, height] of [[0, 0, l, h], [-d, 0, d, h], [l, 0, d, h], [l + d, 0, l, h], [0, h, l, d], [0, -d, l, d]]) {
						const corners = [p(x, y), p(x + w, y), p(x + w, y + height), p(x, y + height)];
						corners.forEach((corner, index) => {
							extend(corner);
							strokes.push([corner, corners[(index + 1) % 4]]);
						});
						parts.push(polygonSvg(corners));
					}
					label(0, p(0, h + d), p(l, h + d), 1);
					label(1, p(l, h), p(l, h + d), -1);
					label(2, p(-d, 0), p(-d, h), 1);
					break;
				}
				const project = ([x, y, z]: number[]) => ({ x: origin.x + x + receding * z, y: origin.y + y + receding * z });
				if (shape.solid === "cylinder") {
					const [r, h] = shape.sizes;
					const flat = r * receding;
					const top = { x: origin.x, y: origin.y + h };
					const half = (centre: { x: number; y: number }, front: boolean, dashed = false) => {
						curve(centre, r, front ? 180 : 0, 180, flat);
						parts.push(`<path${dashed ? ` class="figure-dashed"` : ""} d="M${n(centre.x - r)} ${n(-centre.y)} A${n(r)} ${n(flat)} 0 0 ${front ? 0 : 1} ${n(centre.x + r)} ${n(-centre.y)}"/>`);
					};
					[origin, top].forEach(centre => [-1, 1].forEach(side => extend({ x: centre.x + side * r, y: centre.y + side * flat })));
					half(origin, true);
					half(origin, false, true);
					half(top, true);
					half(top, false);
					line({ x: origin.x - r, y: origin.y }, { x: origin.x - r, y: top.y });
					line({ x: origin.x + r, y: origin.y }, { x: origin.x + r, y: top.y });
					if (measures[0]) {
						line(top, { x: top.x + r, y: top.y });
					}
					label(0, top, { x: top.x + r, y: top.y }, 1);
					label(1, { x: origin.x + r, y: origin.y }, { x: origin.x + r, y: top.y }, -1);
					break;
				}
				const { corners, faces, labelled, height } = polyhedron(shape.solid, shape.sizes);
				const middle = project(centreOf(corners));
				for (const [a, b, shown] of edgesOf(corners, faces)) {
					line(project(a), project(b), !shown);
				}
				if (height && measures[labelled.length]) {
					line(project(height[0]), project(height[1]), true);
				}
				[...labelled, ...height ? [height] : []].forEach(([from, to], index) => {
					const [a, b] = [project(from), project(to)];
					const normal = across(a, b);
					label(index, a, b, normal.x * ((a.x + b.x) / 2 - middle.x) + normal.y * ((a.y + b.y) / 2 - middle.y) < 0 ? -1 : 1);
				});
				break;
			}
			case "vector": {
				const from = at(shape.from);
				const to = typeof shape.to === "string" ? at(shape.to) : { x: from.x + shape.to.x, y: from.y + shape.to.y };
				line(from, to);
				arrowhead(to, unit(directionOf(from, to)), 0.25);
				push(shape.from, directionOf(from, to));
				used.add(shape.from);
				if (typeof shape.to === "string") {
					push(shape.to, directionOf(to, from));
					used.add(shape.to);
				}
				if (shape.label) {
					text(shape.label, "figure-label", (w, h) => beside(from, to, 1, w, h));
				}
				break;
			}
			case "image": {
				const corners = shape.corners;
				parts.push(polygonSvg(corners, shape.fill));
				const middle = mean(corners);
				corners.forEach((corner, index) => {
					extend(corner);
					strokes.push([corner, corners[(index + 1) % corners.length]]);
				});
				corners.forEach((corner, index) => {
					const inward = unit(directionOf(corner, middle));
					const directions = [directionOf(middle, corner), ...[0, 45, 90, 135, 180, 225, 270, 315].sort((a, b) => preference(a, inward) - preference(b, inward))];
					text(`${shape.of[index]}'`, "figure-point", (w, h) => directions.map(degrees => clearOf(corner, degrees, w + labelGap, h + labelGap)));
				});
				break;
			}
		}
		parts.push("</g>");
	}
	current = undefined;
	color = undefined;

	const numberLine = figure.shapes.some(shape => shape.kind === "axes" && shape.numberLine);
	for (const [name, point] of figure.points) {
		extend(point);
		solutionOnly = point.solutionOnly;
		const solution = solutionOnly ? " figure-solution" : "";
		const marked = numberLine && point.y === 0;
		if (marked && !point.hidden) {
			parts.push(`<line class="figure-mark${solution}" x1="${n(point.x)}" y1="-0.2" x2="${n(point.x)}" y2="0.2"/>`);
		} else if (!used.has(name) && !point.hidden) {
			parts.push(`<circle class="figure-dot${solution}" cx="${n(point.x)}" cy="${n(-point.y)}" r="0.05"/>`);
		}
		if (point.hidden) {
			continue;
		}
		const nameBelow = point.label?.startsWith("below") ?? false;
		if (point.value !== undefined) {
			text(point.value, "figure-label", (_, h) => [{ x: point.x, y: point.y - (marked ? 0.55 : 0.15) - labelGap - h - (nameBelow ? h + labelGap : 0) }]);
		}
		const sum = away.get(name)!;
		const directions = point.label !== undefined
			? [labelPositions.indexOf(point.label) * 45]
			: marked ? [90] : [...Math.hypot(sum.x, sum.y) < 0.01 ? [] : [directionOf(sum, { x: 0, y: 0 })], ...[0, 45, 90, 135, 180, 225, 270, 315]
				.sort((a, b) => preference(a, sum) - preference(b, sum))];
		/** Above a number line the name clears the mark, below it also the numbers. */
		const reach = !marked ? 0 : nameBelow ? 0.55 : 0.2;
		const gap = options.handles ? handleRadius / figure.size + labelGap : labelGap;
		text(name, "figure-point", (w, h) => directions.map(degrees => clearOf(point, degrees, w + gap, h + gap + reach)));
	}

	const placed: Box[] = [];
	/** The names of axes go last, so they make way for the numbers of ticks listed after the axes. */
	for (const label of [...pending.filter(candidate => !candidate.last), ...pending.filter(candidate => candidate.last)]) {
		const overlap = (box: Box) => strokes.reduce((sum, [a, b]) => sum + crossing(a, b, box), 0) + placed.reduce((sum, other) => sum + 20 * shared(box, other), 0);
		const box = label.candidates.reduce((best, candidate) => overlap(candidate) < overlap(best) - 1e-6 ? candidate : best);
		placed.push(box);
		extend({ x: box.x - box.w, y: box.y - box.h });
		extend({ x: box.x + box.w, y: box.y + box.h });
		labels.push(label.className !== "figure-point" && richPattern.test(label.content)
			? `<g transform="translate(${n(box.x)} ${n(-box.y)}) scale(${n(1 / (htmlScale * figure.size))})" ${label.attributes}><foreignObject x="${n(-box.w * htmlScale * figure.size)}" y="${n(-box.h * htmlScale * figure.size)}" width="${n(2 * box.w * htmlScale * figure.size)}" height="${n(2 * box.h * htmlScale * figure.size)}"><div class="figure-rich"><span>${richHtml(label.content)}</span></div></foreignObject></g>`
			: `<text x="${n(box.x)}" y="${n(-box.y)}" ${label.attributes}>${escape(label.content)}</text>`);
	}

	if (xs.length === 0 && !options.handles) {
		return "";
	}
	if (xs.length === 0 || options.margin) {
		extend({ x: 0, y: 0 });
		extend({ x: 5, y: 3 });
	}
	const margin = 0.15 + (options.margin ?? 0);
	let left = Math.min(...xs) - margin;
	let right = Math.max(...xs) + margin;
	let bottom = Math.min(...ys) - margin;
	let top = Math.max(...ys) + margin;
	const grid: string[] = [];
	if (figure.grid) {
		[left, right, bottom, top] = [Math.floor(left), Math.ceil(right), Math.floor(bottom), Math.ceil(top)];
		const per = figure.grid === "mm" ? 10 : 2;
		/** Fine lines first, so the stronger 5 mm and 1 cm lines of millimetre paper are drawn over them. */
		const layers: string[][] = [[], [], []];
		const weight = (step: number) => figure.grid !== "mm" ? 0 : step % 10 === 0 ? 2 : step % 5 === 0 ? 1 : 0;
		const classes = ["", ` class="figure-half"`, ` class="figure-cm"`];
		for (let step = left * per; step <= right * per; step++) {
			layers[weight(step)].push(`<line${classes[weight(step)]} x1="${n(step / per)}" y1="${n(-top)}" x2="${n(step / per)}" y2="${n(-bottom)}"/>`);
		}
		for (let step = bottom * per; step <= top * per; step++) {
			layers[weight(step)].push(`<line${classes[weight(step)]} x1="${n(left)}" y1="${n(-step / per)}" x2="${n(right)}" y2="${n(-step / per)}"/>`);
		}
		grid.push(...layers.flat());
	}
	const handles = options.handles
		? [...ends, ...[...figure.points].flatMap(([name, point]) => handle("", `data-point="${escape(name)}"`, point, figure.size).slice(0, tipped.has(name) ? 1 : 2))]
		: [];
	/** In the editor every part is also drawn as a wide invisible stroke, so it can be clicked without hitting its thin line exactly. */
	const hits = options.handles ? `<g class="figure-hits" aria-hidden="true">${parts.join("")}</g>` : "";
	const width = right - left;
	const height = top - bottom;
	return `<svg xmlns="http://www.w3.org/2000/svg" class="figure-drawing" viewBox="${n(left)} ${n(-top)} ${n(width)} ${n(height)}" width="${n(width * figure.size)}cm" height="${n(height * figure.size)}cm"${figure.size === 1 ? "" : ` style="--figure-size: ${n(figure.size)}"`} role="img">`
		+ (grid.length ? `<g class="figure-grid" data-kind="${figure.grid}">${grid.join("")}</g>` : "")
		+ `<g class="figure-shapes">${parts.join("")}</g>${hits}${labels.join("")}${handles.join("")}</svg>`;
}

/** A handle to drag, with an invisible larger grip around it that is easier to hit. */
function handle(classes: string, data: string, at: { x: number; y: number }, size: number) {
	const circle = (more: string, r: string) => `<circle class="figure-handle${more}${classes}" ${data} cx="${n(at.x)}" cy="${n(-at.y)}" r="${r}"/>`;
	return [circle(" figure-grip", n(0.3 / size)), circle("", n(handleRadius / size))];
}

const handleRadius = 0.14;

/** A label's centre and half its width and height. */
type Box = { x: number; y: number; w: number; h: number };

const labelGap = 0.08;

/** How far a centimetre of depth goes right and up: at 45° and half as long, as solids are drawn in school. */
const receding = Math.SQRT1_2 / 2;

type Vector = number[];
const dot = (a: Vector, b: Vector) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const centreOf = (corners: Vector[]) => [0, 1, 2].map(axis => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length);

/**
 * The corners and faces of a solid with its front bottom left corner at 0, x to the right, y up and z to the back,
 * the edges its sizes label, in their order, and the height drawn inside it to label the last.
 */
function polyhedron(solid: Solid, sizes: number[]): { corners: Vector[]; faces: number[][]; labelled: [Vector, Vector][]; height?: [Vector, Vector] } {
	if (solid === "prism") {
		const [w, d, h] = sizes;
		return {
			corners: [[0, 0, 0], [w, 0, 0], [w / 2, h, 0], [0, 0, d], [w, 0, d], [w / 2, h, d]],
			faces: [[0, 1, 2], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]],
			labelled: [[[0, 0, 0], [w, 0, 0]], [[w, 0, 0], [w, 0, d]]],
			height: [[w / 2, 0, 0], [w / 2, h, 0]],
		};
	}
	if (solid === "pyramid") {
		const [a, h] = sizes;
		return {
			corners: [[0, 0, 0], [a, 0, 0], [a, 0, a], [0, 0, a], [a / 2, h, a / 2]],
			faces: [[0, 1, 2, 3], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]],
			labelled: [[[0, 0, 0], [a, 0, 0]]],
			height: [[a / 2, 0, a / 2], [a / 2, h, a / 2]],
		};
	}
	const [w, d, h] = solid === "cube" ? [sizes[0], sizes[0], sizes[0]] : sizes;
	return {
		corners: [0, 1, 2, 3, 4, 5, 6, 7].map(index => [index & 1 ? w : 0, index & 2 ? h : 0, index & 4 ? d : 0]),
		faces: [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]],
		labelled: [[[0, 0, 0], [w, 0, 0]], [[w, 0, 0], [w, 0, d]], [[0, 0, 0], [0, h, 0]]].slice(0, sizes.length) as [Vector, Vector][],
	};
}

/** Every edge of a solid once, and whether it shows: when a face at it faces the viewer, who looks from the front, above right. */
function edgesOf(corners: Vector[], faces: number[][]): [Vector, Vector, boolean][] {
	const centre = centreOf(corners);
	const shown = new Map<string, boolean>();
	for (const face of faces) {
		const [a, b, c] = face.map(index => corners[index]);
		const [u, v] = [b, c].map(p => p.map((value, axis) => value - a[axis]));
		const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const outward = Math.sign(dot(normal, centreOf(face.map(index => corners[index]))) - dot(normal, centre));
		const facing = outward * dot(normal, [receding, receding, -1]) > 1e-9;
		face.forEach((corner, index) => {
			const key = [corner, face[(index + 1) % face.length]].sort().join(" ");
			shown.set(key, (shown.get(key) ?? false) || facing);
		});
	}
	return [...shown].map(([key, facing]) => {
		const [a, b] = key.split(" ").map(index => corners[Number(index)]);
		return [a, b, facing];
	});
}

/** The unit normal to the left of the way from a to b. */
function across(a: { x: number; y: number }, b: { x: number; y: number }) {
	const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
	return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

/** The middle of a side, moved first to the given side of it and then to the other, so far that the text does not touch it. */
function beside(a: { x: number; y: number }, b: { x: number; y: number }, side: number, w: number, h: number) {
	const normal = across(a, b);
	const distance = labelGap + Math.abs(normal.x) * w + Math.abs(normal.y) * h;
	return [side, -side].map(sign => ({ x: (a.x + b.x) / 2 + sign * normal.x * distance, y: (a.y + b.y) / 2 + sign * normal.y * distance }));
}

/** {@link beside}, but also off the middle, since diagonals cross there and the edges of a solid crowd around its height. */
function besideOffMiddle(a: { x: number; y: number }, b: { x: number; y: number }, side: number, w: number, h: number) {
	const towards = (share: number) => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
	return [1, 0.5, 1.5].flatMap(share => beside(a, towards(share), side, w, h));
}

/** The middle of a label at an angle from a point, just far enough that a box of half the given width and height clears it. */
function clearOf(p: { x: number; y: number }, degrees: number, w: number, h: number) {
	const direction = unit(degrees);
	const distance = Math.min(w / Math.abs(direction.x), h / Math.abs(direction.y));
	return { x: p.x + direction.x * distance, y: p.y + direction.y * distance };
}

/** A polygon, over a light fill of a colour or else a shade of a chart if it has one. */
function polygonSvg(corners: { x: number; y: number }[], fill?: string, shade?: number) {
	const outline = `points="${corners.map(corner => `${n(corner.x)},${n(-corner.y)}`).join(" ")}"`;
	const under = fill ? `<polygon class="figure-fill" data-color="${fill}" ${outline}/>` : shade !== undefined ? `<polygon class="chart-shade" data-shade="${shade}" ${outline}/>` : "";
	return `${under}<polygon ${outline}/>`;
}

/** Lower for the directions away from where the lines at a point leave it, and above right among equals. */
function preference(degrees: number, away: { x: number; y: number }) {
	const direction = unit(degrees);
	return direction.x * away.x + direction.y * away.y - 0.01 * (direction.x + direction.y);
}

/** How long a piece of a line runs through a box, with a little room around the text. */
function crossing(a: { x: number; y: number }, b: { x: number; y: number }, box: Box) {
	const room = labelGap / 2;
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	let start = 0;
	let end = 1;
	for (const [p, q] of [[-dx, a.x - box.x + box.w + room], [dx, box.x + box.w + room - a.x], [-dy, a.y - box.y + box.h + room], [dy, box.y + box.h + room - a.y]]) {
		if (p === 0) {
			if (q < 0) {
				return 0;
			}
		} else if (p < 0) {
			start = Math.max(start, q / p);
		} else {
			end = Math.min(end, q / p);
		}
	}
	return end > start ? (end - start) * Math.hypot(dx, dy) : 0;
}

/** Where the axes cross, in units: at 0, or at the end of an axis whose range leaves 0 out. */
function crossingOf(axes: Axes) {
	const clamp = ({ range: [from, to] }: Axis) => Math.min(Math.max(0, from), to);
	return { x: clamp(axes.x), y: clamp(axes.y) };
}

/** The step between numbers on an axis: 1, 2 or 5 times a power of ten, at least 0.8 cm apart and at least 1. */
function stepFor(unit: number) {
	for (let power = 1; ; power *= 10) {
		const step = [1, 2, 5].map(factor => factor * power).find(candidate => candidate * unit >= 0.8);
		if (step !== undefined) {
			return step;
		}
	}
}

/**
 * The part of a step of a graph between the bottom and the top of the axes, keeping a and b where they lie inside.
 * Nothing when both lie outside, since the steps are so short that the graph then jumps rather than runs across.
 */
function clip(a: { x: number; y: number }, b: { x: number; y: number }, bottom: number, top: number): [{ x: number; y: number }, { x: number; y: number }] | undefined {
	const outside = (p: { y: number }) => p.y < bottom || p.y > top;
	if (outside(a) && outside(b)) {
		return undefined;
	}
	const inside = (p: { x: number; y: number }) => {
		const y = p.y < bottom ? bottom : p.y > top ? top : p.y;
		return y === p.y ? p : { x: a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), y };
	};
	return [inside(a), inside(b)];
}

/** The area two labels share. */
function shared(a: Box, b: Box) {
	return Math.max(0, Math.min(a.w + b.w - Math.abs(a.x - b.x), 2 * a.w, 2 * b.w)) * Math.max(0, Math.min(a.h + b.h - Math.abs(a.y - b.y), 2 * a.h, 2 * b.h));
}

/** The figures of the "Figure" menu by group; the keywords, in English and German, are only searched and never shown, so a teacher finds a template by its topic too. */
export const figureTemplates: { name: string; group: string; keywords: string; source: string }[] = [
	{ name: "Empty", group: "Start empty", keywords: "blank new neu", source: "A = (0, 0) hidden\nB = (5, 3) hidden" },
	{ name: "Squares", group: "Start empty", keywords: "grid raster empty leer", source: "grid\nA = (0, 0) hidden\nB = (5, 3) hidden" },
	{ name: "Millimetre paper", group: "Start empty", keywords: "grid raster mm empty leer", source: "grid mm\nA = (0, 0) hidden\nB = (5, 3) hidden" },
	{ name: "Coordinate system", group: "Start empty", keywords: "axes achsen grid raster", source: "grid\naxes x=-4..4 y=-3..3" },
	{ name: "Segment", group: "Shapes", keywords: "line linie length länge", source: "A = (0, 0)\nB = (5, 0)\nsegment A B" },
	{ name: "Triangle", group: "Shapes", keywords: "sides seiten corners ecken", source: "A = (0, 0)\nB = (4, 0)\nC = (1.5, 3)\ntriangle A B C sides" },
	{ name: "Right triangle", group: "Shapes", keywords: "pythagoras hypotenuse kathete leg", source: "A = (0, 0)\nB = (3, 0)\nC = (0, 4)\ntriangle A B C sides\nright-angle A" },
	{ name: "Quadrilateral", group: "Shapes", keywords: "parallelogram parallelogramm trapezium trapez rectangle rechteck square quadrat rhombus raute", source: "A = (0, 0)\nB = (4, 0)\nC = (4.5, 2.5)\nD = (0.5, 2.5)\npolygon A B C D sides" },
	{ name: "Circle", group: "Shapes", keywords: "radius diameter durchmesser circumference umfang", source: "M = (0, 0)\nP = (2, 0) hidden\ncircle M 2\nsegment M P \"r = 2 cm\"" },
	{ name: "Angle", group: "Angles", keywords: "measure messen degrees grad", source: "S = (0, 0)\nray S 0°\nray S 50°\nangle S 0° 50° \"?\"" },
	{ name: "Split right angle", group: "Angles", keywords: "90 complementary ergänzen", source: "S = (0, 0) hidden\nray S 0°\nray S 65°\nray S 90°\nright-angle S 0° 90°\nangle S 0° 65°\nangle S 65° 90° \"?\"" },
	{ name: "Supplementary angles", group: "Angles", keywords: "180 straight gestreckt", source: "S = (0, 0) hidden\nline S 0°\nray S 135°\nangle S 0° 135°\nangle S 135° 180° \"?\"" },
	{ name: "Vertical angles", group: "Angles", keywords: "opposite gegenüber intersection schnittpunkt", source: "S = (0, 0) hidden\nline S 30°\nline S 140°\nangle S 30° 140°\nangle S 210° 320° \"?\"" },
	{ name: "Perpendicular bisector", group: "Constructions and transformations", keywords: "construction konstruktion compass zirkel midpoint mittelpunkt", source: "A = (0, 0)\nB = (4, 0)\nC = (2, 2.24)\nD = (2, -2.24)\nM = (2, 0) hidden\nsegment A B\narc A 3 -65° 65° color=gray\narc B 3 115° 245° color=gray\nline M C color=red" },
	{ name: "Mirror image", group: "Constructions and transformations", keywords: "reflection spiegelung symmetry symmetrie axis achse", source: "grid\nP = (3, 1.5) hidden\nQ = (3, 3) hidden\nline P Q color=blue\nA = (0.5, 0)\nB = (2, 0.5)\nC = (1, 2.5)\ntriangle A B C\nreflect A B C in P Q solution" },
	{ name: "Rotation", group: "Constructions and transformations", keywords: "turn drehen centre zentrum", source: "grid\nZ = (0, 0)\nA = (1, 0)\nB = (3, 0)\nC = (3, 1.5)\ntriangle A B C\nrotate A B C around Z 90° solution" },
	{ name: "Translation", group: "Constructions and transformations", keywords: "shift verschieben arrow pfeil", source: "grid\nA = (0, 0)\nB = (2, 0)\nC = (0.5, 1.5)\ntriangle A B C\nvector C (3, 1) color=blue\ntranslate A B C by (3, 1) solution" },
	{ name: "Linear function", group: "Functions", keywords: "line gerade slope steigung graph", source: "grid\naxes x=-4..4 y=-3..4\ngraph y = 0.5x + 1 color=blue" },
	{ name: "Parabola", group: "Functions", keywords: "quadratic quadratische graph vertex scheitel", source: "grid\naxes x=-4..4 y=-2..5\ngraph y = 0.5x^2 - 1 color=blue" },
	{ name: "Number line", group: "Functions", keywords: "zahlengerade decimal dezimal fraction bruch", source: "numberline x=0..10\nA = (3, 0) value=\"[[3]]\"\nB = (7.5, 0) value=\"7.5\" solution" },
	{ name: "Time line", group: "Functions", keywords: "zeitstrahl clock uhr uhrzeit duration dauer", source: "numberline x=14:00..16:00 xstep=0:30 xminor=0:15\nA = (14:45, 0) value=\"[[14:45]]\"" },
	{ name: "Vectors", group: "Functions", keywords: "arrow pfeil coordinates koordinaten", source: "grid\nA = (0, 0)\nB = (3, 2)\nvector A B \"a\"\nvector B (2, -1) \"b\" color=blue" },
	{ name: "Bar chart", group: "Charts", keywords: "column säulen balken frequency häufigkeit statistics statistik", source: "barchart\nA: 4\nB: 7\nC: 5\nD: [[2]]" },
	{ name: "Pie chart", group: "Charts", keywords: "percent prozent share anteil statistics statistik", source: "piechart\nA: 50\nB: 30\nC: [[20]]" },
	{ name: "Line chart", group: "Charts", keywords: "trend verlauf time zeit statistics statistik", source: "linechart\n1: 3\n2: 5\n3: 4\n4: 7\n5: [[6]]" },
	{ name: "Box plot", group: "Charts", keywords: "quartile quartil median statistics statistik", source: "boxplot\nA: 2 4 4 5 6 7 9\nB: 3 5 6 6 7 8 8 solution" },
	{ name: "Histogram", group: "Charts", keywords: "classes klassen frequency häufigkeit statistics statistik", source: "histogram width=10\nValues: 12 15 18 21 24 25 27 33 36 41" },
	{ name: "Tree diagram", group: "Charts", keywords: "probability wahrscheinlichkeit path pfad", source: "tree\nA: 0.3\nĀ: 0.7\nA/B: 0.6\nA/B̄: [[0.4]]\nĀ/B: 0.2\nĀ/B̄: [[0.8]]" },
	{ name: "Venn diagram", group: "Charts", keywords: "sets mengen intersection schnittmenge", source: "venn A B\nA: 1 3\nA B: [[2]]\nB: 4 6\noutside: 5" },
	{ name: "Cube", group: "Solids and nets", keywords: "solid körper volume volumen oblique schrägbild", source: "A = (0, 0) hidden\ncube A 3 sides" },
	{ name: "Cuboid", group: "Solids and nets", keywords: "solid körper volume volumen oblique schrägbild", source: "A = (0, 0) hidden\ncuboid A 4 2 2.5 sides" },
	{ name: "Cylinder", group: "Solids and nets", keywords: "solid körper volume volumen", source: "M = (0, 0) hidden\ncylinder M 1.5 3.5 sides" },
	{ name: "Triangular prism", group: "Solids and nets", keywords: "solid körper volume volumen", source: "A = (0, 0) hidden\nprism A 4 3 2.5 sides" },
	{ name: "Square pyramid", group: "Solids and nets", keywords: "solid körper volume volumen", source: "A = (0, 0) hidden\npyramid A 3 3.5 \"a\" \"h\"" },
	{ name: "Net of a cube", group: "Solids and nets", keywords: "abwicklung surface oberfläche", source: "A = (0, 0) hidden\ncube-net A 2 sides" },
	{ name: "Net of a cuboid", group: "Solids and nets", keywords: "abwicklung surface oberfläche", source: "A = (0, 0) hidden\ncuboid-net A 3 1.5 2 sides" },
];
