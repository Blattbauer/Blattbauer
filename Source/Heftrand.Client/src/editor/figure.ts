import { language, t } from "../i18n";

/**
 * A geometric figure written as lines of text, one element each, in centimetres on the printed page with y pointing up:
 * `A = (0, 0)`, `segment A B "5 cm"`, `ray S 65°`, `line S 30°`, `triangle A B C sides`, `polygon A B C D`,
 * `circle M 2`, `arc M 2 30° 150°`, `angle S 0° 65° "?"`, `angle B A C`, `right-angle A`, `text (1, 2) "…"` and `grid`.
 * Elements other than points take a colour of the text colours, like `segment A B color=red`.
 */
export interface Figure {
	points: Map<string, Point>;
	shapes: Shape[];
	grid: boolean;
	errors: { line: number; message: string }[];
}

export interface Point {
	x: number;
	y: number;
	hidden: boolean;
	/** The line of the source that names the point, counted from 0. */
	line: number;
}

type Direction = { point: string } | { degrees: number };

type ShapeData =
	| { kind: "segment"; from: string; to: string; label: string }
	| { kind: "ray" | "line"; from: string; toward: Direction; length: number }
	| { kind: "polygon"; points: string[]; sides: boolean }
	| { kind: "circle"; center: string; radius: number }
	| { kind: "arc"; center: string; radius: number; from: Direction; to: Direction }
	| { kind: "angle"; vertex: string; from: Direction; to: Direction; reflex: boolean; right: boolean; corner: boolean; label?: string; solution?: string }
	| { kind: "text"; at: { x: number; y: number } | string; text: string };

/** An element of the figure and the line of the source it is written in, counted from 0. */
export type Shape = ShapeData & { line: number; color?: string };

/** The colours the text can have, so a figure prints like the text around it. */
const colors = ["red", "blue", "green", "orange", "purple", "gray"];
const defaultLength = 3;
const tokenPattern = /([\w-]+)=(?:"([^"]*)"|([^\s"]+))|"([^"]*)"|\(([^)]*)\)|(\S+)/g;
const degreesPattern = /^(-?\d+(?:\.\d+)?)°?$/;

export function parseFigure(source: string): Figure {
	const figure: Figure = { points: new Map(), shapes: [], grid: false, errors: [] };
	source.split("\n").forEach((text, index) => {
		const tokens = [...text.matchAll(tokenPattern)].map(([, key, value, bare, quoted, pair, word]) =>
			key !== undefined ? { key, value: value ?? bare } : quoted !== undefined ? { quoted } : pair !== undefined ? { pair } : { word });
		if (tokens.length === 0 || tokens[0].word?.startsWith("//")) {
			return;
		}
		try {
			readLine(figure, tokens, index);
		} catch (error) {
			figure.errors.push({ line: index + 1, message: (error as Error).message });
		}
	});
	return figure;
}

type Token = { key?: string; value?: string; quoted?: string; pair?: string; word?: string };

function readLine(figure: Figure, tokens: Token[], line: number) {
	const words = tokens.filter(token => token.word !== undefined).map(token => token.word!);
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
		const value = text === undefined ? fallback : Number(text);
		if (value === undefined || !Number.isFinite(value)) {
			throw new Error(t("A number is missing"));
		}
		return value;
	};
	const [command, ...rest] = words;
	if (tokens[1]?.word === "=" && tokens[2]?.pair !== undefined) {
		if (!/^[A-Za-z][A-Za-z0-9']*$/.test(command)) {
			throw new Error(t("Points are named with letters, like A or P1"));
		}
		figure.points.set(command, { ...coordinates(tokens[2].pair), hidden: words.includes("hidden"), line });
		return;
	}
	const color = option("color");
	if (color !== undefined && !colors.includes(color)) {
		throw new Error(t("Unknown colour {name}", { name: color }));
	}
	const add = (shape: ShapeData) => figure.shapes.push({ ...shape, line, color });
	switch (command) {
		case "segment":
			add({ kind: "segment", from: point(rest[0]), to: point(rest[1]), label: quoted ?? "" });
			return;
		case "ray":
		case "line":
			add({ kind: command, from: point(rest[0]), toward: direction(rest[1]), length: number(option("length"), defaultLength) });
			return;
		case "triangle":
		case "polygon": {
			const names = rest.filter(word => word !== "sides").map(point);
			if (names.length < 3 || (command === "triangle" && names.length !== 3)) {
				throw new Error(command === "triangle" ? t("A triangle needs three points") : t("A polygon needs at least three points"));
			}
			add({ kind: "polygon", points: names, sides: rest.includes("sides") });
			return;
		}
		case "circle":
			add({ kind: "circle", center: point(rest[0]), radius: number(rest[1]) });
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
			const at = tokens[1]?.pair !== undefined ? coordinates(tokens[1].pair) : point(rest[0]);
			add({ kind: "text", at, text: quoted ?? "" });
			return;
		}
		case "grid":
			figure.grid = true;
			return;
	}
	throw new Error(t("Not understood: {line}", { line: command ?? "" }));
}

function coordinates(pair: string): { x: number; y: number } {
	const [x, y, ...more] = pair.split(",").map(part => Number(part.trim()));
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

/** Replaces the coordinates of a point in its line, keeping everything else the teacher wrote. */
export function movePoint(source: string, name: string, x: number, y: number): string {
	const round = (value: number) => String(Math.round(value * 10) / 10);
	return source.split("\n").map(line => {
		const match = /^(\s*)(\S+)(\s*=\s*)\([^)]*\)/.exec(line);
		return match && match[2] === name ? `${match[1]}${name}${match[3]}(${round(x)}, ${round(y)})${line.slice(match[0].length)}` : line;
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
	}
}

/** The line and, when it names a point, every line using that point, so removing them leaves no line broken. */
export function linesOf(figure: Figure, line: number): number[] {
	const point = [...figure.points].find(([, candidate]) => candidate.line === line)?.[0];
	return [line, ...point === undefined ? [] : figure.shapes.filter(shape => pointsOf(shape).includes(point)).map(shape => shape.line)];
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
const n = (value: number) => String(Math.round(value * 1000) / 1000);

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
	const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
		extend(a);
		extend(b);
		parts.push(`<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}"/>`);
	};
	let current: number | undefined;
	let color: string | undefined;
	const text = (p: { x: number; y: number }, content: string, className: string) => {
		extend(p, 0.3);
		const selected = current !== undefined && current === options.selected ? " figure-selected" : "";
		const data = current !== undefined ? ` data-line="${current}"` : "";
		const tint = color && className !== "figure-answer" ? ` data-color="${color}"` : "";
		labels.push(`<text x="${n(p.x)}" y="${n(-p.y)}" class="${className}${selected}"${data}${tint}>${escape(content)}</text>`);
	};
	const ends: string[] = [];
	const away = new Map<string, { x: number; y: number }>([...figure.points.keys()].map(name => [name, { x: 0, y: 0 }]));
	const push = (name: string, degrees: number) => {
		const direction = unit(degrees);
		const sum = away.get(name)!;
		away.set(name, { x: sum.x + direction.x, y: sum.y + direction.y });
	};
	const pointNames = [...figure.points.keys()];
	const centre = pointNames.length > 0
		? { x: pointNames.reduce((sum, name) => sum + at(name).x, 0) / pointNames.length, y: pointNames.reduce((sum, name) => sum + at(name).y, 0) / pointNames.length }
		: { x: 0, y: 0 };
	const used = new Set<string>();
	const arcsAt = new Map<string, number>();

	for (const shape of figure.shapes) {
		current = shape.line;
		color = shape.color;
		parts.push(`<g data-line="${shape.line}"${shape.line === options.selected ? ` class="figure-selected"` : ""}${color ? ` data-color="${color}"` : ""}>`);
		switch (shape.kind) {
			case "segment": {
				const a = at(shape.from);
				const b = at(shape.to);
				line(a, b);
				push(shape.from, directionOf(a, b));
				push(shape.to, directionOf(b, a));
				used.add(shape.from).add(shape.to);
				if (shape.label) {
					text(outward({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, centre, 0.3), shape.label, "figure-label");
				}
				break;
			}
			case "ray":
			case "line": {
				const from = at(shape.from);
				const degrees = along(from, shape.toward);
				const direction = unit(degrees);
				const reach = "point" in shape.toward ? Math.hypot(at(shape.toward.point).x - from.x, at(shape.toward.point).y - from.y) + 1 : shape.length;
				const end = { x: from.x + direction.x * reach, y: from.y + direction.y * reach };
				const start = shape.kind === "line" ? { x: from.x - direction.x * reach, y: from.y - direction.y * reach } : from;
				line(start, end);
				if (options.handles && "degrees" in shape.toward) {
					ends.push(`<circle class="figure-handle figure-end" data-line="${shape.line}" cx="${n(end.x)}" cy="${n(-end.y)}" r="0.14"/>`);
				}
				push(shape.from, degrees);
				if (shape.kind === "line") {
					push(shape.from, degrees + 180);
				}
				used.add(shape.from);
				break;
			}
			case "polygon": {
				const corners = shape.points.map(at);
				corners.forEach(corner => extend(corner));
				parts.push(`<polygon points="${corners.map(corner => `${n(corner.x)},${n(-corner.y)}`).join(" ")}"/>`);
				const middle = { x: corners.reduce((sum, c) => sum + c.x, 0) / corners.length, y: corners.reduce((sum, c) => sum + c.y, 0) / corners.length };
				shape.points.forEach((name, index) => {
					push(name, directionOf(middle, at(name)) + 180);
					used.add(name);
					if (shape.sides) {
						const a = corners[index];
						const b = corners[(index + 1) % corners.length];
						const side = shape.points.length === 3 ? shape.points[(index + 2) % 3] : name;
						text(outward({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, middle, 0.3), side.toLowerCase(), "figure-label");
					}
				});
				break;
			}
			case "circle": {
				const centreOf = at(shape.center);
				extend(centreOf, shape.radius);
				parts.push(`<circle cx="${n(centreOf.x)}" cy="${n(-centreOf.y)}" r="${n(shape.radius)}"/>`);
				used.add(shape.center);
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
				parts.push(`<path d="M${n(start.x)} ${n(-start.y)} A${n(shape.radius)} ${n(shape.radius)} 0 ${span > 180 ? 1 : 0} 0 ${n(end.x)} ${n(-end.y)}"/>`);
				used.add(shape.center);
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
				parts.push(`<path class="figure-arc" d="M${n(vertex.x + start.x * radius)} ${n(-(vertex.y + start.y * radius))} A${n(radius)} ${n(radius)} 0 ${span > 180 ? 1 : 0} 0 ${n(vertex.x + end.x * radius)} ${n(-(vertex.y + end.y * radius))}"/>`);
				const middle = unit(from + span / 2);
				if (shape.right) {
					parts.push(`<circle class="figure-dot" cx="${n(vertex.x + middle.x * radius * 0.45)}" cy="${n(-(vertex.y + middle.y * radius * 0.45))}" r="0.04"/>`);
					break;
				}
				const distance = radius + (span < 35 ? 0.5 : 0.32);
				const place = { x: vertex.x + middle.x * distance, y: vertex.y + middle.y * distance };
				const measured = `${(Math.round(span * 10) / 10).toLocaleString(language)}°`;
				if (shape.label === "?" || shape.solution !== undefined) {
					text(place, shape.label ?? "?", "figure-ask");
					text(place, shape.solution ?? measured, "figure-answer");
				} else if (shape.label !== "") {
					text(place, shape.label ?? measured, "figure-label");
				}
				break;
			}
			case "text": {
				const place = typeof shape.at === "string" ? at(shape.at) : shape.at;
				text(place, shape.text, "figure-label");
				break;
			}
		}
		parts.push("</g>");
	}
	current = undefined;
	color = undefined;

	for (const [name, point] of figure.points) {
		extend(point);
		if (!used.has(name) && !point.hidden) {
			parts.push(`<circle class="figure-dot" cx="${n(point.x)}" cy="${n(-point.y)}" r="0.05"/>`);
		}
		if (!point.hidden) {
			const sum = away.get(name)!;
			const length = Math.hypot(sum.x, sum.y);
			const direction = length < 0.01 ? unit(45) : { x: -sum.x / length, y: -sum.y / length };
			text({ x: point.x + direction.x * 0.32, y: point.y + direction.y * 0.32 }, name, "figure-point");
		}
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
		for (let x = left; x <= right; x += 0.5) {
			grid.push(`<line x1="${n(x)}" y1="${n(-top)}" x2="${n(x)}" y2="${n(-bottom)}"/>`);
		}
		for (let y = bottom; y <= top; y += 0.5) {
			grid.push(`<line x1="${n(left)}" y1="${n(-y)}" x2="${n(right)}" y2="${n(-y)}"/>`);
		}
	}
	const handles = options.handles
		? [...ends, ...[...figure.points].map(([name, point]) => `<circle class="figure-handle" data-point="${escape(name)}" cx="${n(point.x)}" cy="${n(-point.y)}" r="0.14"/>`)]
		: [];
	const width = right - left;
	const height = top - bottom;
	return `<svg xmlns="http://www.w3.org/2000/svg" class="figure-drawing" viewBox="${n(left)} ${n(-top)} ${n(width)} ${n(height)}" width="${n(width)}cm" height="${n(height)}cm" role="img">`
		+ (grid.length ? `<g class="figure-grid">${grid.join("")}</g>` : "")
		+ `<g class="figure-shapes">${parts.join("")}</g>${labels.join("")}${handles.join("")}</svg>`;
}

/** Moves a label from the middle of a side away from the middle of the figure, so it sits outside. */
function outward(p: { x: number; y: number }, middle: { x: number; y: number }, distance: number) {
	const dx = p.x - middle.x;
	const dy = p.y - middle.y;
	const length = Math.hypot(dx, dy) || 1;
	return { x: p.x + dx / length * distance, y: p.y + dy / length * distance };
}

export const figureTemplates: { name: string; source: string }[] = [
	{ name: "Triangle", source: "A = (0, 0)\nB = (4, 0)\nC = (1.5, 3)\ntriangle A B C sides" },
	{ name: "Right triangle", source: "A = (0, 0)\nB = (3, 0)\nC = (0, 4)\ntriangle A B C sides\nright-angle A" },
	{ name: "Quadrilateral", source: "A = (0, 0)\nB = (4, 0)\nC = (4.5, 2.5)\nD = (0.5, 2.5)\npolygon A B C D sides" },
	{ name: "Angle", source: "S = (0, 0)\nray S 0°\nray S 50°\nangle S 0° 50° \"?\"" },
	{ name: "Split right angle", source: "S = (0, 0) hidden\nray S 0°\nray S 65°\nray S 90°\nright-angle S 0° 90°\nangle S 0° 65°\nangle S 65° 90° \"?\"" },
	{ name: "Supplementary angles", source: "S = (0, 0) hidden\nline S 0°\nray S 135°\nangle S 0° 135°\nangle S 135° 180° \"?\"" },
	{ name: "Vertical angles", source: "S = (0, 0) hidden\nline S 30°\nline S 140°\nangle S 30° 140°\nangle S 210° 320° \"?\"" },
	{ name: "Perpendicular bisector", source: "A = (0, 0)\nB = (4, 0)\nC = (2, 2.24)\nD = (2, -2.24)\nM = (2, 0) hidden\nsegment A B\narc A 3 -65° 65° color=gray\narc B 3 115° 245° color=gray\nline M C color=red" },
	{ name: "Circle", source: "M = (0, 0)\nP = (2, 0) hidden\ncircle M 2\nsegment M P \"r = 2 cm\"" },
	{ name: "Empty with grid", source: "grid\nA = (0, 0) hidden\nB = (5, 3) hidden" },
];
