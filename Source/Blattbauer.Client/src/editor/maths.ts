import { Node } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { flagKinds, fractionColors, hiddenCells, isMathsData, mathsCells, toggleCell, type MathsData, type MathsKind } from "../format/maths";
import { t } from "../i18n";

/** Both wordings go onto the sheet and the style sheet shows the one of its language, which also holds for prints and copies of the sheet. */
const localized = (english: string, german: string) =>
	english === german ? english : `<span class="maths-en">${english}</span><span class="maths-de">${german}</span>`;

const number = (value: string) => localized(value, value.replace(".", ","));

const placeNames = { en: ["O", "T", "H", "Th", "TTh", "HTh", "M"], de: ["E", "Z", "H", "T", "ZT", "HT", "M"] };
const decimalNames = { en: ["t", "h", "th"], de: ["z", "h", "t"] };
const operators: Record<string, string> = { "+": "+", "-": "−", "*": localized("×", "·"), ":": localized("÷", ":") };

const cell = (index: number, value: string, hidden: Set<number>, tag = "span", attributes = "") =>
	`<${tag} class="maths-cell" data-cell="${index}"${hidden.has(index) ? " data-hidden" : ""}${attributes}>${number(value)}</${tag}>`;

const grid = (columns: number, cells: string[]) => `<div class="maths-grid" style="--columns: ${columns}">${cells.join("")}</div>`;

const arrow = `<svg class="maths-arrow" viewBox="0 0 40 10" aria-hidden="true"><path d="M1 5h37m-6-4 6 4-6 4"/></svg>`;

/** Draws the format as HTML or SVG, so it prints crisply. Cells carry their index for a click to hide or show them. */
export function renderMaths(kind: MathsKind, data: MathsData): string {
	const cells = mathsCells(kind, data) ?? [];
	const hidden = hiddenCells(data);
	switch (kind) {
		case "hundred":
		case "magic":
			return grid(kind === "hundred" ? 10 : 3, cells.map((value, index) => cell(index, value, hidden)));
		case "placevalue": {
			const places = Number(data.places);
			const decimals = Number(data.decimals);
			const headings = [
				...placeNames.en.slice(0, places).map((name, index) => localized(name, placeNames.de[index])).reverse(),
				...decimalNames.en.slice(0, decimals).map((name, index) => localized(name, decimalNames.de[index])),
			].map((name, index) => `<span class="maths-heading"${index === places ? " data-decimal" : ""}>${name}</span>`);
			const body = cells.map((value, index) => cell(index, value, hidden, "span", index % (places + decimals) === places ? " data-decimal" : ""));
			return grid(places + decimals, [...headings, ...body]);
		}
		case "numberwall": {
			const rows: string[] = [];
			for (let size = data.base.split(" ").length, start = 0; size > 0; start += size, size--) {
				rows.unshift(`<div class="maths-wall-row">${cells.slice(start, start + size).map((value, index) => cell(start + index, value, hidden)).join("")}</div>`);
			}
			return rows.join("");
		}
		case "chain":
			return `<div class="maths-chain">${cells.map((value, index) => (index > 0
				? `<span class="maths-step"><span>${operators[data.ops.split(" ")[index - 1][0]]}${number(data.ops.split(" ")[index - 1].slice(1))}</span>${arrow}</span>`
				: "") + cell(index, value, hidden)).join("")}</div>`;
		case "triangle":
			return renderTriangle(cells, hidden);
		case "fraction":
			return renderFraction(data);
		case "clock":
			return renderClock(data);
	}
}

/** Corners at the top, bottom left and bottom right; lines from the middle to each side split the inner numbers, and the sums stand outside the sides. */
function renderTriangle(cells: string[], hidden: Set<number>): string {
	const places = [[100, 72], [66, 134], [134, 134], [36, 77], [100, 190], [164, 77]];
	const boxes = places.slice(3).map(([x, y]) => `<rect x="${x - 20}" y="${y - 13}" width="40" height="26"/>`).join("");
	const texts = cells.map((value, index) => cell(index, value, hidden, "text",
		` x="${places[index][0]}" y="${places[index][1]}" text-anchor="middle" dominant-baseline="central"`)).join("");
	return `<svg class="maths-triangle" viewBox="10 0 180 205"><path class="maths-line" d="M100 10 190 166H10zM100 114 55 88M100 114 145 88M100 114V166"/><g class="maths-line">${boxes}</g>${texts}</svg>`;
}

function renderFraction(data: MathsData): string {
	const parts = Number(data.parts);
	const colors = data.colors?.split(" ") ?? [];
	const groupOf = data.shaded.split(" ").flatMap((count, group) => Array<number>(Number(count)).fill(group));
	const hidden = data.hide === "" ? " data-hidden" : "";
	const shade = (index: number) => {
		const color = colors[groupOf[index]] ?? "gray";
		return index < groupOf.length ? ` class="maths-shaded"${color === "gray" ? "" : ` data-color="${color}"`}${hidden}` : "";
	};
	if (data.shape === "bar") {
		const width = 240 / parts;
		const rects = Array.from({ length: parts }, (_, index) => `<rect x="${index * width}" width="${width}" height="40"${shade(index)}/>`);
		return `<svg class="maths-fraction" data-shape="bar" viewBox="-1 -1 242 42"><g class="maths-line">${rects.join("")}</g></svg>`;
	}
	const point = (index: number) => {
		const angle = index / parts * 2 * Math.PI - Math.PI / 2;
		return `${(50 * Math.cos(angle)).toFixed(3)} ${(50 * Math.sin(angle)).toFixed(3)}`;
	};
	const sectors = parts === 1
		? [`<circle r="50"${shade(0)}/>`]
		: Array.from({ length: parts }, (_, index) => `<path d="M0 0L${point(index)}A50 50 0 0 1 ${point(index + 1)}Z"${shade(index)}/>`);
	return `<svg class="maths-fraction" data-shape="circle" viewBox="-51 -51 102 102"><g class="maths-line">${sectors.join("")}</g></svg>`;
}

function renderClock(data: MathsData): string {
	const ticks = Array.from({ length: 60 }, (_, minute) => {
		const angle = minute * Math.PI / 30;
		const inner = minute % 5 === 0 ? 43 : 46;
		const [sin, cos] = [Math.sin(angle), -Math.cos(angle)];
		return `<line x1="${(inner * sin).toFixed(2)}" y1="${(inner * cos).toFixed(2)}" x2="${(49 * sin).toFixed(2)}" y2="${(49 * cos).toFixed(2)}"${minute % 5 === 0 ? ` class="maths-hour"` : ""}/>`;
	});
	const numbers = Array.from({ length: 12 }, (_, index) => {
		const angle = (index + 1) * Math.PI / 6;
		return `<text x="${(35 * Math.sin(angle)).toFixed(2)}" y="${(-35 * Math.cos(angle)).toFixed(2)}" text-anchor="middle" dominant-baseline="central">${index + 1}</text>`;
	});
	let hands = "";
	if (data.time) {
		const [hours, minutes] = data.time.split(":").map(Number);
		const hand = (degrees: number, length: number, className: string) => `<line class="${className}" y2="${-length}" transform="rotate(${degrees})"/>`;
		hands = `<g class="maths-hands"${data.hide === "" ? " data-hidden" : ""}>${hand((hours % 12 + minutes / 60) * 30, 24, "maths-hour-hand")}${hand(minutes * 6, 38, "maths-minute-hand")}</g>`;
	}
	return `<svg class="maths-clock" viewBox="-51 -51 102 102"><circle class="maths-line" r="50"/><g class="maths-line">${ticks.join("")}</g>${numbers.join("")}${hands}<circle r="2"/></svg>`;
}

/** The formats of the "Primary maths" menu by group, each with an example the teacher changes; the keywords, in English and German, are only searched and never shown. */
export const mathsTemplates: { name: string; group: string; keywords: string; kind: MathsKind; data: MathsData }[] = [
	{ name: "Hundred square", group: "Numbers", keywords: "100 hunderterfeld", kind: "hundred", data: { hide: "4 17 28 46 63 81 95" } },
	{ name: "Place-value table", group: "Numbers", keywords: "ones einer tens zehner hundreds hunderter decimal dezimal", kind: "placevalue", data: { places: "7", decimals: "0", rows: "3" } },
	{ name: "Number wall", group: "Calculating", keywords: "pyramid pyramide addition plus", kind: "numberwall", data: { base: "4 7 2", hide: "3 4 5" } },
	{ name: "Arithmetic chain", group: "Calculating", keywords: "steps schritte operations", kind: "chain", data: { start: "5", ops: "+3 *2 -6 :2", hide: "1 2 3 4" } },
	{ name: "Arithmetic triangle", group: "Calculating", keywords: "addition plus", kind: "triangle", data: { inner: "4 7 9", hide: "3 4 5" } },
	{ name: "Magic square", group: "Calculating", keywords: "sum summe puzzle rätsel", kind: "magic", data: { numbers: "2 7 6 9 5 1 4 3 8", hide: "1 3 5 7" } },
	{ name: "Fraction bar", group: "Fractions", keywords: "part teil anteil", kind: "fraction", data: { shape: "bar", parts: "4", shaded: "1" } },
	{ name: "Fraction circle", group: "Fractions", keywords: "part teil anteil", kind: "fraction", data: { shape: "circle", parts: "4", shaded: "1" } },
	{ name: "Clock face", group: "Time", keywords: "hours stunden minutes minuten", kind: "clock", data: { time: "3:45" } },
];

/** The values the teacher sets for each kind, in the order of the tools. */
const fields: Record<MathsKind, { key: string; label: string; type?: "number"; format?: string }[]> = {
	hundred: [],
	placevalue: [
		{ key: "places", label: "Places before the point", type: "number" },
		{ key: "decimals", label: "Decimal places", type: "number" },
		{ key: "rows", label: "Rows", type: "number" },
		{ key: "numbers", label: "Numbers" },
	],
	numberwall: [{ key: "base", label: "Bottom row" }],
	chain: [{ key: "start", label: "Start" }, { key: "ops", label: "Steps", format: "+3 *2 -4 :2" }],
	triangle: [{ key: "inner", label: "Inner numbers" }],
	magic: [{ key: "numbers", label: "Numbers, row by row" }],
	fraction: [{ key: "parts", label: "Parts", type: "number" }, { key: "shaded", label: "Shaded", format: "15 5" }],
	clock: [{ key: "time", label: "Time", format: "9:15" }],
};

const flagLabels: Partial<Record<MathsKind, string>> = { fraction: "Shading only in the solution", clock: "Hands only in the solution" };

/**
 * The data after the teacher typed a value: a decimal comma becomes a point, other commas separate like spaces, and an empty value is left out.
 * Cells beyond a smaller format are no longer hidden, the rows of a place-value table grow with its numbers, and a fraction never shades more parts than it has
 * nor keeps the colours of groups it lost.
 */
export function withValue(kind: MathsKind, data: MathsData, key: string, value: string): MathsData | undefined {
	const decimals = (kind === "placevalue" && key === "numbers") || kind === "chain";
	const tidied = (decimals ? value.replace(/(\d),(?=\d)/g, "$1.") : value).replace(/,/g, " ").trim().replace(/\s+/g, " ");
	const { [key]: _, ...next } = data;
	if (tidied) {
		next[key] = tidied;
	}
	if (kind === "placevalue" && next.numbers) {
		next.rows = String(Math.max(Number(next.rows) || 0, next.numbers.split(" ").length));
	}
	if (kind === "fraction" && next.shaded) {
		let left = Number(next.parts);
		const groups = next.shaded.split(" ").map(count => {
			const kept = Math.min(Number(count), left);
			left -= kept;
			return kept;
		}).filter((count, index) => index === 0 || count > 0);
		next.shaded = groups.join(" ");
		if (next.colors) {
			next.colors = next.colors.split(" ").slice(0, groups.length).join(" ");
		}
	}
	if (!flagKinds.includes(kind) && next.hide) {
		const count = mathsCells(kind, next)?.length ?? 0;
		const kept = next.hide.split(" ").filter(index => Number(index) < count);
		if (kept.length) {
			next.hide = kept.join(" ");
		} else {
			delete next.hide;
		}
	}
	return isMathsData(kind, next) ? next : undefined;
}

/** Colours a shaded group of a fraction, leaving out the gray of trailing groups so a fraction without colours is written as before. */
export function withColor(data: MathsData, group: number, color: string): MathsData {
	const current = data.colors?.split(" ") ?? [];
	const colors = data.shaded.split(" ").map((_, index) => index === group ? color : current[index] ?? "gray");
	while (colors.at(-1) === "gray") {
		colors.pop();
	}
	const { colors: _, ...rest } = data;
	return colors.length ? { ...rest, colors: colors.join(" ") } : rest;
}

export const Maths = Node.create({
	name: "maths",
	group: "block",
	atom: true,
	addAttributes() {
		return { kind: { default: "hundred" }, data: { default: {} } };
	},
	parseHTML() {
		return [{ tag: "div.maths", getAttrs: element => ({ kind: element.dataset.kind, data: JSON.parse(element.dataset.data ?? "{}") }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "maths", "data-kind": node.attrs.kind, "data-data": JSON.stringify(node.attrs.data) }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "maths";
			dom.dataset.kind = node.attrs.kind;
			const drawing = dom.appendChild(document.createElement("div"));
			drawing.className = "maths-drawing";
			const tools = dom.appendChild(document.createElement("div"));
			tools.className = "maths-tools";
			tools.contentEditable = "false";
			const kind = node.attrs.kind as MathsKind;
			const update = (data: MathsData) => {
				const pos = getPos();
				if (pos !== undefined) {
					editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "data", data));
				}
			};
			const inputs = fields[kind].map(field => {
				const label = tools.appendChild(document.createElement("label"));
				label.append(t(field.label), " ");
				const input = label.appendChild(document.createElement("input"));
				input.type = field.type ?? "text";
				input.placeholder = field.format ?? "";
				input.dataset.key = field.key;
				input.addEventListener("change", () => {
					const next = withValue(kind, node.attrs.data, field.key, input.value);
					if (next) {
						update(next);
					} else {
						input.value = node.attrs.data[field.key] ?? "";
					}
				});
				return input;
			});
			const colorRows = kind === "fraction" ? tools.appendChild(document.createElement("span")) : undefined;
			const showColors = (data: MathsData) => {
				const colors = data.colors?.split(" ") ?? [];
				colorRows?.replaceChildren(...data.shaded.split(" ").filter(count => count !== "0").map((count, group) => {
					const row = document.createElement("span");
					row.className = "maths-colors";
					row.append(count);
					for (const color of fractionColors) {
						const button = row.appendChild(document.createElement("button"));
						button.type = "button";
						button.className = "icon-button";
						button.title = t(color[0].toUpperCase() + color.slice(1));
						button.setAttribute("aria-pressed", String((colors[group] ?? "gray") === color));
						const swatch = button.appendChild(document.createElement("span"));
						swatch.className = "swatch";
						swatch.dataset.color = color;
						button.addEventListener("click", () => update(withColor(node.attrs.data, group, color)));
					}
					return row;
				}));
			};
			const flag = flagLabels[kind];
			const checkbox = document.createElement("input");
			if (flag) {
				const label = tools.appendChild(document.createElement("label"));
				checkbox.type = "checkbox";
				label.append(checkbox, " ", t(flag));
				checkbox.addEventListener("change", () => {
					const { hide: _, ...rest } = node.attrs.data as MathsData;
					update(checkbox.checked ? { ...rest, hide: "" } : rest);
				});
			} else {
				tools.append(Object.assign(document.createElement("span"), { className: "maths-hint", textContent: t("Click a number to hide it on the worksheet. The solution shows it.") }));
			}
			const show = (current: PmNode) => {
				drawing.innerHTML = renderMaths(kind, current.attrs.data);
				for (const input of inputs) {
					if (document.activeElement !== input) {
						input.value = current.attrs.data[input.dataset.key!] ?? "";
					}
				}
				checkbox.checked = current.attrs.data.hide === "";
				showColors(current.attrs.data);
			};
			show(node);
			drawing.addEventListener("click", event => {
				const target = (event.target as Element).closest<HTMLElement | SVGElement>("[data-cell]");
				if (target && editor.isEditable) {
					update(toggleCell(node.attrs.data, Number(target.dataset.cell)));
				}
			});
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type || updated.attrs.kind !== node.attrs.kind) {
						return false;
					}
					node = updated;
					show(updated);
					return true;
				},
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: () => true,
			};
		};
	},
});
