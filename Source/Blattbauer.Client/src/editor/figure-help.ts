import { t } from "../i18n";
import { colors, labelPositions, lineStyles, segmentEnds } from "./figure";

/** An element of the figure text: its keywords, its arguments in order and the options it takes. */
interface Help {
	group: string;
	keywords: string[];
	name: string;
	/** The arguments after the keyword; one ending in `…` takes several, up to the word after it, like `in`. */
	args: string[];
	example: string;
	about: string;
	options: string[];
}

/** Options and the values they take; those without values are single words. */
const optionValues: Record<string, string[] | undefined> = {
	color: colors, fill: colors, style: lineStyles, ends: [...segmentEnds], label: labelPositions, xnumbers: ["solution"], ynumbers: ["solution"],
	"label-offset": [], value: [], length: [], xunit: [], yunit: [], xname: [], yname: [], xstep: [], ystep: [], xminor: [], yminor: [], width: [],
};

const lines = ["color", "style", "solution"];

/** Built on each use, so the texts follow the chosen language. */
function elements(): Help[] {
	const point = t("point");
	const points = t("Points");
	const shapes = t("Lines and shapes");
	const coordinates = t("Coordinate system");
	const solids = t("Solids and nets");
	const transformations = t("Transformations");
	const charts = t("Charts");
	return [
		{ group: points, keywords: [], name: t("Point"), args: ["A", "=", "(x, y)"], example: "P = (1, 1)", about: t("A point at x and y, named with letters, like A or P1."), options: ["hidden", "label", "value", "solution"] },
		{ group: shapes, keywords: ["segment"], name: t("Segment"), args: [point, point, `"${t("label")}"`], example: "segment A B \"5 cm\"", about: t("From the first point to the second. A ? as label asks for its length."), options: ["ends", "label-offset", ...lines] },
		{ group: shapes, keywords: ["ray"], name: t("Ray"), args: [point, t("angle° or point"), `"${t("label")}"`], example: "ray A 65° \"g\"", about: t("Starts at the point and runs at the angle, 0° pointing right, or through a point."), options: ["length", "ends", "label-offset", ...lines] },
		{ group: shapes, keywords: ["line"], name: t("Straight line"), args: [point, t("angle° or point"), `"${t("label")}"`], example: "line A 30° \"g\"", about: t("Runs through the point in both directions."), options: ["length", "label-offset", ...lines] },
		{ group: shapes, keywords: ["vector"], name: t("Vector"), args: [point, t("point or (x, y)"), `"${t("name")}"`], example: "vector A (3, 2) \"a\"", about: t("An arrow to a point, or by x and y."), options: lines },
		{ group: shapes, keywords: ["triangle"], name: t("Triangle"), args: [point, point, point], example: "triangle A B C", about: t("sides writes the lengths of its sides on it."), options: ["sides", "fill", ...lines] },
		{ group: shapes, keywords: ["polygon"], name: t("Polygon"), args: [point, point, `${point} …`], example: "polygon A B C D", about: t("The corners in order."), options: ["sides", "fill", ...lines] },
		{ group: shapes, keywords: ["circle"], name: t("Circle"), args: [t("centre"), t("radius")], example: "circle A 2", about: t("The radius in cm."), options: ["fill", ...lines] },
		{ group: shapes, keywords: ["arc"], name: t("Arc"), args: [t("centre"), t("radius"), t("from°"), t("to°")], example: "arc A 2 30° 150°", about: t("Part of a circle, counter-clockwise."), options: lines },
		{ group: t("Angles"), keywords: ["angle"], name: t("Angle"), args: [point, t("vertex"), point, `"${t("label")}"`], example: "angle B A C \"α\"", about: t("The angle at the vertex. A ? as label asks for it, and solution= gives the answer."), options: ["solution", "color"] },
		{ group: t("Angles"), keywords: ["right-angle"], name: t("Right angle"), args: [t("corner")], example: "right-angle A", about: t("Marks a corner of a triangle or polygon."), options: ["color", "solution"] },
		{ group: t("Texts"), keywords: ["text"], name: t("Free text"), args: [t("(x, y) or point"), `"${t("text")}"`], example: `text (1, 2) "${t("Garden")}"`, about: t("A text anywhere in the figure."), options: ["color", "solution"] },
		{ group: t("Texts"), keywords: ["grid"], name: t("Squared paper"), args: ["mm"], example: "grid", about: t("5 mm squares behind the figure, or millimetre paper with grid mm."), options: [] },
		{ group: t("Texts"), keywords: ["size"], name: t("Size"), args: ["…%"], example: "size 75%", about: t("Prints the drawing smaller or larger, with labels and lines as they are."), options: [] },
		{ group: coordinates, keywords: ["axes"], name: t("Coordinate system"), args: ["x=…", "y=…"], example: "axes x=-4..4 y=-2..6", about: t("Coordinates below it are in its units."), options: ["xunit", "yunit", "xname", "yname", "xnumbers", "ynumbers", "xstep", "ystep", "xminor", "yminor"] },
		{ group: coordinates, keywords: ["graph"], name: t("Function graph"), args: ["y = …"], example: "graph y = 0.5x^2 - 1", about: t("The graph of a function on the axes above it."), options: lines },
		{ group: coordinates, keywords: ["xtick", "ytick"], name: t("Tick"), args: [t("value"), `"${t("text")}"`], example: "xtick 0.5 \"½\"", about: t("A mark with a text on the x axis, or with ytick on the y axis."), options: ["solution"] },
		{ group: coordinates, keywords: ["numberline"], name: t("Number line"), args: ["x=…"], example: "numberline x=0..10", about: t("Points on it are marked across it. Clock times work too, like x=14:00..16:00."), options: ["xunit", "xname", "xnumbers", "xstep", "xminor"] },
		{ group: charts, keywords: ["barchart"], name: t("Bar chart"), args: [], example: `barchart yname="${t("Count")}"\nA: 12\nB: [[8]]`, about: t("One entry per line below it. [[8]] shows a value only in the solution."), options: ["xname", "yname"] },
		{ group: charts, keywords: ["piechart"], name: t("Pie chart"), args: [], example: "piechart angles\nA: 30\nB: 60", about: t("angles writes the angle on each part."), options: ["angles"] },
		{ group: charts, keywords: ["linechart"], name: t("Line chart"), args: [], example: "linechart\nA: 3\nB: 5", about: t("One entry per line below it."), options: ["xname", "yname"] },
		{ group: charts, keywords: ["boxplot"], name: t("Box plot"), args: [], example: "boxplot\n5a: 3 5 7 8 9", about: t("The values of each box after the colon."), options: ["xname"] },
		{ group: charts, keywords: ["histogram"], name: t("Histogram"), args: ["width=…"], example: "histogram width=5\nA: 3 7 12 14 18", about: t("The values, counted in classes of the width."), options: ["width", "xname", "yname"] },
		{ group: charts, keywords: ["tree"], name: t("Tree diagram"), args: [], example: "tree\nR: 1/2\nB: 1/2\nR/B: 2/3", about: t("A path of outcomes and its probability per line."), options: [] },
		{ group: charts, keywords: ["venn"], name: t("Venn diagram"), args: [t("set"), t("set"), t("set")], example: "venn A B\nA: 1 3\nA B: 2 6\noutside: 9", about: t("Two or three sets, then the entries of each region."), options: [] },
		{ group: solids, keywords: ["cube"], name: t("Cube"), args: [t("corner"), t("side")], example: "cube A 3", about: t("From its front bottom left corner."), options: ["sides", ...lines] },
		{ group: solids, keywords: ["cuboid"], name: t("Cuboid"), args: [t("corner"), t("width"), t("depth"), t("height")], example: "cuboid A 4 2 3", about: t("From its front bottom left corner."), options: ["sides", ...lines] },
		{ group: solids, keywords: ["cylinder"], name: t("Cylinder"), args: [t("centre"), t("radius"), t("height")], example: "cylinder A 1.5 4", about: t("From the centre of its base."), options: ["sides", ...lines] },
		{ group: solids, keywords: ["prism"], name: t("Triangular prism"), args: [t("corner"), t("width"), t("depth"), t("height")], example: "prism A 4 3 2.5", about: t("The height is that of the triangle."), options: ["sides", ...lines] },
		{ group: solids, keywords: ["pyramid"], name: t("Square pyramid"), args: [t("corner"), t("side"), t("height")], example: "pyramid A 3 4", about: t("From its front bottom left corner."), options: ["sides", ...lines] },
		{ group: solids, keywords: ["cube-net"], name: t("Net of a cube"), args: [t("corner"), t("side")], example: "cube-net A 2", about: t("From the lower left corner of its front face."), options: lines },
		{ group: solids, keywords: ["cuboid-net"], name: t("Net of a cuboid"), args: [t("corner"), t("width"), t("depth"), t("height")], example: "cuboid-net A 4 2 3", about: t("From the lower left corner of its front face."), options: lines },
		{ group: transformations, keywords: ["reflect"], name: t("Mirror image"), args: [`${point} …`, "in", point, point], example: "reflect A B C in A B", about: t("Draws the image A'B'C' mirrored in the line through the two points."), options: ["fill", ...lines] },
		{ group: transformations, keywords: ["rotate"], name: t("Rotation"), args: [`${point} …`, "around", point, t("angle°")], example: "rotate A B C around A 90°", about: t("Draws the image A'B'C' turned counter-clockwise."), options: ["fill", ...lines] },
		{ group: transformations, keywords: ["translate"], name: t("Translation"), args: [`${point} …`, "by", "(x, y)"], example: "translate A B C by (3, 1)", about: t("Draws the image A'B'C' shifted by x and y."), options: ["fill", ...lines] },
	];
}

function optionAbout(option: string) {
	switch (option) {
		case "color": return t("Colour of the lines");
		case "fill": return t("Light fill");
		case "style": return t("Dashed or dotted");
		case "ends": return t("What is drawn at the ends");
		case "label-offset": return t("Moves the label, like 0.5,-1");
		case "solution": return t("Only in the solution");
		case "hidden": return t("Helper point, not drawn");
		case "label": return t("Where the name goes");
		case "value": return t("Text below the point");
		case "sides": return t("Writes the lengths of the sides");
		case "angles": return t("Writes the angles");
		case "length": return t("Length in cm");
		case "width": return t("Class width");
		case "xunit":
		case "yunit": return t("Centimetres per unit");
		case "xname":
		case "yname": return t("Name of the axis");
		case "xstep":
		case "ystep": return t("Step between the numbers");
		case "xminor":
		case "yminor": return t("Short ticks between the numbers");
		default: return t("Numbers only in the solution");
	}
}

const tokenPattern = /"[^"]*"?|\([^)]*\)?|\S+/g;

/** The element a line of the figure text writes, if it is one of {@link elements}. */
function elementOf(line: string) {
	const all = elements();
	if (/^\s*[A-Za-z][A-Za-z0-9']*\s*=/.test(line)) {
		return all[0];
	}
	const keyword = /^\s*(\S+)/.exec(line)?.[1];
	return keyword ? all.find(element => element.keywords.includes(keyword)) : undefined;
}

function lineAround(source: string, cursor: number) {
	const start = source.lastIndexOf("\n", cursor - 1) + 1;
	const end = source.indexOf("\n", cursor);
	return { start, end: end < 0 ? source.length : end };
}

export interface Syntax {
	keyword: string;
	args: string[];
	/** The argument the cursor is at, or -1 past them, where options follow. */
	current: number;
	options: string[];
	name: string;
	about: string;
}

/** How the line at the cursor is written, and which of its arguments the cursor is at. */
export function syntaxAt(source: string, cursor: number): Syntax | undefined {
	const { start, end } = lineAround(source, cursor);
	const element = elementOf(source.slice(start, end));
	if (!element) {
		return undefined;
	}
	const isOption = (token: string) => element.options.includes(token.replace(/=.*/, ""));
	const tokens = (source.slice(start, cursor).match(tokenPattern) ?? []).filter(token => !isOption(token));
	const typed = /\S$/.test(source.slice(start, cursor)) ? tokens.slice(0, -1) : tokens;
	let current = 0;
	for (const token of typed.slice(element.keywords.length > 0 ? 1 : 0)) {
		if (element.args[current]?.endsWith("…")) {
			current += element.args[current + 1] === token ? 2 : 0;
		} else {
			current++;
		}
	}
	return {
		keyword: element.keywords[0] ?? "",
		args: element.args,
		current: current < element.args.length ? current : -1,
		options: element.options.map(option => optionValues[option] ? `${option}=` : option),
		name: element.name,
		about: element.about,
	};
}

export interface Suggestion {
	text: string;
	note: string;
}

/**
 * What can be written at the cursor: an element at the start of a line, the values of an option after its `=`,
 * and after the keyword the points of the figure and the options the element takes. `from` is where the word
 * being written starts, which a suggestion replaces. Words already written in full are not suggested again.
 */
export function suggest(source: string, cursor: number): { from: number; items: Suggestion[] } {
	const { start, end } = lineAround(source, cursor);
	const before = source.slice(start, cursor);
	const starting = (word: string) => (candidate: Suggestion) => candidate.text.startsWith(word) && candidate.text !== word;
	const valued = /([a-z-]+)=([^\s"]*)$/.exec(before);
	if (valued) {
		const values = valued[1] === "ends" && elementOf(before)?.keywords[0] === "ray" ? ["none"] : optionValues[valued[1]] ?? [];
		const items = values.map(value => ({ text: value, note: "" })).filter(starting(valued[2]));
		return { from: cursor - valued[2].length, items };
	}
	const first = /^\s*([a-z-]*)$/.exec(before);
	if (first) {
		const items = elements().flatMap(element => element.keywords.map(keyword => ({ text: keyword, note: element.name }))).filter(starting(first[1]));
		return { from: cursor - first[1].length, items };
	}
	const element = elementOf(source.slice(start, end));
	const word = /\S*$/.exec(before)![0];
	const inQuotes = before.split('"').length % 2 === 0;
	if (!element || inQuotes || (word !== "" && !/^[A-Za-z][\w'-]*$/.test(word))) {
		return { from: cursor, items: [] };
	}
	const written = before.split(/\s+/);
	const takesPoints = [t("Lines and shapes"), t("Angles"), t("Solids and nets"), t("Transformations")].includes(element.group) || element.keywords.includes("text");
	const pointNames = takesPoints ? [...source.matchAll(/^\s*([A-Za-z][A-Za-z0-9']*)\s*=\s*\(/gm)].map(match => ({ text: match[1], note: t("Point") })) : [];
	const options = element.options
		.filter(option => !written.some(token => token === option || token.startsWith(`${option}=`)))
		.map(option => ({ text: optionValues[option] ? `${option}=` : option, note: optionAbout(option) }));
	return { from: cursor - word.length, items: [...pointNames, ...options].filter(starting(word)) };
}

/**
 * Puts a line into the text at the cursor: on the empty line the cursor is in, above the line when the cursor is at
 * its start, or else below it, so no line is split. Returns the text and where the cursor goes, at the end of the line.
 */
export function insertLine(source: string, cursor: number, line: string): { source: string; cursor: number } {
	const { start, end } = lineAround(source, cursor);
	if (source.slice(start, end).trim() === "") {
		return { source: source.slice(0, start) + line + source.slice(end), cursor: start + line.length };
	}
	if (cursor === start) {
		return { source: source.slice(0, start) + line + "\n" + source.slice(start), cursor: start + line.length };
	}
	return { source: source.slice(0, end) + "\n" + line + source.slice(end), cursor: end + 1 + line.length };
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
	const created = document.createElement(tag);
	created.className = className;
	created.textContent = text;
	return created;
}

/** Where the cursor of the text box is, measured on a copy of its text with the same font and width. */
function caretPosition(input: HTMLTextAreaElement) {
	const style = getComputedStyle(input);
	const mirror = element("div");
	for (const property of ["font", "padding", "border", "boxSizing", "letterSpacing", "lineHeight", "tabSize"] as const) {
		mirror.style[property] = style[property];
	}
	Object.assign(mirror.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: `${input.offsetWidth}px` });
	mirror.textContent = input.value.slice(0, input.selectionStart);
	const mark = mirror.appendChild(element("span", "", "​"));
	document.body.append(mirror);
	const at = { left: mark.offsetLeft, top: mark.offsetTop + mark.offsetHeight - input.scrollTop };
	mirror.remove();
	return at;
}

/**
 * Helps writing the figure as text: suggestions at the cursor while typing, the syntax of the line the cursor is in,
 * and a short list of all elements that adds one at the cursor. Changes reach the figure as input events of the text box.
 * Returns the parts to show below the text box; the suggestions open next to it.
 */
export function textHelp(input: HTMLTextAreaElement): HTMLElement[] {
	const list = element("ul", "figure-suggestions");
	list.id = `figure-suggestions-${Math.random().toString(36).slice(2)}`;
	list.setAttribute("role", "listbox");
	list.hidden = true;
	input.after(list);
	input.setAttribute("aria-autocomplete", "list");
	input.setAttribute("aria-controls", list.id);
	let items: Suggestion[] = [];
	let from = 0;
	let chosen = 0;

	/** Replaces part of the text the way typing would, so it can be undone with Ctrl+Z. */
	const write = (start: number, end: number, text: string) => {
		input.focus();
		input.setSelectionRange(start, end);
		if (!document.execCommand?.("insertText", false, text)) {
			input.setRangeText(text, start, end, "end");
			input.dispatchEvent(new Event("input"));
		}
	};

	const close = () => {
		list.hidden = true;
		items = [];
		input.removeAttribute("aria-activedescendant");
	};

	const mark = () => [...list.children].forEach((item, index) => {
		item.setAttribute("aria-selected", String(index === chosen));
		if (index === chosen) {
			input.setAttribute("aria-activedescendant", item.id);
			item.scrollIntoView?.({ block: "nearest" });
		}
	});

	const open = () => {
		({ from, items } = suggest(input.value, input.selectionStart));
		chosen = 0;
		if (items.length === 0) {
			close();
			return;
		}
		list.replaceChildren(...items.map((item, index) => {
			const option = element("li");
			option.id = `${list.id}-${index}`;
			option.setAttribute("role", "option");
			option.append(element("code", "", item.text), element("small", "", item.note));
			option.addEventListener("mousedown", event => {
				event.preventDefault();
				accept(index);
			});
			return option;
		}));
		const caret = caretPosition(input);
		list.style.left = `${input.offsetLeft + Math.min(caret.left, Math.max(0, input.offsetWidth - 200))}px`;
		list.style.top = `${input.offsetTop + caret.top + 2}px`;
		list.hidden = false;
		mark();
	};

	const accept = (index: number) => {
		const text = items[index].text;
		close();
		write(from, input.selectionStart, text);
		if (text.endsWith("=")) {
			open();
		}
	};

	const syntax = element("div", "figure-syntax");
	syntax.setAttribute("aria-live", "polite");
	const showSyntax = () => {
		const shown = syntaxAt(input.value, input.selectionStart);
		if (!shown) {
			syntax.replaceChildren(element("span", "hint", t("Start a line with an element, like segment, circle or A = (1, 2). Ctrl+Space suggests.")));
			return;
		}
		const line = element("code");
		if (shown.keyword) {
			line.append(element("b", "", shown.keyword), " ");
		}
		shown.args.forEach((arg, index) => line.append(element("span", index === shown.current ? "current" : "", arg), " "));
		if (shown.options.length > 0) {
			line.append(element("span", "options", shown.options.map(option => `[${option}]`).join(" ")));
		}
		syntax.replaceChildren(line, element("p", "", `${shown.name}: ${shown.about}`));
	};

	input.addEventListener("input", event => {
		showSyntax();
		const typed = event instanceof InputEvent && event.inputType === "insertText" && event.data?.length === 1 && event.data !== " ";
		if (typed || (!list.hidden && event instanceof InputEvent && event.inputType.startsWith("delete"))) {
			open();
		} else {
			close();
		}
	});
	input.addEventListener("keydown", event => {
		if (event.key === " " && event.ctrlKey) {
			event.preventDefault();
			open();
			return;
		}
		if (list.hidden) {
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			chosen = (chosen + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
			mark();
		} else if (event.key === "Enter" || event.key === "Tab") {
			accept(chosen);
		} else if (event.key === "Escape") {
			close();
			event.stopPropagation();
		} else {
			return;
		}
		event.preventDefault();
	});
	for (const name of ["click", "keyup"]) {
		input.addEventListener(name, event => {
			if (!(event instanceof KeyboardEvent) || event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End") {
				showSyntax();
				if (!(event instanceof KeyboardEvent && (event.key === "ArrowDown" || event.key === "ArrowUp") && !list.hidden)) {
					close();
				}
			}
		});
	}
	input.addEventListener("blur", close);
	showSyntax();

	const help = element("details", "figure-help");
	const summary = help.appendChild(element("summary"));
	summary.append(element("h3", "", t("What can I write?")));
	const groups = new Map<string, Help[]>();
	for (const entry of elements()) {
		groups.set(entry.group, [...groups.get(entry.group) ?? [], entry]);
	}
	for (const [group, entries] of groups) {
		help.append(element("h4", "", group));
		const rows = help.appendChild(element("ul"));
		for (const entry of entries) {
			const row = rows.appendChild(element("li"));
			row.title = entry.about;
			row.append(element("span", "", entry.name), element("code", "", entry.example.split("\n")[0]));
			const add = row.appendChild(element("button", "", t("Add")));
			add.type = "button";
			add.setAttribute("aria-label", t("Add {name}", { name: entry.name }));
			add.addEventListener("mousedown", event => event.preventDefault());
			add.addEventListener("click", () => {
				const { start, end } = lineAround(input.value, input.selectionStart);
				const placed = insertLine(input.value, input.selectionStart, entry.example);
				write(start, end, placed.source.slice(start, end + placed.source.length - input.value.length));
				input.setSelectionRange(placed.cursor, placed.cursor);
				showSyntax();
			});
		}
	}
	return [syntax, help];
}
