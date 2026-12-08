import { language, t } from "../i18n";

/**
 * A chart in a figure: a line naming it, like `barchart yname="Anzahl"`, `piechart angles`, `linechart`, `boxplot`,
 * `histogram width=5`, `tree` or `venn A B C`, and below it one line per entry, a label and a value after a colon,
 * like `Mo: 12`. Box plots and histograms take raw values, like `5a: 3 5 7 8`, trees a path of outcomes and
 * a probability, like `R/B: 2/4`, and Venn diagrams the sets of a region and its entries, like `A B: 2 6` or `outside: 9`.
 * A value in a gap, like `Mo: [[12]]`, shows only in the solution what students draw or work out.
 */
export const chartTypes = ["barchart", "piechart", "linechart", "boxplot", "histogram", "tree", "venn"] as const;

export type ChartType = typeof chartTypes[number];

export type Chart = { kind: "chart"; type: ChartType; xname: string; yname: string; classWidth: number; angles: boolean; sets: string[] };

export type Entry = { kind: "data"; chart: Chart; label: string; value: string; numbers: number[]; answer: boolean };

type P = { x: number; y: number };

/** What a chart is drawn of, in cm with y pointing up. Areas are filled with a grey level, so they print in black and white. */
export type Mark =
	| { kind: "line"; from: P; to: P; solution?: boolean }
	| { kind: "area"; points: P[]; shade?: number; solution?: boolean }
	| { kind: "circle"; centre: P; radius: number }
	| { kind: "dot"; at: P; solution?: boolean }
	/** A text centred on `at`, or beside it in the direction `toward`, in degrees. */
	| { kind: "text"; text: string; at: P; toward?: number; small?: boolean };

/** The grey levels of areas, as many as the style sheet has. */
const shades = 6;
const plotHeight = 4;
const slot = 1.2;
const tick = 0.08;

const toNumber = (text: string) => text.trim() === "" ? NaN : Number(text.trim().replace(",", "."));
const round = (value: number) => Number(value.toPrecision(12));
const format = (value: number) => round(value).toLocaleString(language);

/** Reads the value of an entry, so a wrong one is named in its line. */
export function readEntry(chart: Chart, label: string, value: string): Pick<Entry, "numbers" | "answer"> {
	switch (chart.type) {
		case "barchart":
		case "linechart":
		case "piechart": {
			const gap = /^\[\[(.*)\]\]$/.exec(value);
			const number = toNumber(gap ? gap[1] : value);
			if (!Number.isFinite(number) || (chart.type === "piechart" && number <= 0)) {
				throw new Error(chart.type === "piechart" ? t("Write a number above 0 after the colon, like A: 30") : t("Write a number after the colon, like A: 12"));
			}
			return { numbers: [number], answer: !!gap };
		}
		case "boxplot":
		case "histogram": {
			const numbers = value.split(/[\s;]+/).filter(Boolean).map(part => toNumber(part.replace(/,$/, "")));
			if (numbers.length === 0 || !numbers.every(Number.isFinite)) {
				throw new Error(t("Write the values after the colon, like A: 3 5 8"));
			}
			return { numbers, answer: false };
		}
		case "tree":
			if (label.split("/").some(part => part.trim() === "")) {
				throw new Error(t("Write the outcomes of a branch like A/B"));
			}
			return { numbers: [], answer: false };
		case "venn":
			for (const name of label === "outside" ? [] : label.split(/\s+/)) {
				if (!chart.sets.includes(name)) {
					throw new Error(t("Unknown set {name}", { name }));
				}
			}
			return { numbers: [], answer: false };
	}
}

/** The step between numbers on an axis: 1, 2 or 5 times a power of ten, so about five fit. */
function niceStep(span: number) {
	const power = 10 ** Math.floor(Math.log10(span / 5));
	return [1, 2, 5, 10].map(factor => factor * power).find(step => span / step <= 6)!;
}

/** An axis from the smallest to the largest value, at whole steps, over the given length in cm. */
function scale(min: number, max: number, length: number, whole = false) {
	const step = whole ? Math.max(1, niceStep(max - min || 1)) : niceStep(max - min || 1);
	const from = Math.floor(min / step + 1e-9) * step;
	const to = Math.max(Math.ceil(max / step - 1e-9) * step, from + step);
	const unit = length / (to - from);
	const values: number[] = [];
	for (let value = from; value <= to + 1e-9; value += step) {
		values.push(round(value));
	}
	return { values, at: (value: number) => (value - from) * unit };
}

function arrow(from: P, to: P): Mark[] {
	const length = Math.hypot(to.x - from.x, to.y - from.y);
	const [left, right] = wings(to, { x: (to.x - from.x) / length, y: (to.y - from.y) / length }, 0.2);
	return [{ kind: "line", from, to }, { kind: "line", from: left, to }, { kind: "line", from: right, to }];
}

/** The ends of the two strokes of an arrowhead of the given length at a tip, pointing along a unit direction. */
export function wings(tip: P, along: P, length: number): [P, P] {
	const wing = (side: number) => ({ x: tip.x - length * along.x - side * 0.1 * along.y, y: tip.y - length * along.y + side * 0.1 * along.x });
	return [wing(1), wing(-1)];
}

export const mean = (points: P[]) => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });

/** The y axis with its numbers left of it, up from y = 0 at x = 0, and its name. */
function valueAxis(values: number[], at: (value: number) => number, name: string): Mark[] {
	const top = { x: 0, y: plotHeight + 0.5 };
	return [
		...arrow({ x: 0, y: 0 }, top),
		...values.flatMap((value): Mark[] => [
			{ kind: "line", from: { x: -tick, y: at(value) }, to: { x: tick, y: at(value) } },
			{ kind: "text", text: format(value), at: { x: -tick, y: at(value) }, toward: 180, small: true },
		]),
		...name ? [{ kind: "text", text: name, at: top, toward: 0 } as Mark] : [],
	];
}

const xAxis = (y: number, length: number, name: string): Mark[] => [
	...arrow({ x: 0, y }, { x: length + 0.5, y }),
	...name ? [{ kind: "text", text: name, at: { x: length + 0.5, y }, toward: 0 } as Mark] : [],
];

const unit = (degrees: number) => ({ x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180) });

function median(sorted: number[]) {
	const middle = sorted.length / 2;
	return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The quartiles as the medians of the lower and the upper half, leaving out the median of an odd number of values,
 * as schools teach them.
 */
export function quartiles(values: number[]): [number, number, number, number, number] {
	const sorted = [...values].sort((a, b) => a - b);
	const half = Math.floor(sorted.length / 2);
	const lower = half > 0 ? sorted.slice(0, half) : sorted;
	const upper = half > 0 ? sorted.slice(sorted.length - half) : sorted;
	return [sorted[0], median(lower), median(sorted), median(upper), sorted.at(-1)!];
}

/** Lays out a chart: its frame and, for each of its entries, what the entry's line draws. */
export function chartMarks(chart: Chart, entries: (Entry & { solutionOnly: boolean })[]): { frame: Mark[]; entries: Mark[][] } {
	if ((chart.type === "boxplot" || chart.type === "histogram") && entries.length === 0) {
		return { frame: [], entries: [] };
	}
	switch (chart.type) {
		case "barchart":
		case "linechart": {
			const values = entries.map(entry => entry.numbers[0]);
			const { values: ticks, at } = scale(Math.min(0, ...values), Math.max(0, ...values), plotHeight);
			const width = Math.max(1, entries.length) * slot;
			const zero = at(0);
			const middle = (index: number) => (index + 0.5) * slot;
			const point = (index: number) => ({ x: middle(index), y: at(values[index]) });
			return {
				frame: [...valueAxis(ticks, at, chart.yname), ...xAxis(zero, width, chart.xname)],
				entries: entries.map((entry, index): Mark[] => {
					const x = middle(index);
					const label: Mark = { kind: "text", text: entry.label, at: { x, y: 0 }, toward: 270 };
					if (chart.type === "barchart") {
						const y = at(values[index]);
						return [{ kind: "area", points: [{ x: x - 0.4, y: zero }, { x: x + 0.4, y: zero }, { x: x + 0.4, y }, { x: x - 0.4, y }], shade: 0, solution: entry.answer }, label];
					}
					const previous = entries[index - 1];
					return [
						{ kind: "line", from: { x, y: zero - tick }, to: { x, y: zero + tick } },
						...previous ? [{ kind: "line", from: point(index - 1), to: point(index), solution: entry.answer || previous.answer || previous.solutionOnly } as Mark] : [],
						{ kind: "dot", at: point(index), solution: entry.answer },
						label,
					];
				}),
			};
		}
		case "piechart": {
			const radius = 2;
			const total = entries.reduce((sum, entry) => sum + entry.numbers[0], 0);
			let start = 90;
			return {
				frame: [],
				entries: entries.map((entry, index): Mark[] => {
					const share = entry.numbers[0] / total;
					const span = share * 360;
					const steps = Math.max(2, Math.ceil(span / 3));
					const points = [...span < 360 ? [{ x: 0, y: 0 }] : [], ...[...Array(steps + 1).keys()].map(step => {
						const direction = unit(start - span * step / steps);
						return { x: direction.x * radius, y: direction.y * radius };
					})];
					const middle = unit(start - span / 2);
					start -= span;
					const size = chart.angles ? `${format(Math.round(span * 10) / 10)}°` : `${format(Math.round(share * 1000) / 10)} %`;
					return [
						{ kind: "area", points, shade: index % shades },
						{ kind: "text", text: entry.answer ? `[[${size}]]` : size, at: { x: middle.x * radius * 0.62, y: middle.y * radius * 0.62 } },
						{ kind: "text", text: entry.label, at: { x: middle.x * radius, y: middle.y * radius }, toward: start + span / 2 },
					];
				}),
			};
		}
		case "boxplot": {
			const all = entries.flatMap(entry => entry.numbers);
			const width = 10;
			const { values: ticks, at } = scale(Math.min(...all), Math.max(...all), width);
			const row = (index: number) => (entries.length - index) * 1.1;
			return {
				frame: [
					...xAxis(0, width, chart.xname),
					...ticks.flatMap((value): Mark[] => [
						{ kind: "line", from: { x: at(value), y: -tick }, to: { x: at(value), y: tick } },
						{ kind: "text", text: format(value), at: { x: at(value), y: -tick }, toward: 270, small: true },
					]),
				],
				entries: entries.map((entry, index): Mark[] => {
					const y = row(index);
					const [low, lower, middle, upper, high] = quartiles(entry.numbers).map(at);
					const across = (x: number, half: number): Mark => ({ kind: "line", from: { x, y: y - half }, to: { x, y: y + half } });
					return [
						{ kind: "line", from: { x: low, y }, to: { x: lower, y } },
						{ kind: "line", from: { x: upper, y }, to: { x: high, y } },
						across(low, 0.15),
						across(high, 0.15),
						{ kind: "area", points: [{ x: lower, y: y - 0.3 }, { x: upper, y: y - 0.3 }, { x: upper, y: y + 0.3 }, { x: lower, y: y + 0.3 }], shade: 0 },
						across(middle, 0.3),
						{ kind: "text", text: entry.label, at: { x: -0.2, y }, toward: 180 },
					];
				}),
			};
		}
		case "histogram": {
			const all = entries.flatMap(entry => entry.numbers);
			const width = chart.classWidth;
			const first = Math.floor(Math.min(...all) / width + 1e-9) * width;
			const classes = Math.floor((Math.max(...all) - first) / width + 1e-9) + 1;
			const classOf = (value: number) => Math.floor((value - first) / width + 1e-9);
			const counts = entries.map(entry => [...Array(classes).keys()].map(index => entry.numbers.filter(value => classOf(value) === index).length));
			const totals = [...Array(classes).keys()].map(index => counts.reduce((sum, count) => sum + count[index], 0));
			const { values: ticks, at } = scale(0, Math.max(...totals), plotHeight, true);
			const below = [...Array(classes).keys()].map(() => 0);
			return {
				frame: [
					...valueAxis(ticks, at, chart.yname),
					...xAxis(0, classes, chart.xname),
					...[...Array(classes + 1).keys()].flatMap((index): Mark[] => [
						{ kind: "line", from: { x: index, y: -tick }, to: { x: index, y: tick } },
						{ kind: "text", text: format(first + index * width), at: { x: index, y: -tick }, toward: 270, small: true },
					]),
				],
				entries: counts.map((count, entry) => count.flatMap((value, index): Mark[] => {
					if (value === 0) {
						return [];
					}
					const bottom = at(below[index]);
					below[index] += value;
					const top = at(below[index]);
					return [{ kind: "area", points: [{ x: index, y: bottom }, { x: index + 1, y: bottom }, { x: index + 1, y: top }, { x: index, y: top }], shade: entry % shades }];
				})),
			};
		}
		case "tree":
			return treeMarks(entries);
		case "venn":
			return vennMarks(chart, entries);
	}
}

type TreeNode = { name: string; children: TreeNode[]; entry?: number; x: number; y: number };

/** Draws the tree from left to right, its leaves 0.9 cm apart and each node in the middle of its children. */
function treeMarks(entries: Entry[]): { frame: Mark[]; entries: Mark[][] } {
	const root: TreeNode = { name: "", children: [], x: 0, y: 0 };
	entries.forEach((entry, index) => {
		let node = root;
		for (const name of entry.label.split("/").map(part => part.trim())) {
			let child = node.children.find(candidate => candidate.name === name);
			if (!child) {
				child = { name, children: [], x: 0, y: 0 };
				node.children.push(child);
			}
			node = child;
		}
		node.entry = index;
	});
	let leaves = 0;
	const place = (node: TreeNode, depth: number) => {
		node.x = depth * 2.6;
		node.children.forEach(child => place(child, depth + 1));
		node.y = node.children.length > 0 ? node.children.reduce((sum, child) => sum + child.y, 0) / node.children.length : -0.9 * leaves++;
	};
	place(root, 0);
	const frame: Mark[] = [];
	const marks: Mark[][] = entries.map(() => []);
	const draw = (parent: TreeNode) => {
		for (const child of parent.children) {
			const from = { x: parent.x + (parent === root ? 0 : 0.3), y: parent.y };
			const to = { x: child.x - 0.3, y: child.y };
			const slope = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
			const into = child.entry === undefined ? frame : marks[child.entry];
			into.push({ kind: "line", from, to }, { kind: "text", text: child.name, at: { x: child.x, y: child.y } });
			const probability = child.entry === undefined ? "" : entries[child.entry].value;
			if (probability) {
				into.push({ kind: "text", text: probability, at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, toward: slope + (child.y < parent.y ? -90 : 90) });
			}
			draw(child);
		}
	};
	draw(root);
	return { frame, entries: marks };
}

/** The centres of the circles, where their names go, and where the entries outside all sets go. */
const vennLayouts = {
	2: { radius: 1.7, centres: [{ x: -1, y: 0 }, { x: 1, y: 0 }], names: [135, 45], box: { left: -3.2, right: 3.2, bottom: -2.3, top: 2.3 } },
	3: { radius: 1.6, centres: [{ x: -0.87, y: 0.5 }, { x: 0.87, y: 0.5 }, { x: 0, y: -1 }], names: [135, 45, 270], box: { left: -3.1, right: 3.1, bottom: -3.3, top: 2.7 } },
};

function vennMarks(chart: Chart, entries: Entry[]): { frame: Mark[]; entries: Mark[][] } {
	const { radius, centres, names, box } = vennLayouts[chart.sets.length as 2 | 3];
	const corners = [{ x: box.left, y: box.bottom }, { x: box.right, y: box.bottom }, { x: box.right, y: box.top }, { x: box.left, y: box.top }];
	/** The middle of the circles of a region, moved away from the other circles into the part only they share. */
	const middleOf = (sets: string[]): P => {
		const inside = centres.filter((_, index) => sets.includes(chart.sets[index]));
		const outside = centres.filter((_, index) => !sets.includes(chart.sets[index]));
		const middle = mean(inside);
		if (outside.length === 0) {
			return middle;
		}
		const other = mean(outside);
		const length = Math.hypot(middle.x - other.x, middle.y - other.y);
		return { x: middle.x + (middle.x - other.x) / length * 0.7, y: middle.y + (middle.y - other.y) / length * 0.7 };
	};
	return {
		frame: [
			...corners.map((corner, index): Mark => ({ kind: "line", from: corner, to: corners[(index + 1) % 4] })),
			...centres.flatMap((centre, index): Mark[] => [
				{ kind: "circle", centre, radius },
				{ kind: "text", text: chart.sets[index], at: { x: centre.x + unit(names[index]).x * radius, y: centre.y + unit(names[index]).y * radius }, toward: names[index] },
			]),
		],
		entries: entries.map((entry): Mark[] => !entry.value ? [] : [entry.label === "outside"
			? { kind: "text", text: entry.value, at: { x: box.right - 0.1, y: box.bottom + 0.1 }, toward: 135 }
			: { kind: "text", text: entry.value, at: middleOf(entry.label.split(/\s+/)) }]),
	};
}
