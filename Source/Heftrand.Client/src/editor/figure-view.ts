import { Node, type Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { language, t } from "../i18n";
import { addLines, angleAt, angleSpan, directionOf, editLine, linesOf, movePoint, nextPointName, parseFigure, removeLines, renderFigure, turnRay, withOption, withQuoted, type Figure as FigureModel } from "./figure";
import { editText, editValue } from "./popover";

type Tool = "select" | "point" | "segment" | "ray" | "line" | "polygon" | "circle" | "angle" | "text";

const tools: { tool: Tool; label: string }[] = [
	{ tool: "select", label: "Select" },
	{ tool: "point", label: "Point" },
	{ tool: "segment", label: "Segment" },
	{ tool: "ray", label: "Ray" },
	{ tool: "line", label: "Straight line" },
	{ tool: "polygon", label: "Polygon" },
	{ tool: "circle", label: "Circle" },
	{ tool: "angle", label: "Angle" },
	{ tool: "text", label: "Free text" },
];

/** What to click next, by tool and by how many points were clicked already. */
const hints: Record<Tool, string[]> = {
	select: ["Drag points and ray ends. Click a part to change it."],
	point: ["Click where the point goes."],
	segment: ["Click the start of the segment.", "Click the end of the segment."],
	ray: ["Click the start of the ray.", "Click where the ray points."],
	line: ["Click a point of the line.", "Click where the line runs."],
	polygon: ["Click the corners, then the first one again."],
	circle: ["Click the centre.", "Click a point on the circle."],
	angle: ["Click inside an angle to mark it."],
	text: ["Click where the text goes."],
};

const kinds: Record<string, string> = {
	segment: "Segment", ray: "Ray", line: "Straight line", triangle: "Triangle", polygon: "Polygon",
	circle: "Circle", angle: "Angle", "right-angle": "Right angle", text: "Free text", grid: "Grid",
};

const round = (value: number) => Math.round(value * 10) / 10;

/** One line of the source in words for the list of parts, or nothing for empty lines and comments. */
function describe(text: string): string | undefined {
	const [first, ...rest] = text.trim().split(/\s+/);
	if (!first || first.startsWith("//")) {
		return undefined;
	}
	if (rest[0] === "=") {
		return `${t("Point")} ${first} ${rest.slice(1).join(" ")}`;
	}
	return kinds[first] ? `${t(kinds[first])} ${rest.join(" ")}`.trim() : text.trim();
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
	const created = document.createElement(tag);
	created.className = className;
	created.textContent = text;
	return created;
}

function field(label: string, value: string, change: (value: string) => void, options: { type?: string; placeholder?: string } = {}) {
	const wrapper = element("label", "", label);
	const input = wrapper.appendChild(element("input"));
	input.type = options.type ?? "text";
	input.step = "0.1";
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

function figureView(initial: string, getPos: () => number | undefined, editor: Editor) {
	const dom = element("div", "figure");
	const bar = dom.appendChild(element("div", "figure-tools"));
	bar.contentEditable = "false";
	const hint = dom.appendChild(element("p", "figure-hint"));
	hint.contentEditable = "false";
	const drawing = dom.appendChild(element("div", "figure-canvas"));
	const errors = dom.appendChild(element("ul", "figure-errors"));
	errors.contentEditable = "false";
	const panel = dom.appendChild(element("div", "figure-panel"));
	panel.contentEditable = "false";

	let source = initial;
	let tool: Tool = "select";
	let selected: number | undefined;
	let pending: string[] = [];

	const toolButtons = tools.map(({ tool: name, label }) => {
		const button = bar.appendChild(element("button", "", t(label)));
		button.type = "button";
		button.addEventListener("click", () => {
			tool = name;
			pending = [];
			render();
		});
		return button;
	});
	const grid = bar.appendChild(element("button", "", t("Grid")));
	grid.type = "button";
	grid.addEventListener("click", () => {
		const lines = source.split("\n");
		const gridLines = lines.flatMap((line, index) => line.trim() === "grid" ? [index] : []);
		commit(gridLines.length ? removeLines(source, gridLines) : ["grid", ...source ? [source] : []].join("\n"));
	});
	const edit = bar.appendChild(element("button", "figure-as-text", t("Edit as text")));
	edit.type = "button";
	edit.addEventListener("click", async () => {
		const preview = element("ul", "figure-errors");
		const text = await editText(editor, edit.getBoundingClientRect(), {
			label: t("Figure as text"),
			value: source,
			hint: t("One element per line, in cm. Ctrl+Enter applies, Esc cancels."),
			preview: (box, value) => {
				box.className = "value-preview figure";
				const canvas = element("div");
				showFigure(canvas, preview, parseFigure(value), {});
				box.replaceChildren(canvas, preview);
			},
		});
		if (text !== null && text !== source) {
			selected = undefined;
			commit(text);
		}
	});
	for (const button of bar.querySelectorAll("button")) {
		button.addEventListener("mousedown", event => event.preventDefault());
	}

	/** Stores the source and keeps the figure selected, so its toolbar and parts stay open. */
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
		dom.dataset.tool = tool;
		toolButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(tools[index].tool === tool)));
		grid.setAttribute("aria-pressed", String(figure.grid));
		const steps = hints[tool];
		hint.textContent = t(steps[Math.min(pending.length, steps.length - 1)]);
		showPanel(figure);
	};

	const showPanel = (figure: FigureModel) => {
		const list = element("ol", "figure-parts");
		source.split("\n").forEach((text, index) => {
			const words = describe(text);
			if (words === undefined) {
				return;
			}
			const item = list.appendChild(element("li"));
			item.classList.toggle("selected", index === selected);
			const choose = item.appendChild(element("button", "figure-part", words));
			choose.type = "button";
			choose.addEventListener("click", () => {
				selected = index;
				render();
			});
			const remove = item.appendChild(element("button", "figure-remove", "×"));
			remove.type = "button";
			remove.title = t("Delete");
			remove.addEventListener("click", () => {
				selected = undefined;
				pending = [];
				commit(removeLines(source, linesOf(figure, index)));
			});
		});
		panel.replaceChildren(list, details(figure));
	};

	const details = (figure: FigureModel) => {
		const box = element("div", "figure-details");
		if (selected === undefined) {
			return box;
		}
		const line = selected;
		const change = (edit: (tokens: string[]) => string[]) => commit(editLine(source, line, edit));
		const point = [...figure.points].find(([, candidate]) => candidate.line === line);
		const shape = figure.shapes.find(candidate => candidate.line === line);
		if (point) {
			const [name, { x, y, hidden }] = point;
			box.append(
				field("x", String(x), value => commit(movePoint(source, name, Number(value) || 0, y)), { type: "number" }),
				field("y", String(y), value => commit(movePoint(source, name, x, Number(value) || 0)), { type: "number" }),
				checkbox(t("Hidden"), hidden, on => change(tokens => on ? [...tokens, "hidden"] : tokens.filter(token => token !== "hidden"))),
			);
		} else if (shape?.kind === "segment") {
			box.append(field(t("Label"), shape.label, value => change(tokens => withQuoted(tokens, value || undefined))));
		} else if (shape?.kind === "circle") {
			box.append(field(t("Radius in centimetres"), String(shape.radius), value => change(tokens => tokens.map((token, index) => index === 2 && Number(value) > 0 ? String(round(Number(value))) : token)), { type: "number" }));
		} else if (shape?.kind === "text") {
			box.append(field(t("Free text"), shape.text, value => change(tokens => withQuoted(tokens, value))));
		} else if (shape?.kind === "angle") {
			const measured = `${(Math.round(angleSpan(figure, shape).span * 10) / 10).toLocaleString(language)}°`;
			box.append(element("p", "figure-measured", t("Measured: {size}", { size: measured })));
			const { from, to } = shape;
			box.append(checkbox(t("Right angle"), shape.right, on => {
				if (shape.corner && !on && "point" in from && "point" in to) {
					change(() => ["angle", from.point, shape.vertex, to.point]);
				} else {
					change(tokens => [on ? "right-angle" : "angle", ...tokens.slice(1)]);
				}
			}));
			if (!shape.right) {
				box.append(
					field(t("On the worksheet"), shape.label ?? "", value => change(tokens => withQuoted(tokens, value || undefined)), { placeholder: measured }),
					field(t("In the solution"), shape.solution ?? "", value => change(tokens => withOption(tokens, "solution", value || undefined)), { placeholder: measured }),
				);
			}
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
			next = addLines(next, `${name} = (${p.x}, ${p.y})`);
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
					add(`text (${p.x}, ${p.y}) "${text.replace(/"/g, "'")}"`);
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

	drawing.addEventListener("pointerdown", down => {
		const target = down.target as Element;
		const toCm = pointerScale(drawing);
		if (!toCm) {
			return;
		}
		if (tool !== "select") {
			down.preventDefault();
			void draw(toCm(down), new DOMRect(down.clientX, down.clientY, 0, 0));
			return;
		}
		const handle = target.closest<SVGElement>(".figure-handle");
		if (!handle) {
			const part = target.closest<SVGElement>("[data-line]");
			if (part) {
				selected = Number(part.dataset.line);
				render();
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
				source = movePoint(original, name, start.x + at.x - grabbed.x, start.y + at.y - grabbed.y);
			} else if (ray && (ray.kind === "ray" || ray.kind === "line")) {
				const from = figure.points.get(ray.from)!;
				source = turnRay(original, figure, ray.line, Math.round(directionOf(from, at)), Math.max(0.5, round(Math.hypot(at.x - from.x, at.y - from.y))));
			}
			render();
		};
		const up = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			if (source !== original) {
				commit(source);
			} else {
				selected = start ? start.line : rayLine;
				render();
			}
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
	});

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
		selectNode: () => dom.classList.add("ProseMirror-selectednode"),
		/** Resets the tools only once the figure stays deselected, because storing a change selects it anew. */
		deselectNode: () => {
			dom.classList.remove("ProseMirror-selectednode");
			setTimeout(() => {
				if (!dom.classList.contains("ProseMirror-selectednode") && !dom.contains(document.activeElement)) {
					tool = "select";
					pending = [];
					selected = undefined;
					render();
				}
			});
		},
		stopEvent: (event: Event) => {
			const target = event.target as Element;
			return bar.contains(target) || panel.contains(target) || !!target.closest?.(".figure-handle") || (tool !== "select" && drawing.contains(target));
		},
		ignoreMutation: () => true,
	};
}
