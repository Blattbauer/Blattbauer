import { Node, type Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { language, t } from "../i18n";
import { addLines, angleAt, angleSpan, axisNumber, clock, colors, directionOf, editLine, inUnits, labelledStretch, linesOf, movePoint, nextPointName, parseFigure, removeLines, renderFigure, stretchSegment, timeUnit, turnRay, valueOf, withOption, withQuoted, type Figure as FigureModel, type Shape } from "./figure";
import type { ChartType } from "./chart";
import { icon as iconOf, trackPointer } from "./dom";
import { element, textHelp } from "./figure-help";
import { editValue } from "./popover";

type Tool = "select" | "point" | "segment" | "ray" | "line" | "polygon" | "circle" | "angle" | "text";

const tools: { tool: Tool; label: string; icon: string }[] = [
	{ tool: "select", label: "Select and move", icon: "select" },
	{ tool: "point", label: "Point", icon: "point" },
	{ tool: "segment", label: "Segment", icon: "segment" },
	{ tool: "ray", label: "Ray", icon: "ray" },
	{ tool: "line", label: "Straight line", icon: "line" },
	{ tool: "polygon", label: "Polygon", icon: "polygon" },
	{ tool: "circle", label: "Circle", icon: "circle" },
	{ tool: "angle", label: "Angle", icon: "angle" },
	{ tool: "text", label: "Free text", icon: "text" },
];

/** What to click next, by tool and by how many points were clicked already. */
const hints: Record<Tool, string[]> = {
	select: ["Drag points, ray ends and labels of segments, rays and lines. Click a part to change it."],
	point: ["Click where the point goes."],
	segment: ["Click the start of the segment.", "Click the end of the segment."],
	ray: ["Click the start of the ray.", "Click where the ray points."],
	line: ["Click a point of the line.", "Click where the line runs."],
	polygon: ["Click the corners, then the first one again."],
	circle: ["Click the centre.", "Click a point on the circle."],
	angle: ["Click inside an angle to mark it."],
	text: ["Click where the text goes."],
};

type Shows = "size" | "ask" | "text" | "nothing";

const round = (value: number) => Math.round(value * 10) / 10;
const number = (value: number) => value.toLocaleString(language);
const degrees = (value: number) => `${number(Math.round(value * 10) / 10)}°`;

const icon = (name: string) => iconOf(`figure-${name}`);

function button(className: string, label: string, click: () => void) {
	const created = element("button", className);
	created.type = "button";
	created.title = label;
	created.setAttribute("aria-label", label);
	created.addEventListener("mousedown", event => event.preventDefault());
	created.addEventListener("click", click);
	return created;
}

function field(label: string, value: string, change: (value: string) => void, options: { type?: string; placeholder?: string } = {}) {
	const wrapper = element("label", "", label);
	const input = wrapper.appendChild(element("input"));
	input.type = options.type ?? "text";
	input.step = "any";
	input.value = value;
	input.placeholder = options.placeholder ?? "";
	input.addEventListener("change", () => change(input.value));
	return wrapper;
}

function checkbox(label: string, checked: boolean, change: (checked: boolean) => void) {
	const wrapper = element("label", "figure-check");
	const input = wrapper.appendChild(element("input"));
	input.type = "checkbox";
	input.checked = checked;
	input.addEventListener("change", () => change(input.checked));
	wrapper.append(label);
	return wrapper;
}

function choice<T extends string>(legend: string, name: string, options: [T, string][], value: T, change: (value: T) => void) {
	const fieldset = element("fieldset");
	if (legend) {
		fieldset.append(element("legend", "", legend));
	}
	const segmented = fieldset.appendChild(element("span", "segmented"));
	for (const [option, label] of options) {
		const wrapper = segmented.appendChild(element("label", "", label));
		const input = element("input");
		input.type = "radio";
		input.name = name;
		input.checked = option === value;
		input.addEventListener("change", () => change(option));
		wrapper.prepend(input);
	}
	return fieldset;
}

/** The colours of the text as swatches, like the colour of the header, with none first. */
function colorChoice(legend: string, name: string, value: string | undefined, change: (value: string | undefined) => void) {
	const fieldset = choice(legend, name, [["", t("None")], ...colors.map(color => [color, ""] as [string, string])], value ?? "", chosen => change(chosen || undefined));
	const segmented = fieldset.querySelector(".segmented")!;
	segmented.classList.add("header-colors");
	segmented.querySelectorAll("label").forEach((label, index) => {
		const color = index > 0 ? colors[index - 1] : undefined;
		if (color) {
			label.title = t(color[0].toUpperCase() + color.slice(1));
			label.appendChild(element("span", "swatch")).dataset.color = color;
		}
	});
	return fieldset;
}

/** The ends of a segment as icons with their names as tooltips, with none first, so the choices fit on one line. */
function endsChoice(value: string, change: (value: string) => void) {
	const ends: [string, string][] = [["", t("Dots")], ["marks", t("Strokes")], ["arrow", t("Arrow")], ["arrows", t("Two arrows")], ["inward", t("Arrows inward")]];
	const fieldset = choice(t("Ends"), "figure-ends", [["none", t("None")], ...ends.map(([end]) => [end, ""] as [string, string])], value, change);
	const segmented = fieldset.querySelector(".segmented")!;
	segmented.classList.add("figure-ends");
	segmented.querySelectorAll("label").forEach((label, index) => {
		if (index > 0) {
			const [end, name] = ends[index - 1];
			label.title = name;
			label.setAttribute("aria-label", name);
			label.appendChild(icon(`ends-${end || "dots"}`));
		}
	});
	return fieldset;
}

/** What an angle shows on the worksheet, as the four choices of the pane. */
function showsOf(shape: Extract<Shape, { kind: "angle" }>): Shows {
	return shape.label === undefined ? "size" : shape.label === "?" ? "ask" : shape.label === "" ? "nothing" : "text";
}

/** A part of the figure in words for the pane: its icon, its name and a short note. */
function describe(figure: FigureModel, shape: Shape): { icon: string; name: string; note: string } {
	const through = (toward: { point: string } | { degrees: number }) => "point" in toward ? t("through {name}", { name: toward.point }) : degrees(toward.degrees);
	switch (shape.kind) {
		case "segment":
			return { icon: "segment", name: t("Segment {name}", { name: shape.from + shape.to }), note: shape.label };
		case "ray":
			return { icon: "ray", name: t("Ray from {name}", { name: shape.from }), note: shape.label || through(shape.toward) };
		case "line":
			return { icon: "line", name: t("Straight line through {name}", { name: shape.from }), note: shape.label || through(shape.toward) };
		case "polygon":
			return { icon: "polygon", name: t(shape.points.length === 3 ? "Triangle {name}" : "Polygon {name}", { name: shape.points.join("") }), note: "" };
		case "circle":
			return { icon: "circle", name: t("Circle around {name}", { name: shape.center }), note: `r = ${number(shape.radius)} cm` };
		case "arc":
			return { icon: "arc", name: t("Arc around {name}", { name: shape.center }), note: `r = ${number(shape.radius)} cm` };
		case "angle": {
			const measured = degrees(angleSpan(figure, shape).span);
			if (shape.right) {
				return { icon: "right", name: t("Right angle at {name}", { name: shape.vertex }), note: "" };
			}
			const shows = showsOf(shape);
			const note = shows === "size" ? measured : shows === "nothing" ? t("not shown") : `${shape.label} → ${shape.solution ?? measured}`;
			return { icon: "angle", name: t("Angle at {name}", { name: shape.vertex }), note };
		}
		case "text":
			return { icon: "text", name: t("Free text"), note: shape.text };
		case "axes":
			return shape.numberLine
				? { icon: "axes", name: t("Number line"), note: shape.x.range.map(value => axisNumber(shape.x, value)).join(" … ") }
				: { icon: "axes", name: t("Coordinate system"), note: `x ${shape.x.range.map(number).join(" … ")}, y ${shape.y.range.map(number).join(" … ")}` };
		case "tick":
			return { icon: "axes", name: t("Tick at {axis} = {value}", { axis: shape.axis, value: number(shape.value) }), note: shape.label ?? "" };
		case "graph":
			return { icon: "graph", name: `y = ${shape.formula}`, note: "" };
		case "chart":
			return { icon: "graph", name: t(chartNames[shape.type]), note: shape.sets.join(" ") };
		case "data":
			return { icon: "text", name: shape.label, note: shape.value };
		case "solid":
		case "net": {
			const names = { cube: "Cube", cuboid: "Cuboid", cylinder: "Cylinder", prism: "Triangular prism", pyramid: "Square pyramid" };
			const name = shape.kind === "net" ? (shape.solid === "cube" ? "Net of a cube" : "Net of a cuboid") : names[shape.solid];
			return { icon: shape.kind, name: t(name), note: `${shape.sizes.map(number).join(" | ")} cm` };
		}
		case "vector":
			return { icon: "vector", name: t("Vector from {name}", { name: shape.from }), note: shape.label };
		case "image": {
			const name = { reflect: "Mirror image of {name}", rotate: "Rotation of {name}", translate: "Translation of {name}" }[shape.transform];
			return { icon: shape.transform, name: t(name, { name: shape.of.join("") }), note: "" };
		}
	}
}

const chartNames: Record<ChartType, string> = {
	barchart: "Bar chart",
	piechart: "Pie chart",
	linechart: "Line chart",
	boxplot: "Box plot",
	histogram: "Histogram",
	tree: "Tree diagram",
	venn: "Venn diagram",
};

const minSize = 20;
const maxSize = 300;
const sizeStep = 10;

const snapSize = (percent: number) => Math.min(maxSize, Math.max(minSize, Math.round(percent / sizeStep) * sizeStep));

/** The source with its `size` line set to the percentage, or without one at 100 %. */
function withSize(source: string, percent: number) {
	const rest = removeLines(source, source.split("\n").flatMap((line, index) => /^size\b/.test(line.trim()) ? [index] : []));
	return percent === 100 ? rest : [`size ${percent}%`, ...rest ? [rest] : []].join("\n");
}

/** Draws the figure, or what is wrong with its text, which only the editor shows. */
function showFigure(drawing: HTMLElement, errors: HTMLElement, figure: FigureModel, options: Parameters<typeof renderFigure>[1]) {
	drawing.innerHTML = renderFigure(figure, options);
	drawing.dataset.empty = t("Empty figure");
	errors.replaceChildren(...figure.errors.map(error => element("li", "", t("Line {line}: {message}", error))));
}

/**
 * Converts pointer positions on the drawing to cm with y pointing up, to 0.1 cm. Taken once per drag,
 * because the drawing grows as a point is dragged outwards.
 */
function pointerScale(drawing: HTMLElement) {
	const matrix = drawing.querySelector("svg")?.getScreenCTM()?.inverse();
	return matrix && ((event: { clientX: number; clientY: number }) => {
		const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
		return { x: round(p.x), y: round(-p.y) };
	});
}

export const Figure = Node.create({
	name: "figure",
	group: "block",
	atom: true,
	addAttributes() {
		return { source: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "div.figure", getAttrs: element => ({ source: element.dataset.source ?? "" }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "figure", "data-source": node.attrs.source }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => figureView(node.attrs.source, getPos, editor);
	},
});

/**
 * Draws a figure in the document and, while it is selected, a toolbar above it. Its parts are changed in a
 * large dialog, which takes the toolbar and the drawing along while it is open.
 */
function figureView(initial: string, getPos: () => number | undefined, editor: Editor) {
	const dom = element("div", "figure");
	const bar = dom.appendChild(element("div", "figure-tools"));
	bar.contentEditable = "false";
	bar.setAttribute("role", "toolbar");
	const drawing = dom.appendChild(element("div", "figure-canvas"));
	const hint = dom.appendChild(element("p", "figure-hint"));
	hint.contentEditable = "false";
	const errors = dom.appendChild(element("ul", "figure-errors"));
	errors.contentEditable = "false";
	const dialog = element("dialog", "figure-dialog");
	dialog.setAttribute("aria-label", t("Edit figure"));
	const dialogHead = dialog.appendChild(element("div", "figure-dialog-head"));
	const stage = element("div", "figure-stage");
	const pane = element("section", "figure-pane details");
	pane.setAttribute("aria-label", t("Figure"));
	dialog.appendChild(element("div", "figure-dialog-body")).append(stage, pane);

	let source = initial;
	let tool: Tool = "select";
	let selected: number | undefined;
	let pending: string[] = [];
	let view: "parts" | "text" = "parts";
	let zoom = 1;

	const toolButtons = tools.map(({ tool: name, label, icon: symbol }) => {
		const created = bar.appendChild(button("figure-tool", t(label), () => {
			tool = name;
			pending = [];
			render();
		}));
		created.append(icon(symbol));
		return created;
	});
	bar.appendChild(button("figure-tool figure-enlarge", t("Edit larger"), () => openDialog())).append(icon("enlarge"));
	const sizeLabel = bar.appendChild(element("label", "figure-size", `${t("Size")} `));
	const sizeInput = sizeLabel.appendChild(element("input", "image-height"));
	sizeInput.type = "number";
	sizeInput.min = String(minSize);
	sizeInput.max = String(maxSize);
	sizeInput.step = String(sizeStep);
	sizeInput.setAttribute("aria-label", t("Size (%)"));
	sizeLabel.append(" %");
	sizeInput.addEventListener("change", () => commit(withSize(source, snapSize(Number(sizeInput.value) || 100))));
	const resize = element("span", "image-resize");
	resize.title = t("Drag to resize");
	resize.addEventListener("pointerdown", down => {
		down.stopPropagation();
		const svg = drawing.querySelector("svg");
		if (!svg?.getBoundingClientRect().height) {
			return;
		}
		down.preventDefault();
		const { top, height } = svg.getBoundingClientRect();
		const start = parseFigure(source).size;
		let percent = Math.round(start * 100);
		trackPointer(event => {
			percent = snapSize(start * 100 * (event.clientY - top) / height);
			render(withSize(source, percent));
		}, () => commit(withSize(source, percent)));
	});
	const done = button("figure-done", t("Done"), () => closeDialog());
	done.textContent = t("Done");
	dialogHead.append(element("h2", "", t("Edit figure")));

	/** Stores the source and keeps the figure selected, so its toolbar and pane stay open. */
	const commit = (next: string) => {
		source = next;
		const pos = getPos();
		if (pos !== undefined) {
			const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...editor.state.doc.nodeAt(pos)?.attrs, source });
			editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
		}
		render();
	};

	const render = (shown = source) => {
		const figure = parseFigure(shown);
		if (selected !== undefined && selected >= shown.split("\n").length) {
			selected = undefined;
		}
		showFigure(drawing, errors, figure, { handles: true, selected, margin: tool === "select" ? 0 : 1 });
		if (drawing.querySelector("svg")) {
			drawing.append(resize);
		}
		sizeInput.value = String(Math.round(figure.size * 100));
		const svg = drawing.querySelector("svg");
		if (svg && zoom !== 1) {
			svg.style.width = `calc(${svg.getAttribute("width")} * ${zoom})`;
		}
		dom.dataset.tool = tool;
		dialog.dataset.tool = tool;
		toolButtons.forEach((created, index) => created.setAttribute("aria-pressed", String(tools[index].tool === tool)));
		const steps = hints[tool];
		hint.replaceChildren(t(steps[Math.min(pending.length, steps.length - 1)]));
		if (tool !== "select") {
			hint.append(" ", element("kbd", "", "Esc"));
		}
		if (pane.isConnected && shown === source) {
			showPane(figure);
		}
	};

	const showPane = (figure: FigureModel) => {
		const head = element("div", "figure-pane-head");
		head.append(element("h2", "", t("Figure")), choice("", "figure-view", [["parts", t("Parts")], ["text", t("As text")]], view, chosen => {
			view = chosen;
			render();
		}));
		pane.replaceChildren(head, ...view === "parts" ? partsView(figure) : textView(figure));
	};

	const textView = (figure: FigureModel) => {
		const label = element("label", "figure-source", t("Figure as text"));
		const input = label.appendChild(element("textarea"));
		input.value = source;
		input.rows = Math.min(20, Math.max(8, source.split("\n").length + 2));
		input.spellcheck = false;
		const problems = element("ul", "figure-errors");
		const showProblems = (shown: FigureModel) => problems.replaceChildren(...shown.errors.map(error => element("li", "", t("Line {line}: {message}", error))));
		showProblems(figure);
		input.addEventListener("input", () => {
			render(input.value);
			showProblems(parseFigure(input.value));
		});
		input.addEventListener("change", () => {
			if (input.value !== source) {
				selected = undefined;
				commit(input.value);
			}
		});
		const [syntax, help] = textHelp(input);
		return [label, syntax, problems, element("p", "hint", t("One element per line, in cm.")), help];
	};

	const partsView = (figure: FigureModel) => {
		const groups: { title: string; items: { line: number; icon: string; name: string; note: string; hidden?: boolean; solutionOnly: boolean }[] }[] = [
			{ title: t("Points"), items: [...figure.points].map(([name, point]) => {
				const { x, y } = inUnits(figure, point);
				return { line: point.line, icon: "point", name: t("Point {name}", { name }), note: `(${number(x)} | ${number(y)})`, hidden: point.hidden, solutionOnly: point.solutionOnly };
			}) },
			{ title: t("Lines and shapes"), items: [] },
			{ title: t("Angles"), items: [] },
			{ title: t("Texts"), items: [] },
			{ title: t("Functions"), items: [] },
			{ title: t("Charts"), items: [] },
		];
		for (const shape of figure.shapes) {
			const group = shape.kind === "angle" ? 2 : shape.kind === "text" ? 3 : shape.kind === "axes" || shape.kind === "graph" || shape.kind === "tick" ? 4 : shape.kind === "chart" || shape.kind === "data" ? 5 : 1;
			groups[group].items.push({ line: shape.line, solutionOnly: shape.solutionOnly, ...describe(figure, shape) });
		}
		const parts = element("div", "figure-parts");
		for (const group of groups.filter(candidate => candidate.items.length > 0)) {
			parts.append(element("h3", "", group.title));
			const list = parts.appendChild(element("ul"));
			for (const item of group.items.sort((a, b) => a.line - b.line)) {
				const row = list.appendChild(element("li"));
				const choose = row.appendChild(button("figure-part", item.name, () => {
					selected = item.line;
					render();
				}));
				choose.setAttribute("aria-pressed", String(item.line === selected));
				choose.append(icon(item.icon), element("span", "", item.name));
				if (item.hidden) {
					const hidden = icon("hidden");
					hidden.setAttribute("aria-label", t("Hidden"));
					choose.append(hidden);
				}
				choose.append(element("small", "", item.solutionOnly ? t("only in the solution") : item.note));
			}
		}
		if (parts.childElementCount === 0) {
			parts.append(element("p", "hint", t("Draw with the tools above the figure.")));
		}
		const grid = choice(t("Background"), "figure-grid", [["", t("None")], ["squares", t("Squares")], ["mm", t("Millimetre paper")]], figure.grid ?? "", chosen => {
			const gridLines = source.split("\n").flatMap((line, index) => /^grid\b/.test(line.trim()) ? [index] : []);
			const rest = removeLines(source, gridLines);
			commit(chosen ? [chosen === "mm" ? "grid mm" : "grid", ...rest ? [rest] : []].join("\n") : rest);
		});
		return [parts, grid, inspector(figure)];
	};

	const inspector = (figure: FigureModel) => {
		const box = element("div", "figure-inspector");
		if (selected === undefined) {
			box.hidden = true;
			return box;
		}
		const line = selected;
		const change = (edit: (tokens: string[]) => string[]) => commit(editLine(source, line, edit));
		const point = [...figure.points].find(([, candidate]) => candidate.line === line);
		const shape = figure.shapes.find(candidate => candidate.line === line);
		if (!point && !shape) {
			box.hidden = true;
			return box;
		}
		const head = box.appendChild(element("div", "figure-inspector-head"));
		head.append(element("h3", "", point ? t("Point {name}", { name: point[0] }) : describe(figure, shape!).name));
		head.append(button("figure-remove", t("Delete"), () => {
			selected = undefined;
			pending = [];
			commit(removeLines(source, linesOf(figure, line)));
		}));
		head.lastElementChild!.append(icon("delete"));
		if (point) {
			const [name, { hidden, label, value: below }] = point;
			const { x, y } = inUnits(figure, point[1]);
			const pair = box.appendChild(element("div", "pair"));
			pair.append(
				field("x", figure.time ? clock(x) : String(x), value => commit(movePoint(source, name, valueOf(value) || 0, y, figure.time)), figure.time ? {} : { type: "number" }),
				field("y", String(y), value => commit(movePoint(source, name, x, Number(value) || 0, figure.time)), { type: "number" }),
			);
			const toggle = button("figure-remove", t("Hidden: helper point, not drawn"), () => change(tokens => hidden ? tokens.filter(token => token !== "hidden") : [...tokens, "hidden"]));
			toggle.setAttribute("aria-pressed", String(hidden));
			toggle.append(icon(hidden ? "hidden" : "visible"));
			head.insertBefore(toggle, head.lastElementChild);
			if (!hidden) {
				box.append(field(t("Text below the point"), below ?? "", value => change(tokens => withOption(tokens, "value", value || undefined))));
				const position = box.appendChild(element("label", "", t("Position of the name")));
				const select = position.appendChild(element("select"));
				for (const [value, text] of [["", t("Automatic")], ["above", t("Above")], ["below", t("Below")], ["left", t("Left")], ["right", t("Right")], ["above-left", t("Above left")], ["above-right", t("Above right")], ["below-left", t("Below left")], ["below-right", t("Below right")]]) {
					select.append(Object.assign(element("option", "", text), { value, selected: value === (label ?? "") }));
				}
				select.addEventListener("change", () => change(tokens => withOption(tokens, "label", select.value || undefined)));
			}
		} else if (shape?.kind === "segment" || shape?.kind === "ray" || shape?.kind === "line" || shape?.kind === "vector") {
			if (shape.kind === "segment") {
				const from = figure.points.get(shape.from)!;
				const to = figure.points.get(shape.to)!;
				box.append(field(t("Length in cm"), String(round(Math.hypot(to.x - from.x, to.y - from.y))), value => Number(value) > 0 && commit(stretchSegment(source, figure, line, Number(value))), { type: "number" }));
			} else if (shape.kind !== "vector" && "degrees" in shape.toward) {
				const { degrees } = shape.toward;
				const pair = box.appendChild(element("div", "pair"));
				pair.append(
					field(t("Direction in degrees"), String(degrees), value => commit(turnRay(source, figure, line, round(Number(value) || 0), shape.length)), { type: "number" }),
					field(t("Length in cm"), String(shape.length), value => commit(turnRay(source, figure, line, degrees, Math.max(0.5, round(Number(value) || 0)))), { type: "number" }),
				);
			}
			box.append(field(t("Label"), shape.label, value => change(tokens => withQuoted(tokens, value || undefined))));
			if (shape.kind !== "vector" && shape.labelOffset) {
				box.append(button("", t("Place the label automatically"), () => change(tokens => withOption(tokens, "label-offset", undefined))));
				box.lastElementChild!.textContent = t("Place the label automatically");
			}
			if (shape.kind === "segment") {
				box.append(endsChoice(shape.ends ?? "", ends => change(tokens => withOption(tokens, "ends", ends || undefined))));
			}
		} else if (shape?.kind === "circle" || shape?.kind === "arc") {
			box.append(field(t("Radius in centimetres"), String(shape.radius), value => change(tokens => tokens.map((token, index) => index === 2 && Number(value) > 0 ? String(round(Number(value))) : token)), { type: "number" }));
		} else if (shape?.kind === "text") {
			box.append(field(t("Free text"), shape.text, value => change(tokens => withQuoted(tokens, value))));
		} else if (shape?.kind === "axes") {
			for (const axis of shape.numberLine ? ["x" as const] : ["x" as const, "y" as const]) {
				const { range: [from, to], unit, name, numbersOnlyInSolution, time } = shape[axis];
				const written = (value: number) => time ? axisNumber(shape[axis], value) : String(value);
				const range = (low: number, high: number) => low < high && change(tokens => withOption(tokens, axis, `${written(low)}..${written(high)}`));
				const pair = box.appendChild(element("div", "pair"));
				const kind = time ? {} : { type: "number" };
				pair.append(
					field(t("{axis} from", { axis }), written(from), value => range(valueOf(value) || 0, to), kind),
					field(t("{axis} to", { axis }), written(to), value => range(from, valueOf(value) || 0), kind),
				);
				box.append(
					field(time ? t("Centimetres per hour on {axis}", { axis }) : t("Centimetres per unit on {axis}", { axis }), String(unit), value => Number(value) > 0 && change(tokens => withOption(tokens, `${axis}unit`, Number(value) === (time ? timeUnit : 1) ? undefined : String(Number(value)))), { type: "number" }),
					field(t("Name of the {axis} axis", { axis }), name, value => change(tokens => withOption(tokens, `${axis}name`, value.trim() !== (shape.numberLine ? "" : axis) ? value.trim() : undefined))),
					checkbox(t("Numbers on {axis} only in the solution", { axis }), numbersOnlyInSolution, on => change(tokens => withOption(tokens, `${axis}numbers`, on ? "solution" : undefined))),
				);
			}
		} else if (shape?.kind === "tick") {
			const axis = shape.axes[shape.axis];
			box.append(
				field(t("At"), axis.time ? axisNumber(axis, shape.value) : String(shape.value), value => Number.isFinite(valueOf(value)) && value !== "" && change(tokens => tokens.map((token, index) => index === 1 ? (axis.time ? value.trim() : String(Number(value))) : token)), axis.time ? {} : { type: "number" }),
				field(t("Label"), shape.label ?? "", value => change(tokens => withQuoted(tokens, value || undefined)), { placeholder: axisNumber(axis, shape.value) }),
			);
		} else if (shape?.kind === "graph") {
			const options = (tokens: string[]) => tokens.filter(token => token === "solution" || token.startsWith("color=") || token.startsWith("style="));
			box.append(field("y =", shape.formula, value => change(tokens => ["graph", "y", "=", value.trim(), ...options(tokens)])));
		} else if (shape?.kind === "angle") {
			const measured = degrees(angleSpan(figure, shape).span);
			const { from, to } = shape;
			if (!shape.right) {
				const shows = showsOf(shape);
				box.append(choice(t("Shows on the worksheet"), "figure-shows", [["size", t("Size")], ["ask", "?"], ["text", t("Label")], ["nothing", t("Nothing")]], shows, chosen => change(tokens => {
					const label = { size: undefined, ask: "?", text: shape.label && shape.label !== "?" ? shape.label : "α", nothing: "" }[chosen];
					return withOption(withQuoted(tokens, label), "solution", chosen === "ask" || chosen === "text" ? shape.solution : undefined);
				})));
				if (shows === "text") {
					box.append(field(t("Text of the label"), shape.label ?? "", value => change(tokens => withQuoted(tokens, value || undefined))));
				}
				if (shows === "ask" || shows === "text") {
					box.append(field(t("In the solution"), shape.solution ?? "", value => change(tokens => withOption(tokens, "solution", value || undefined)), { placeholder: measured }));
				}
			}
			box.append(element("p", "hint", t("Measured: {size}", { size: measured })));
			box.append(checkbox(t("Right angle"), shape.right, on => {
				if (shape.corner && !on && "point" in from && "point" in to) {
					change(() => ["angle", from.point, shape.vertex, to.point]);
				} else {
					change(tokens => [on ? "right-angle" : "angle", ...tokens.slice(1)]);
				}
			}));
		}
		if (!point?.[1].hidden) {
			box.append(checkbox(t("Only in the solution"), (point?.[1] ?? shape!).solutionOnly, on => change(tokens => on ? [...tokens, "solution"] : tokens.filter(token => token !== "solution"))));
		}
		if (shape?.kind === "ray") {
			box.append(checkbox(t("No dot at the start"), shape.ends === "none", checked => change(tokens => withOption(tokens, "ends", checked ? "none" : undefined))));
		}
		if (shape) {
			box.append(colorChoice(t("Color"), "figure-color", shape.color, color => change(tokens => withOption(tokens, "color", color))));
		}
		if (shape && ["segment", "ray", "line", "polygon", "circle", "arc", "graph", "vector", "image"].includes(shape.kind)) {
			box.append(choice(t("Line"), "figure-style", [["", t("Solid")], ["dashed", t("Dashed")], ["dotted", t("Dotted")]], shape.style ?? "", style => change(tokens => withOption(tokens, "style", style || undefined))));
		}
		if (shape?.kind === "polygon" || shape?.kind === "circle" || shape?.kind === "image") {
			box.append(colorChoice(t("Fill"), "figure-fill", shape.fill, fill => change(tokens => withOption(tokens, "fill", fill))));
		}
		return box;
	};

	const nearestPoint = (figure: FigureModel, p: { x: number; y: number }) =>
		[...figure.points].find(([, candidate]) => Math.hypot(candidate.x - p.x, candidate.y - p.y) < 0.3)?.[0];

	/** Adds what the clicks of the drawing tool make, creating points where none is near. */
	const draw = async (p: { x: number; y: number }, anchor: DOMRect) => {
		let next = source;
		let figure = parseFigure(next);
		const near = nearestPoint(figure, p);
		const take = () => {
			if (near) {
				return near;
			}
			const name = nextPointName(figure);
			const { x, y } = inUnits(figure, p);
			next = addLines(next, `${name} = (${x}, ${y})`);
			figure = parseFigure(next);
			return name;
		};
		const add = (line: string) => {
			next = addLines(next, line);
			selected = next.split("\n").length - 1;
			pending = [];
		};
		switch (tool) {
			case "point":
				if (!near) {
					take();
					selected = next.split("\n").length - 1;
				}
				break;
			case "segment": {
				const name = take();
				if (pending.length === 0) {
					pending = [name];
				} else if (name !== pending[0]) {
					add(`segment ${pending[0]} ${name}`);
				}
				break;
			}
			case "polygon": {
				const name = take();
				if (pending.length >= 3 && name === pending[0]) {
					add(`${pending.length === 3 ? "triangle" : "polygon"} ${pending.join(" ")}`);
				} else if (!pending.includes(name)) {
					pending.push(name);
				}
				break;
			}
			case "circle": {
				if (pending.length === 0) {
					pending = [take()];
					break;
				}
				const centre = figure.points.get(pending[0])!;
				const radius = round(Math.hypot(p.x - centre.x, p.y - centre.y));
				if (radius > 0) {
					add(`circle ${pending[0]} ${radius}`);
				}
				break;
			}
			case "ray":
			case "line": {
				if (pending.length === 0) {
					pending = [take()];
					break;
				}
				const start = figure.points.get(pending[0])!;
				const length = round(Math.hypot(p.x - start.x, p.y - start.y));
				if (near && near !== pending[0]) {
					add(`${tool} ${pending[0]} ${near}`);
				} else if (length > 0) {
					add(`${tool} ${pending[0]} ${Math.round(directionOf(start, p))}°${length === 3 ? "" : ` length=${length}`}`);
				}
				break;
			}
			case "angle": {
				const line = angleAt(figure, p);
				if (line) {
					add(line);
				}
				break;
			}
			case "text": {
				const text = await editValue(editor, anchor, { label: t("Free text"), value: "" });
				if (text) {
					const { x, y } = inUnits(figure, p);
					add(`text (${x}, ${y}) "${text.replace(/"/g, "'")}"`);
				}
				break;
			}
		}
		if (next !== source) {
			commit(next);
		} else {
			render();
		}
	};

	const choose = (line: number) => {
		selected = line;
		if (dialog.open) {
			render();
		} else {
			openDialog();
		}
	};

	/** Moves the label of a segment, ray or line away from where it is placed automatically, or chooses its element when it is only clicked. */
	const dragLabel = (label: SVGElement, toCm: (event: PointerEvent) => { x: number; y: number }, grabbed: { x: number; y: number }) => {
		const original = source;
		const line = Number(label.dataset.line);
		const figure = parseFigure(original);
		const shape = figure.shapes.find(candidate => candidate.line === line);
		if (shape?.kind !== "segment" && shape?.kind !== "ray" && shape?.kind !== "line") {
			return;
		}
		const [a, b] = labelledStretch(figure, shape);
		const [x, y] = (label.getAttribute("x") !== null
			? [label.getAttribute("x"), label.getAttribute("y")]
			: /translate\((\S+) (\S+)\)/.exec(label.getAttribute("transform") ?? "")!.slice(1)).map(Number);
		const start = { x: x - (a.x + b.x) / 2, y: -y - (a.y + b.y) / 2 };
		const move = (event: PointerEvent) => {
			const at = toCm(event);
			if (at.x !== grabbed.x || at.y !== grabbed.y) {
				source = editLine(original, line, tokens => withOption(tokens, "label-offset", `${round(start.x + at.x - grabbed.x)},${round(start.y + at.y - grabbed.y)}`));
				render();
			}
		};
		trackPointer(move, () => {
			if (source !== original) {
				selected = line;
				commit(source);
			} else {
				choose(line);
			}
		});
	};

	drawing.addEventListener("pointerdown", down => {
		const target = down.target as Element;
		const toCm = pointerScale(drawing);
		if (!toCm) {
			return;
		}
		if (tool !== "select") {
			down.preventDefault();
			const at = toCm(down);
			const anchor = new DOMRect(down.clientX, down.clientY, 0, 0);
			if (tool === "text") {
				/** Asks for the text only at the click after the release, since the release would otherwise light-dismiss the popover at once. */
				window.addEventListener("click", () => void draw(at, anchor), { once: true });
			} else {
				void draw(at, anchor);
			}
			return;
		}
		const handle = target.closest<SVGElement>(".figure-handle");
		const label = target.closest<SVGElement>("[data-movable]");		if (label) {
			down.preventDefault();
			dragLabel(label, toCm, toCm(down));
			return;
		}
		if (!handle) {
			const part = target.closest<SVGElement>("[data-line]");
			if (part) {
				choose(Number(part.dataset.line));
			}
			return;
		}
		down.preventDefault();
		const original = source;
		const figure = parseFigure(original);
		const name = handle.dataset.point;
		const start = name ? figure.points.get(name) : undefined;
		const rayLine = handle.dataset.line !== undefined ? Number(handle.dataset.line) : undefined;
		const ray = figure.shapes.find(shape => shape.line === rayLine);
		const grabbed = toCm(down);
		const move = (event: PointerEvent) => {
			const at = toCm(event);
			if (start && name) {
				const moved = inUnits(figure, { x: start.x + at.x - grabbed.x, y: start.y + at.y - grabbed.y });
				source = movePoint(original, name, moved.x, moved.y, figure.time);
			} else if (ray && (ray.kind === "ray" || ray.kind === "line")) {
				const from = figure.points.get(ray.from)!;
				source = turnRay(original, figure, ray.line, Math.round(directionOf(from, at)), Math.max(0.5, round(Math.hypot(at.x - from.x, at.y - from.y))));
			}
			render();
		};
		trackPointer(move, () => {
			if (source !== original) {
				commit(source);
			} else {
				selected = start ? start.line : rayLine;
				render();
			}
		});
	});

	/** Escape puts the drawing tool away before the editor gets to deselect the figure. */
	const escape = (event: KeyboardEvent) => {
		if (event.key === "Escape" && (tool !== "select" || pending.length > 0)) {
			event.preventDefault();
			event.stopPropagation();
			tool = "select";
			pending = [];
			render();
		}
	};

	/** Opens the dialog at the largest size up to four times that fits the figure, kept while it is open so dragging stays under the pointer. */
	const openDialog = () => {
		if (dialog.open) {
			return;
		}
		document.body.append(dialog);
		dialogHead.append(bar, done);
		stage.append(drawing, hint, errors);
		dialog.showModal();
		zoom = 1;
		render();
		const shown = drawing.querySelector("svg")?.getBoundingClientRect();
		const room = stage.getBoundingClientRect();
		const fit = shown ? Math.min(4, (room.width - 96) / shown.width, (room.height - 140) / shown.height) : 1;
		zoom = fit > 1 ? fit : 1;
		render();
	};

	const closeDialog = () => {
		if (!dialog.open) {
			return;
		}
		dialog.close();
		dialog.remove();
		dom.append(bar, drawing, hint, errors);
		zoom = 1;
		view = "parts";
		render();
	};

	dialog.addEventListener("cancel", event => {
		event.preventDefault();
		closeDialog();
	});
	dialog.addEventListener("keydown", event => {
		const target = event.target as Element;
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !target.closest("input, textarea")) {
			event.preventDefault();
			if (event.shiftKey) {
				editor.commands.redo();
			} else {
				editor.commands.undo();
			}
		}
	});

	const reset = () => {
		window.removeEventListener("keydown", escape, true);
		tool = "select";
		pending = [];
		selected = undefined;
		render();
	};

	render();
	return {
		dom,
		update: (updated: { type: { name: string }; attrs: Record<string, unknown> }) => {
			if (updated.type.name !== "figure") {
				return false;
			}
			if (updated.attrs.source !== source) {
				source = String(updated.attrs.source);
				render();
			}
			return true;
		},
		selectNode: () => {
			dom.classList.add("ProseMirror-selectednode");
			window.addEventListener("keydown", escape, true);
		},
		/** Puts the tool away only once the figure stays deselected, because storing a change selects it anew. */
		deselectNode: () => {
			dom.classList.remove("ProseMirror-selectednode");
			setTimeout(() => {
				if (!dom.classList.contains("ProseMirror-selectednode") && !dialog.open && !dom.contains(document.activeElement)) {
					reset();
				}
			});
		},
		destroy: () => {
			closeDialog();
			window.removeEventListener("keydown", escape, true);
		},
		stopEvent: (event: Event) => {
			const target = event.target as Element;
			return bar.contains(target) || target === resize || !!target.closest?.(".figure-handle") || (tool !== "select" && drawing.contains(target));
		},
		ignoreMutation: () => true,
	};
}
