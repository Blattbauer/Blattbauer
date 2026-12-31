import { Extension, Mark, Node, mergeAttributes, type Command, type Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CellSelection, isInTable, mergeCells, selectedRect, TableMap } from "@tiptap/pm/tables";
import { ReplaceStep } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { Table, TableCell, TableHeader, TableRow, TableView } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import katex from "katex";
import { renderSVG } from "uqr";
import { boxBlocks, columnWidths, defaultPassMark, gradeThresholds, type GradingScale, hintModes, isGradeThresholds, isMatchOrder, isPassMark, lineKinds, maxImageHeight, maxRows, minColumnWidth, minImageHeight, noteColors, qrPlacements, qrSizes, scoreBackgrounds, sheetWidth, solutionBlocks, splitPair, styleKeys, timelineColors } from "../format/markdown";
import { type Language, language, sheetLanguage, t } from "../i18n";
import { ColumnsCleanup, lastPointsLabel, PickedBlocks, rememberPointsLabel } from "./blocks";
import { renderArithmetic } from "./arithmetic";
import { icon, setAttrs, setData, toggleButtons, trackPointer } from "./dom";
import { seededRandom } from "./exercise-generator";
import { imageUrl, pickImageFor } from "./images";
import { Exercises } from "./exercises";
import { Figure } from "./figure-view";
import { katexOptions, visualFormula } from "./math-field";
import { Maths } from "./maths";
import { editValue, editValueAndWidth, type EditOptions } from "./popover";
import { StampCard } from "./stamp-card";

type GetPos = () => number | undefined;

/** Border, background and pattern of a block, shown through data attributes that the style sheet draws. */
const styleAttributes = () => Object.fromEntries(styleKeys.map(key => [key, {
	default: null,
	parseHTML: (element: HTMLElement) => element.dataset[key] ?? null,
	renderHTML: (attributes: Record<string, unknown>) => attributes[key] ? { [`data-${key}`]: attributes[key] } : {},
}]));

const printedDifficulty = new PluginKey<number>("printedDifficulty");

/** Prints only the tasks up to this difficulty, together with the tasks that have none, and counts only their points in the summaries. */
export function printDifficulty(editor: Editor, difficulty: number) {
	editor.view.dispatch(editor.state.tr.setMeta(printedDifficulty, difficulty).setMeta("addToHistory", false));
}

export const Task = Node.create({
	name: "task",
	group: "block",
	content: "taskTitle? (paragraph|box|choice|subtasks|bulletList|timeline|match|note|hint|lines|table|qr|image|figure|arithmetic|maths|exercises|columns|solution)+",
	defining: true,
	addAttributes() {
		return {
			points: { default: 0 },
			label: { default: "" },
			difficulty: {
				default: 0,
				parseHTML: (element: HTMLElement) => Number(element.dataset.difficulty) || 0,
				renderHTML: (attributes: Record<string, unknown>) => attributes.difficulty ? { "data-difficulty": attributes.difficulty } : {},
			},
			restart: {
				default: false,
				parseHTML: (element: HTMLElement) => element.hasAttribute("data-restart"),
				renderHTML: (attributes: Record<string, unknown>) => attributes.restart ? { "data-restart": "" } : {},
			},
			...styleAttributes(),
		};
	},
	parseHTML() {
		return [{ tag: "section.task" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["section", mergeAttributes(HTMLAttributes, { class: "task" }), 0];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("section");
			dom.className = "task";
			const header = document.createElement("div");
			header.className = "task-header";
			header.contentEditable = "false";
			const caption = document.createElement("span");
			caption.className = "task-points-caption";
			caption.textContent = t("Points");
			const score = document.createElement("span");
			score.className = "task-score";
			const points = document.createElement("input");
			points.type = "number";
			points.min = "0";
			points.className = "task-points";
			points.title = t("Points for this task");
			points.addEventListener("change", () => setAttrs(editor, getPos, { points: Math.max(0, Number(points.value) || 0) }));
			const label = document.createElement("input");
			label.className = "task-points-label";
			label.title = t("Text printed after the points, for example P or Pts.");
			label.placeholder = t("Pts.");
			label.addEventListener("change", () => {
				const text = label.value.trim();
				rememberPointsLabel(text);
				setAttrs(editor, getPos, { label: text });
			});
			const printed = document.createElement("span");
			printed.className = "task-points-print";
			header.append(caption, score, " / ", points, label, printed);
			const add = document.createElement("button");
			add.type = "button";
			add.className = "task-points-add";
			add.contentEditable = "false";
			add.textContent = t("Points");
			add.title = t("Give this task points");
			add.addEventListener("click", () => {
				setAttrs(editor, getPos, { points: 1, label: lastPointsLabel() });
				points.focus();
				points.select();
			});
			const stars = document.createElement("span");
			stars.className = "task-difficulty stars";
			stars.contentEditable = "false";
			const contentDOM = document.createElement("div");
			contentDOM.className = "task-body";
			dom.append(stars, add, header, contentDOM);
			const render = (current: PmNode) => {
				points.value = String(current.attrs.points);
				label.value = current.attrs.label;
				printed.textContent = `${current.attrs.points} ${current.attrs.label}`.trim();
				dom.dataset.points = String(current.attrs.points);
				dom.toggleAttribute("data-restart", current.attrs.restart);
				stars.dataset.difficulty = String(current.attrs.difficulty);
				for (const key of styleKeys) {
					setData(dom, key, current.attrs[key]);
				}
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => header.contains(event.target as HTMLElement) || add.contains(event.target as HTMLElement),
				ignoreMutation: mutation => header.contains(mutation.target) || add.contains(mutation.target),
			};
		};
	},
	addProseMirrorPlugins() {
		return [new Plugin({
			key: printedDifficulty,
			state: {
				init: () => 3,
				apply: (tr, difficulty) => tr.getMeta(printedDifficulty) ?? difficulty,
			},
			props: {
				decorations(state) {
					const difficulty = printedDifficulty.getState(state)!;
					const decorations: Decoration[] = [];
					state.doc.descendants((node, position) => {
						if (node.type.name !== "task") {
							return true;
						}
						if (node.attrs.difficulty > difficulty) {
							decorations.push(Decoration.node(position, position + node.nodeSize, { "data-unprinted": "" }));
						}
						return false;
					});
					return DecorationSet.create(state.doc, decorations);
				},
			},
		})];
	},
});

/** The name of a task on the line of its number. It is stored as an attribute of the task's directive, so it holds plain text on one line. */
export const TaskTitle = Node.create({
	name: "taskTitle",
	content: "text*",
	marks: "",
	selectable: false,
	parseHTML() {
		return [{ tag: "div.task-title" }];
	},
	renderHTML() {
		return ["div", { class: "task-title", "data-placeholder": t("Title of the task") }, 0];
	},
	addKeyboardShortcuts() {
		const inTitle = (editor: Editor) => editor.state.selection.empty && editor.state.selection.$from.parent.type.name === this.name;
		const toText = (editor: Editor, tr: Transaction, after: number) =>
			editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(after))).scrollIntoView());
		return {
			/** Enter goes on to the text of the task, because the title is one line. */
			Enter: ({ editor }) => {
				if (!inTitle(editor)) {
					return false;
				}
				toText(editor, editor.state.tr, editor.state.selection.$from.after());
				return true;
			},
			/** Backspace in an empty title removes it; at the start of a title it joins nothing, as the title stays the first line of its task. */
			Backspace: ({ editor }) => {
				const { $from } = editor.state.selection;
				if (inTitle(editor) && $from.parentOffset === 0) {
					if ($from.parent.content.size === 0) {
						toText(editor, editor.state.tr.delete($from.before(), $from.after()), $from.before());
					}
					return true;
				}
				const title = $from.depth >= 2 ? $from.node(-1).firstChild : null;
				if (editor.state.selection.empty && $from.parentOffset === 0 && title?.type.name === this.name && $from.index(-1) === 1) {
					editor.commands.setTextSelection($from.before() - 1);
					return true;
				}
				return false;
			},
			/** Delete at the end of the title would pull the task's text into it. */
			Delete: ({ editor }) => {
				const { $from } = editor.state.selection;
				return inTitle(editor) && $from.parentOffset === $from.parent.content.size;
			},
		};
	},
	/** Blocks put into the title would split its task in two, so pasted text comes in as one plain line and blocks and formulas are refused. */
	addProseMirrorPlugins() {
		const { type } = this;
		return [new Plugin({
			filterTransaction: tr => tr.steps.every((step, index) => !(step instanceof ReplaceStep)
				|| tr.docs[index].resolve(step.from).parent.type !== type
				|| (step.slice.openStart === 0 && step.slice.openEnd === 0 && step.slice.content.content.every(node => node.isText))),
			props: {
				handlePaste: (view, _, slice) => {
					if (view.state.selection.$from.parent.type !== type) {
						return false;
					}
					view.dispatch(view.state.tr.insertText(slice.content.textBetween(0, slice.content.size, " ").replace(/\s+/g, " ")));
					return true;
				},
			},
		})];
	},
});

export const Box = Node.create({
	name: "box",
	group: "block",
	content: `(${boxBlocks.join("|")}|columns)+`,
	defining: true,
	addAttributes() {
		return styleAttributes();
	},
	parseHTML() {
		return [{ tag: "div.box" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["div", mergeAttributes(HTMLAttributes, { class: "box" }), 0];
	},
});

/** A worked solution of a task, which the style sheet shows only in the solution. */
export const Solution = Node.create({
	name: "solution",
	group: "block",
	content: `(${solutionBlocks.join("|")})+`,
	defining: true,
	parseHTML() {
		return [{ tag: "div.solution-steps" }];
	},
	renderHTML() {
		return ["div", { class: "solution-steps", "data-label": t("Solution steps") }, 0];
	},
});

/** Widths in percent that add up to 100, or equal widths for none. */
const gridColumns = (widths: number[] | null, count: number) =>
	(widths?.length === count ? widths : Array<number>(count).fill(1)).map(width => `minmax(0, ${width}fr)`).join(" ");

/** One column of columns, with the blocks stacked in it. Subtasks belong to tasks only, and so only to columns in a task. */
export const Column = Node.create({
	name: "column",
	content: "(block|subtasks)+",
	defining: true,
	isolating: true,
	parseHTML() {
		return [{ tag: "div.column" }];
	},
	renderHTML() {
		return ["div", { class: "column" }, 0];
	},
});

export const Columns = Node.create({
	name: "columns",
	group: "block",
	content: "column+",
	addAttributes() {
		return {
			widths: {
				default: null,
				parseHTML: element => element.dataset.widths?.split(",").map(Number) ?? null,
				renderHTML: attributes => attributes.widths ? { "data-widths": attributes.widths.join(",") } : {},
			},
		};
	},
	parseHTML() {
		return [{ tag: "div.columns" }];
	},
	renderHTML({ node, HTMLAttributes }) {
		return ["div", mergeAttributes(HTMLAttributes, { class: "columns", style: `grid-template-columns: ${gridColumns(node.attrs.widths, node.childCount)}` }), 0];
	},
	/** Handles in the gaps between the columns change their widths, in whole percent and never narrower than a word. */
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "columns-frame";
			const contentDOM = dom.appendChild(document.createElement("div"));
			contentDOM.className = "columns";
			const handles = dom.appendChild(document.createElement("div"));
			handles.className = "column-handles";
			handles.contentEditable = "false";
			let widths: number[] = [];
			const show = () => {
				contentDOM.style.gridTemplateColumns = gridColumns(widths, node.childCount);
				const gap = "var(--column-gap)";
				handles.replaceChildren(...widths.slice(0, -1).map((_, index) => {
					const handle = document.createElement("span");
					handle.className = "column-handle";
					handle.title = t("Drag to change the widths of the columns");
					const before = widths.slice(0, index + 1).reduce((sum, width) => sum + width, 0);
					handle.style.left = `calc((100% - ${widths.length - 1} * ${gap}) * ${before / 100} + ${index + 0.5} * ${gap})`;
					handle.addEventListener("pointerdown", down => drag(down, index));
					return handle;
				}));
			};
			const render = (current: PmNode) => {
				node = current;
				widths = current.attrs.widths?.length === current.childCount ? current.attrs.widths : Array.from({ length: current.childCount }, (_, index) =>
					index < current.childCount - 1 ? Math.floor(100 / current.childCount) : 100 - Math.floor(100 / current.childCount) * (current.childCount - 1));
				show();
			};
			const drag = (down: PointerEvent, index: number) => {
				down.preventDefault();
				const rect = contentDOM.getBoundingClientRect();
				const gap = parseFloat(getComputedStyle(contentDOM).columnGap) || 0;
				const available = rect.width - gap * (widths.length - 1);
				const start = widths.slice(0, index).reduce((sum, width) => sum + width, 0);
				const pair = widths[index] + widths[index + 1];
				const move = (event: PointerEvent) => {
					const share = Math.round((event.clientX - rect.left - gap * (index + 0.5)) / available * 100) - start;
					const left = Math.min(pair - minColumnWidth, Math.max(minColumnWidth, share));
					widths = widths.map((width, column) => column === index ? left : column === index + 1 ? pair - left : width);
					show();
				};
				trackPointer(move, () => setAttrs(editor, getPos, { widths }));
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => handles.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => !contentDOM.contains(mutation.target) || (mutation.type === "attributes" && mutation.target === contentDOM),
			};
		};
	},
});

/** The height of a row of each kind of writing space in mm, as the style sheet draws it, so a change of kind keeps the space about as high. */
const rowHeights: Record<(typeof lineKinds)[number], number> = { lines: 9, grid: 5, mm: 10, space: 9 };

/** Writing space as ruled lines, squares, millimetre paper or empty space, with as many rows as the students need. */
export const Lines = Node.create({
	name: "lines",
	group: "block",
	atom: true,
	addAttributes() {
		return { kind: { default: "lines" }, rows: { default: 3 } };
	},
	parseHTML() {
		return [{ tag: "div.lines", getAttrs: element => ({ kind: element.dataset.kind, rows: Number(element.dataset.rows) }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "lines", "data-kind": node.attrs.kind, "data-rows": node.attrs.rows, style: `--rows: ${node.attrs.rows}` }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "lines";
			const tools = dom.appendChild(document.createElement("span"));
			tools.className = "lines-tools";
			tools.contentEditable = "false";
			let current = node;
			const kindButtons = toggleButtons(tools, "kind", lineKinds, (button, kind) => {
				button.className = "icon-button";
				button.title = t({ lines: "Writing lines", grid: "Grid", mm: "Millimetre paper", space: "Empty space" }[kind]);
				button.appendChild(icon(kind));
			}, kind => {
				const rows = Math.round(current.attrs.rows * rowHeights[current.attrs.kind as keyof typeof rowHeights] / rowHeights[kind]);
				setAttrs(editor, getPos, { kind, rows: Math.min(maxRows, Math.max(1, rows)) });
			});
			const rows = tools.appendChild(document.createElement("input"));
			rows.type = "number";
			rows.min = "1";
			rows.max = String(maxRows);
			rows.className = "lines-rows";
			rows.title = t("Rows");
			rows.addEventListener("change", () => setAttrs(editor, getPos, { rows: Math.min(maxRows, Math.max(1, Math.round(Number(rows.value)) || 1)) }));
			const render = (updated: PmNode) => {
				current = updated;
				dom.dataset.kind = updated.attrs.kind;
				dom.style.setProperty("--rows", String(updated.attrs.rows));
				rows.value = String(updated.attrs.rows);
				kindButtons.select([updated.attrs.kind]);
			};
			render(node);
			return {
				dom,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: () => true,
			};
		};
	},
});

/** Starts a new printed page, so a section such as a check or a worksheet of its own begins at the top of a page. */
export const PageBreak = Node.create({
	name: "pageBreak",
	group: "block",
	atom: true,
	parseHTML() {
		return [{ tag: "div.page-break" }];
	},
	renderHTML() {
		return ["div", { class: "page-break", "data-label": t("Page break") }];
	},
});

/** CSS fixes 1 in at 96 px, so a dragged distance converts to the cm that get printed. */
const pixelsPerCm = 96 / 2.54;

function alignTools(tools: HTMLElement, editor: Editor, getPos: GetPos) {
	const { select } = toggleButtons(tools, "align", ["left", "center", "right"] as const, (button, align) => {
		button.className = "icon-button";
		button.title = t({ left: "Align left", center: "Center", right: "Align right" }[align]);
		button.appendChild(icon(`align-${align}`));
	}, align => setAttrs(editor, getPos, { align: align === "left" ? null : align }));
	return (align: string | null) => select([align ?? "left"]);
}

function chooseImageButton(parent: HTMLElement, node: () => PmNode) {
	const choose = parent.appendChild(document.createElement("button"));
	choose.type = "button";
	choose.className = "image-choose";
	choose.textContent = t("Choose image");
	choose.addEventListener("mousedown", event => event.preventDefault());
	choose.addEventListener("click", () => pickImageFor(node(), choose.getBoundingClientRect()));
	return choose;
}

function loadImage(dom: HTMLElement, img: HTMLImageElement, src: string) {
	void (src ? imageUrl(src) : Promise.resolve(undefined)).then(url => {
		dom.classList.toggle("missing", !url);
		img.src = url ?? "";
	});
}

/** A handle that sets the image's height in half cm by dragging; <paramref name="attrs"/> are stored along with the height. */
function imageResizeHandle(parent: HTMLElement, img: HTMLImageElement, editor: Editor, getPos: GetPos, node: () => PmNode, attrs: Record<string, unknown> = {}, onMove?: () => void) {
	const resize = parent.appendChild(document.createElement("span"));
	resize.className = "image-resize";
	resize.title = t("Drag to resize");
	resize.addEventListener("pointerdown", down => {
		down.preventDefault();
		const top = img.getBoundingClientRect().top;
		let cm = node().attrs.height;
		const move = (event: PointerEvent) => {
			cm = Math.min(maxImageHeight, Math.max(minImageHeight, Math.round((event.clientY - top) / pixelsPerCm * 2) / 2));
			onMove?.();
			img.style.height = `${cm}cm`;
		};
		trackPointer(move, () => {
			if (cm) {
				setAttrs(editor, getPos, { height: cm, ...attrs });
			}
		});
	});
	return resize;
}

export const Image = Node.create({
	name: "image",
	group: "block",
	atom: true,
	addAttributes() {
		return { src: { default: "" }, alt: { default: "" }, width: { default: 100 }, height: { default: null }, align: { default: null } };
	},
	parseHTML() {
		return [{
			tag: "figure.image img",
			getAttrs: element => ({
				src: element.dataset.src,
				alt: element.getAttribute("alt") ?? "",
				width: Number(element.dataset.width) || 100,
				height: Number(element.dataset.height) || null,
				align: element.closest("figure")?.dataset.align ?? null,
			}),
		}];
	},
	renderHTML({ node }) {
		const { src, alt, width, height, align } = node.attrs;
		return ["figure", { class: "image", ...align ? { "data-align": align } : {} }, ["img", {
			"data-src": src,
			alt,
			"data-width": width,
			...height ? { "data-height": height, style: `height: ${height}cm` } : { style: `width: ${width}%` },
		}]];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("figure");
			dom.className = "image";
			const tools = dom.appendChild(document.createElement("span"));
			tools.className = "image-tools";
			tools.contentEditable = "false";
			const showAlign = alignTools(tools, editor, getPos);
			const heightLabel = tools.appendChild(document.createElement("label"));
			heightLabel.title = t("Height (cm)");
			heightLabel.append(t("Height"), " ");
			const height = heightLabel.appendChild(document.createElement("input"));
			height.setAttribute("aria-label", t("Height (cm)"));
			height.type = "number";
			height.className = "image-height";
			height.min = String(minImageHeight);
			height.max = String(maxImageHeight);
			height.step = "0.5";
			height.placeholder = "auto";
			heightLabel.append(" cm");
			height.addEventListener("change", () => {
				const value = Number(height.value);
				setAttrs(editor, getPos, height.value === "" || !value
					? { height: null }
					: { height: Math.min(maxImageHeight, Math.max(minImageHeight, Math.round(value * 2) / 2)), width: 100 });
			});
			const frame = dom.appendChild(document.createElement("span"));
			frame.className = "image-frame";
			const img = frame.appendChild(document.createElement("img"));
			const placeholder = frame.appendChild(document.createElement("span"));
			placeholder.className = "image-missing";
			const missing = placeholder.appendChild(document.createElement("span"));
			const choose = chooseImageButton(placeholder, () => node);
			const resize = imageResizeHandle(frame, img, editor, getPos, () => node, { width: 100 }, () => {
				frame.style.width = "";
			});
			const show = (current: PmNode) => {
				const { width, height: cm, align } = current.attrs;
				frame.style.width = cm ? "" : `${width}%`;
				img.style.height = cm ? `${cm}cm` : "";
				placeholder.style.height = cm ? `${cm}cm` : "";
				missing.textContent = current.attrs.src ? [t("Image missing"), current.attrs.src.split("/").pop()].filter(Boolean).join("\n") : t("Drop an image here");
				height.value = cm ? String(cm) : "";
				setData(dom, "align", align);
				showAlign(align);
				img.alt = current.attrs.alt;
				loadImage(dom, img, current.attrs.src);
			};
			show(node);
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					node = updated;
					show(updated);
					return true;
				},
				stopEvent: event => event.target === resize || event.target === choose || tools.contains(event.target as globalThis.Node),
				ignoreMutation: () => true,
			};
		};
	},
});

/** An image in the text of a table cell, as high as a given number of cm, or as wide as the cell allows without one. */
export const CellImage = Node.create({
	name: "cellImage",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes() {
		return { src: { default: "" }, alt: { default: "" }, height: { default: null } };
	},
	parseHTML() {
		return [{
			tag: "img.cell-image",
			getAttrs: element => ({ src: element.dataset.src, alt: element.getAttribute("alt") ?? "", height: Number(element.dataset.height) || null }),
		}];
	},
	renderHTML({ node }) {
		const { src, alt, height } = node.attrs;
		return ["img", { class: "cell-image", "data-src": src, alt, ...height ? { "data-height": height, style: `height: ${height}cm` } : {} }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("span");
			dom.className = "cell-image";
			const img = dom.appendChild(document.createElement("img"));
			const choose = chooseImageButton(dom, () => node);
			const resize = imageResizeHandle(dom, img, editor, getPos, () => node);
			const show = (current: PmNode) => {
				img.style.height = current.attrs.height ? `${current.attrs.height}cm` : "";
				img.alt = current.attrs.alt;
				loadImage(dom, img, current.attrs.src);
			};
			show(node);
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					node = updated;
					show(updated);
					return true;
				},
				stopEvent: event => event.target === resize || event.target === choose,
				ignoreMutation: () => true,
			};
		};
	},
});

export const qrOptions = {
	label: t("Link for the QR code"),
	placeholder: "https://",
	hint: t("Students scan the code to open the link."),
};

/** Shows the code, or why there is none, because a link can be too long for a QR code. */
export function renderQr(element: HTMLElement, url: string) {
	try {
		element.innerHTML = renderSVG(url, { border: 0 });
		element.title = url;
	} catch {
		element.textContent = t("This link is too long for a QR code.");
	}
}

export const Qr = Node.create({
	name: "qr",
	group: "block",
	atom: true,
	addAttributes() {
		return { url: { default: "" }, size: { default: "medium" }, caption: { default: "" }, link: { default: false }, placement: { default: "below" } };
	},
	parseHTML() {
		return [{
			tag: "div.qr",
			getAttrs: element => ({
				url: element.dataset.url,
				size: element.dataset.size ?? "medium",
				caption: element.dataset.caption ?? "",
				link: element.dataset.link === "true",
				placement: element.dataset.placement ?? "below",
			}),
		}];
	},
	renderHTML({ node }) {
		const { url, size, caption, link, placement } = node.attrs;
		return ["div", { class: "qr", "data-url": url, "data-size": size, "data-caption": caption, "data-link": String(link), "data-placement": placement }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "qr";
			const code = dom.appendChild(document.createElement("span"));
			renderQr(code, node.attrs.url);
			const captionBox = dom.appendChild(document.createElement("div"));
			captionBox.className = "qr-caption";
			const captionText = captionBox.appendChild(document.createElement("span"));
			const link = document.createElement("a");
			link.target = "_blank";
			link.rel = "noopener";
			const tools = dom.appendChild(document.createElement("div"));
			tools.className = "qr-tools";
			tools.contentEditable = "false";
			const sizeButtons = toggleButtons(tools, "size", qrSizes, (button, size) => button.textContent = t({ small: "Small", medium: "Medium", large: "Large" }[size]), size => setAttrs(editor, getPos, { size }));
			const placementButtons = toggleButtons(tools, "placement", qrPlacements, (button, placement) => button.textContent = t({ below: "Below", right: "Right" }[placement]), placement => setAttrs(editor, getPos, { placement }));
			const showLinkLabel = tools.appendChild(document.createElement("label"));
			const showLink = showLinkLabel.appendChild(document.createElement("input"));
			showLink.type = "checkbox";
			showLinkLabel.append(" ", t("Show link"));
			showLink.addEventListener("change", () => setAttrs(editor, getPos, { link: showLink.checked }));
			const caption = tools.appendChild(document.createElement("textarea"));
			caption.className = "qr-caption-input";
			caption.rows = 2;
			caption.placeholder = t("Caption");
			caption.setAttribute("aria-label", t("Caption"));
			caption.addEventListener("change", () => setAttrs(editor, getPos, { caption: caption.value.replace(/\r\n?/g, "\n").trim() }));
			const show = (current: PmNode) => {
				const { url, size, caption: text, link: linked, placement } = current.attrs;
				dom.dataset.size = size;
				setData(dom, "placement", placement === "right" ? placement : null);
				captionBox.hidden = !text && !linked;
				captionText.textContent = text;
				if (/^https?:/i.test(url)) {
					link.href = url;
				} else {
					link.removeAttribute("href");
				}
				link.textContent = url;
				if (linked) {
					captionBox.append(link);
				} else {
					link.remove();
				}
				showLink.checked = linked;
				if (document.activeElement !== caption) {
					caption.value = text;
				}
				sizeButtons.select([size]);
				placementButtons.select([placement]);
			};
			show(node);
			code.addEventListener("click", async () => {
				const url = await editValue(editor, code.getBoundingClientRect(), { ...qrOptions, value: node.attrs.url });
				if (url) {
					setAttrs(editor, getPos, { url });
				}
			});
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					if (updated.attrs.url !== node.attrs.url) {
						renderQr(code, updated.attrs.url);
					}
					show(updated);
					node = updated;
					return true;
				},
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => tools.contains(mutation.target),
			};
		};
	},
});

/** The exercises stand one per line in the Markdown, but the popover has a single line, so they are separated by semicolons there. */
export const arithmeticOptions = {
	label: t("Exercises"),
	placeholder: "347 + 285; 936 : 4",
	hint: t("Separate several exercises with ;. Students see empty squares, the results appear on the solution sheet."),
	preview: (element: HTMLElement, value: string) => element.innerHTML = renderArithmetic(arithmeticSource(value)),
};

export const arithmeticSource = (value: string) => value.split(/[;\n]/).map(exercise => exercise.trim()).filter(Boolean).join("\n");

/** Written calculation in squares, as in an exercise book. */
export const Arithmetic = Node.create({
	name: "arithmetic",
	group: "block",
	atom: true,
	addAttributes() {
		return { source: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "div.arithmetic", getAttrs: element => ({ source: element.dataset.source ?? "" }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "arithmetic", "data-source": node.attrs.source }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "arithmetic";
			dom.innerHTML = renderArithmetic(node.attrs.source);
			dom.addEventListener("click", async () => {
				const value = await editValue(editor, dom.getBoundingClientRect(), { ...arithmeticOptions, value: node.attrs.source.split("\n").join("; ") });
				if (value) {
					setAttrs(editor, getPos, { source: arithmeticSource(value) });
				}
			});
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					if (updated.attrs.source !== node.attrs.source) {
						dom.innerHTML = renderArithmetic(updated.attrs.source);
					}
					node = updated;
					return true;
				},
				ignoreMutation: () => true,
			};
		};
	},
});

/** A seeded shuffle, so the printed order stays the same across saves and changes only with the items. */
export function shuffled<T>(items: T[], seed: number): T[] {
	const result = [...items];
	const random = seededRandom(seed);
	for (let index = result.length - 1; index > 0; index--) {
		const other = Math.floor(random() * (index + 1));
		[result[index], result[other]] = [result[other], result[index]];
	}
	return result;
}

function inTaskRanges(ranges: string, task: number): boolean {
	return ranges.split(",").some(range => {
		const [from, to = from] = range.split("-").map(Number);
		return task >= from && task <= to;
	});
}

/**
 * The answers of the gaps and the extra wrong ones, each once, as an answer that occurs twice would give itself away.
 * Without task ranges the gaps come from the whole sheet, with them only from the tasks of those numbers, as the sheet numbers them.
 */
export function poolAnswers(doc: PmNode, extras: string[], tasks = ""): string[] {
	const answers: string[] = [];
	let task = 0;
	const collect = (node: PmNode) => {
		if (node.type.name === "gap") {
			answers.push(node.attrs.answer);
		}
	};
	doc.descendants(node => {
		if (node.type.name === "task") {
			task = node.attrs.restart ? 1 : task + 1;
			if (!tasks || inTaskRanges(tasks, task)) {
				node.descendants(collect);
			}
			return false;
		}
		if (!tasks) {
			collect(node);
		}
		return true;
	});
	return [...new Set([...answers, ...extras].filter(Boolean))];
}

/** The tasks by the number the sheet gives them, which a restart gives to several, with their first lines and different answers. */
function sheetTasks(doc: PmNode): Map<number, { names: string[]; answers: Set<string> }> {
	const tasks = new Map<number, { names: string[]; answers: Set<string> }>();
	let number = 0;
	doc.descendants(node => {
		if (node.type.name !== "task") {
			return true;
		}
		number = node.attrs.restart ? 1 : number + 1;
		const task = tasks.get(number) ?? { names: [], answers: new Set<string>() };
		let name = "";
		node.descendants(child => {
			if (child.type.name === "gap" && child.attrs.answer) {
				task.answers.add(child.attrs.answer);
			}
			name ||= child.isTextblock ? child.textContent.trim() : "";
		});
		task.names.push(name || t("Task {number}", { number }));
		tasks.set(number, task);
		return false;
	});
	return tasks;
}

function taskRanges(numbers: number[]): string {
	return [...numbers].sort((a, b) => a - b)
		.reduce<number[][]>((ranges, number) => {
			const last = ranges.at(-1);
			if (last && number === last[1] + 1) {
				last[1] = number;
			} else {
				ranges.push([number, number]);
			}
			return ranges;
		}, [])
		.map(([from, to]) => from === to ? `${from}` : `${from}-${to}`)
		.join(",");
}

/**
 * Lets students check their answers alone: a shuffled answer = letter table with boxes for the solution word, whose letters
 * show only on the solution, or a shuffled pool of the answers of all gaps. Its heading is in the language of the sheet.
 */
export const SelfCheck = Node.create({
	name: "selfCheck",
	group: "block",
	atom: true,
	addAttributes() {
		return { mode: { default: "pool" }, seed: { default: 1 }, pairs: { default: [] }, extras: { default: [] }, tasks: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "div.self-check", getAttrs: element => JSON.parse(element.dataset.check ?? "{}") }];
	},
	renderHTML({ node }) {
		return ["div", { class: "self-check", "data-check": JSON.stringify(node.attrs) }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "self-check";
			const title = dom.appendChild(document.createElement("div"));
			title.className = "self-check-title";
			const items = dom.appendChild(document.createElement("div"));
			items.className = "self-check-items";
			const word = dom.appendChild(document.createElement("div"));
			word.className = "self-check-word";
			const tools = dom.appendChild(document.createElement("div"));
			tools.className = "self-check-tools";
			tools.contentEditable = "false";
			const options = tools.appendChild(document.createElement("div"));
			options.className = "self-check-options";
			const toolButton = (parent: HTMLElement, text: string, click: () => void) => {
				const button = parent.appendChild(document.createElement("button"));
				button.type = "button";
				button.textContent = text;
				button.addEventListener("mousedown", event => event.preventDefault());
				button.addEventListener("click", click);
				return button;
			};
			const segments = () => {
				const group = options.appendChild(document.createElement("div"));
				group.className = "self-check-segments";
				group.setAttribute("role", "group");
				return group;
			};
			const modeButtons = toggleButtons(segments(), "mode", ["word", "pool"] as const, (button, mode) => button.textContent = t({ word: "Solution word", pool: "Answer pool" }[mode]), mode => setAttrs(editor, getPos, { mode }));
			const scope = options.appendChild(document.createElement("div"));
			scope.className = "self-check-scope";
			scope.append(t("Answers from"));
			const scopeGroup = scope.appendChild(segments());
			const wholeSheet = toolButton(scopeGroup, t("Whole sheet"), () => setAttrs(editor, getPos, { tasks: "" }));
			const someTasks = toolButton(scopeGroup, t("Selected tasks"), () => {
				if (!node.attrs.tasks) {
					setAttrs(editor, getPos, { tasks: taskRanges([...sheetTasks(editor.state.doc).keys()]) });
				}
			});
			const chips = options.appendChild(document.createElement("div"));
			chips.className = "self-check-chips";
			const input = tools.appendChild(document.createElement("textarea"));
			input.rows = 3;
			input.addEventListener("change", () => {
				const lines = input.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
				setAttrs(editor, getPos, node.attrs.mode === "word" ? { pairs: lines.map(splitPair).filter(Boolean) } : { extras: lines });
			});
			const cell = (className: string, render: (element: HTMLElement) => void) => {
				const element = document.createElement("span");
				element.className = className;
				render(element);
				return element;
			};
			/** The last chosen task stays, as no tasks would be stored as the whole sheet. */
			const showChips = (tasks: string) => {
				const numbers = sheetTasks(editor.state.doc);
				const chosen = [...numbers.keys()].filter(number => tasks && inTaskRanges(tasks, number));
				chips.replaceChildren();
				for (const [number, task] of numbers) {
					const isChosen = chosen.includes(number);
					const chip = toolButton(chips, String(number), () => setAttrs(editor, getPos, {
						tasks: taskRanges(isChosen ? chosen.filter(other => other !== number) : [...chosen, number]),
					}));
					chip.append(cell("self-check-chip-count", count => count.textContent = String(task.answers.size)));
					chip.title = task.names.join("\n");
					chip.setAttribute("aria-label", t("Task {number}", { number }));
					chip.setAttribute("aria-pressed", String(isChosen));
					chip.disabled = isChosen && chosen.length === 1;
				}
				chips.hidden = !tasks;
				wholeSheet.setAttribute("aria-pressed", String(!tasks));
				someTasks.setAttribute("aria-pressed", String(!!tasks));
				someTasks.disabled = numbers.size === 0;
			};
			const show = () => {
				const { mode, seed, pairs, extras, tasks } = node.attrs as { mode: string; seed: number; pairs: { answer: string; letter: string }[]; extras: string[]; tasks: string };
				const isWord = mode === "word";
				const heading = isWord ? "Solution word:" : "These answers occur:";
				dom.dataset.kind = mode;
				title.dataset.en = heading;
				title.dataset.de = t(heading, {}, "de");
				items.replaceChildren(...isWord
					? shuffled(pairs, seed).map(pair => cell("self-check-pair", element => element.append(
						cell("self-check-answer", answer => renderAnswer(answer, pair.answer)),
						cell("self-check-letter", letter => letter.textContent = pair.letter))))
					: shuffled(poolAnswers(editor.state.doc, extras, tasks), seed).map(answer => cell("self-check-answer", element => renderAnswer(element, answer))));
				word.replaceChildren(...isWord ? pairs.map(pair => cell("self-check-box", box => box.textContent = pair.letter)) : []);
				word.hidden = !isWord;
				scope.hidden = isWord;
				showChips(isWord ? "" : tasks);
				input.placeholder = t(isWord ? "One answer = letter per line, in the order of the solution word" : "Extra wrong answers, one per line");
				input.setAttribute("aria-label", input.placeholder);
				if (document.activeElement !== input) {
					input.value = isWord ? pairs.map(pair => `${pair.answer} = ${pair.letter}`).join("\n") : extras.join("\n");
				}
				modeButtons.select([mode]);
			};
			show();
			/** The pool follows the gaps of the whole sheet, which change outside of this block. */
			const refresh = ({ transaction }: { transaction: Transaction }) => {
				if (transaction.docChanged && node.attrs.mode === "pool") {
					show();
				}
			};
			editor.on("transaction", refresh);
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					node = updated;
					show();
					return true;
				},
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: () => true,
				destroy: () => editor.off("transaction", refresh),
			};
		};
	},
});

export const Highlight = Mark.create({
	name: "highlight",
	parseHTML() {
		return [{ tag: "mark" }];
	},
	renderHTML() {
		return ["mark", 0];
	},
});

export const TextColor = Mark.create({
	name: "textColor",
	addAttributes() {
		return { color: { default: null, parseHTML: element => element.dataset.color, renderHTML: attributes => ({ "data-color": attributes.color }) } };
	},
	parseHTML() {
		return [{ tag: "span.text-color" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["span", mergeAttributes(HTMLAttributes, { class: "text-color" }), 0];
	},
});

export const TextSize = Mark.create({
	name: "textSize",
	addAttributes() {
		return { size: { default: null, parseHTML: element => element.dataset.size, renderHTML: attributes => ({ "data-size": attributes.size }) } };
	},
	parseHTML() {
		return [{ tag: "span.text-size" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["span", mergeAttributes(HTMLAttributes, { class: "text-size" }), 0];
	},
});

export const Choice = Node.create({
	name: "choice",
	group: "block",
	content: "choiceItem+",
	parseHTML() {
		return [{ tag: "ul.choice" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["ul", mergeAttributes(HTMLAttributes, { class: "choice" }), 0];
	},
});

export const ChoiceItem = Node.create({
	name: "choiceItem",
	content: "inline*",
	defining: true,
	addAttributes() {
		return { correct: { default: false } };
	},
	parseHTML() {
		return [{ tag: "li.choice-item" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["li", mergeAttributes(HTMLAttributes, { class: "choice-item" }), 0];
	},
	addKeyboardShortcuts() {
		return { Enter: ({ editor }) => endListOnEnter(editor, this.name) };
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("li");
			dom.className = "choice-item";
			const box = document.createElement("input");
			box.type = "checkbox";
			box.contentEditable = "false";
			box.title = t("Correct answer");
			box.addEventListener("change", () => setAttrs(editor, getPos, { correct: box.checked }));
			const contentDOM = document.createElement("span");
			dom.append(box, contentDOM);
			const render = (current: PmNode) => {
				box.checked = current.attrs.correct;
				dom.classList.toggle("correct", current.attrs.correct);
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => event.target === box,
				ignoreMutation: mutation => mutation.target === box,
			};
		};
	},
});

/** Parts of a task, lettered a), b), c) by the style sheet, one below the other or side by side in columns. */
export const Subtasks = Node.create({
	name: "subtasks",
	content: "subtask+",
	addAttributes() {
		return {
			columns: {
				default: null,
				parseHTML: element => Number(element.dataset.columns) || null,
				renderHTML: attributes => attributes.columns ? { "data-columns": attributes.columns, style: `--columns: ${attributes.columns}` } : {},
			},
		};
	},
	parseHTML() {
		return [{ tag: "ol.subtasks" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["ol", mergeAttributes(HTMLAttributes, { class: "subtasks" }), 0];
	},
});

/** A line of text, and below it the blocks of a task for this part, without columns, as they could hold subtasks again. */
export const Subtask = Node.create({
	name: "subtask",
	content: "paragraph (paragraph|box|choice|bulletList|timeline|match|note|hint|lines|table|qr|image|figure|arithmetic|maths|exercises|solution)*",
	defining: true,
	parseHTML() {
		return [{ tag: "li.subtask" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["li", mergeAttributes(HTMLAttributes, { class: "subtask" }), 0];
	},
	addKeyboardShortcuts() {
		return { Enter: ({ editor }) => subtaskOnEnter(editor) };
	},
});

/**
 * Enter in the text of a subtask starts the next subtask with the text after the cursor, below the blocks of this one.
 * In an empty last subtask without blocks it ends the subtasks, so the task can go on with text.
 * In the other text of a subtask Enter starts a new line, and in an empty last one the next subtask.
 */
function subtaskOnEnter(editor: Editor): boolean {
	const { $from, empty } = editor.state.selection;
	if (!empty || $from.depth < 2 || $from.node(-1).type.name !== "subtask") {
		return false;
	}
	const { tr, schema } = editor.state;
	if ($from.index(-1) > 0) {
		if ($from.parent.content.size > 0 || $from.indexAfter(-1) !== $from.node(-1).childCount) {
			return false;
		}
		const at = $from.after(-1);
		tr.insert(at, schema.nodes.subtask.create(null, schema.nodes.paragraph.create())).delete($from.before(), $from.after());
		editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at - $from.parent.nodeSize + 2)).scrollIntoView());
		return true;
	}
	const list = $from.node(-2);
	if ($from.parent.content.size === 0 && $from.node(-1).childCount === 1 && $from.indexAfter(-2) === list.childCount) {
		const after = $from.after(-2);
		const [from, to] = list.childCount === 1 ? [$from.before(-2), after] : [$from.before(-1), $from.after(-1)];
		tr.insert(after, schema.nodes.paragraph.create()).delete(from, to);
		editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after - (to - from) + 1)).scrollIntoView());
		return true;
	}
	const rest = $from.parent.content.cut($from.parentOffset);
	const at = $from.after(-1);
	tr.insert(at, schema.nodes.subtask.create(null, schema.nodes.paragraph.create(null, rest))).delete($from.pos, $from.end());
	editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at - rest.size + 2)).scrollIntoView());
	return true;
}

/**
 * Enter in an empty last item ends the list, so the task or worksheet can go on with text, writing space or a table.
 * The last list of a subtask ends in the next subtask instead.
 */
function endListOnEnter(editor: Editor, item: string): boolean {
	const { $from, empty } = editor.state.selection;
	if (!empty || $from.parent.type.name !== item || $from.parent.content.size > 0 || $from.indexAfter(-1) !== $from.node(-1).childCount) {
		return false;
	}
	const { tr, schema } = editor.state;
	const inSubtask = $from.depth >= 3 && $from.node(-2).type.name === "subtask" && $from.indexAfter(-2) === $from.node(-2).childCount;
	const after = inSubtask ? $from.after(-2) : $from.after(-1);
	const [from, to] = $from.node(-1).childCount === 1 ? [$from.before(-1), $from.after(-1)] : [$from.before(), $from.after()];
	tr.insert(after, inSubtask ? schema.nodes.subtask.create(null, schema.nodes.paragraph.create()) : schema.nodes.paragraph.create()).delete(from, to);
	editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after - (to - from) + (inSubtask ? 2 : 1))).scrollIntoView());
	return true;
}

/** A plain list of one line per item, inside a task or on its own. */
export const BulletList = Node.create({
	name: "bulletList",
	group: "block",
	content: "bulletItem+",
	parseHTML() {
		return [{ tag: "ul.bullets" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["ul", mergeAttributes(HTMLAttributes, { class: "bullets" }), 0];
	},
});

export const BulletItem = Node.create({
	name: "bulletItem",
	content: "inline*",
	defining: true,
	parseHTML() {
		return [{ tag: "li.bullet" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["li", mergeAttributes(HTMLAttributes, { class: "bullet" }), 0];
	},
	addKeyboardShortcuts() {
		return { Enter: ({ editor }) => endListOnEnter(editor, this.name) };
	},
});

/** Swatches that pick the color of a block, shown while the pointer is on it like the image tools. */
function colorTools(colors: readonly string[], swatchAttribute: string, pick: (color: string) => void) {
	const tools = document.createElement("span");
	tools.className = "block-colors";
	tools.contentEditable = "false";
	const buttons = colors.map(color => {
		const button = tools.appendChild(document.createElement("button"));
		button.type = "button";
		button.className = "icon-button";
		button.dataset.value = color;
		button.title = t(color[0].toUpperCase() + color.slice(1));
		const swatch = button.appendChild(document.createElement("span"));
		swatch.className = "swatch";
		swatch.dataset[swatchAttribute] = color;
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => pick(color));
		return button;
	});
	return {
		tools,
		show(current: string) {
			for (const button of buttons) {
				button.setAttribute("aria-pressed", String(button.dataset.value === current));
			}
		},
	};
}

/** A small colored sticky note for a hint or a short exercise, placed left, centered or right. */
export const Note = Node.create({
	name: "note",
	group: "block",
	content: "paragraph+",
	defining: true,
	addAttributes() {
		return { color: { default: "yellow" }, align: { default: null } };
	},
	parseHTML() {
		return [{ tag: "div.note", getAttrs: element => ({ color: element.dataset.paper, align: element.dataset.align ?? null }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "note", "data-paper": node.attrs.color, ...node.attrs.align ? { "data-align": node.attrs.align } : {} }, 0];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "note";
			const colors = colorTools(noteColors, "paper", color => setAttrs(editor, getPos, { color }));
			const showAlign = alignTools(colors.tools, editor, getPos);
			const contentDOM = document.createElement("div");
			contentDOM.className = "note-body";
			dom.append(colors.tools, contentDOM);
			const render = (current: PmNode) => {
				dom.dataset.paper = current.attrs.color;
				colors.show(current.attrs.color);
				setData(dom, "align", current.attrs.align);
				showAlign(current.attrs.align);
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => colors.tools.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => colors.tools.contains(mutation.target),
			};
		};
	},
});

const hintModeLabels: Record<typeof hintModes[number], string> = { upside: "Upside down", fold: "Fold-over", card: "On a hint card" };

/**
 * The task each hint belongs to, as the sheet numbers it: the task it is in or the last one before it, or none before the first task.
 * Hints are numbered only where a task has several of them.
 */
export function hintNumbers(doc: PmNode): Map<number, { task: number | null; number: number | null }> {
	const groups: { task: number | null; hints: number[] }[] = [{ task: null, hints: [] }];
	let task = 0;
	doc.descendants((node, position) => {
		if (node.type.name === "task") {
			task = node.attrs.restart ? 1 : task + 1;
			groups.push({ task, hints: [] });
		} else if (node.type.name === "hint") {
			groups.at(-1)!.hints.push(position);
			return false;
		}
		return !node.isTextblock;
	});
	return new Map(groups.flatMap(({ task, hints }) => hints.map((position, index) => [position, { task, number: hints.length > 1 ? index + 1 : null }])));
}

/** A hint students help themselves with, whose mode chooses how it is printed; its label and task number come from the sheet. */
export const Hint = Node.create({
	name: "hint",
	group: "block",
	content: "paragraph+",
	defining: true,
	addAttributes() {
		return { mode: { default: "upside" } };
	},
	parseHTML() {
		return [{ tag: "div.hint-block", getAttrs: element => ({ mode: element.dataset.mode }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "hint-block", "data-mode": node.attrs.mode }, 0];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "hint-block";
			const mode = document.createElement("select");
			mode.className = "hint-mode";
			mode.contentEditable = "false";
			mode.title = t("How the hint is printed");
			mode.disabled = !editor.isEditable;
			mode.append(...hintModes.map(value => new Option(t(hintModeLabels[value]), value)));
			mode.addEventListener("change", () => setAttrs(editor, getPos, { mode: mode.value }));
			const contentDOM = document.createElement("div");
			contentDOM.className = "hint-body";
			dom.append(mode, contentDOM);
			const render = (current: PmNode) => {
				dom.dataset.mode = current.attrs.mode;
				mode.value = current.attrs.mode;
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => event.target === mode,
				ignoreMutation: mutation => mutation.target === mode,
			};
		};
	},
	addProseMirrorPlugins() {
		return [new Plugin({
			props: {
				decorations: ({ doc }) => DecorationSet.create(doc, [...hintNumbers(doc)].map(([position, { task, number }]) =>
					Decoration.node(position, position + doc.nodeAt(position)!.nodeSize, {
						...task ? { "data-task": String(task) } : {},
						...number ? { "data-number": String(number) } : {},
					}))),
			},
		})];
	},
});

const scoreKinds = { total: "Total points", pass: "Points to pass", field: "Field", fill: "Field to the end of the line", circle: "Circle" } as const;

const scoreDragType = "application/x-blattbauer-score";

/** Circles are the answer circles that text and tables have as well. */
const scoreNode = (kind: string) => kind === "circle" ? { type: "circle" } : { type: "scoreElement", attrs: { kind } };

/** The points of the printed tasks since the previous summary, and how many of them are needed to pass, by the position of each summary. */
export function scoreValues(doc: PmNode, difficulty = 3): Map<number, { total: number; pass: number }> {
	const values = new Map<number, { total: number; pass: number }>();
	let total = 0;
	doc.descendants((node, position) => {
		if (node.type.name === "task") {
			total += node.attrs.difficulty > difficulty ? 0 : Number(node.attrs.points) || 0;
			return false;
		}
		if (node.type.name === "score") {
			const pass = String(node.attrs.pass);
			values.set(position, { total, pass: pass.endsWith("%") ? Math.ceil(total * parseInt(pass) / 100) : Number(pass) });
			total = 0;
			return false;
		}
		return true;
	});
	return values;
}

/** The points of all tasks on the sheet, counted like the total of a point summary. */
export function totalPoints(doc: PmNode): number {
	let total = 0;
	doc.descendants(node => {
		if (node.type.name === "task") {
			total += Number(node.attrs.points) || 0;
			return false;
		}
		return true;
	});
	return total;
}

/** A summary of the points under the tasks before it, with texts the teacher writes and places to fill in. */
export const Score = Node.create({
	name: "score",
	group: "block",
	content: "scoreLine+",
	defining: true,
	addAttributes() {
		return { pass: { default: defaultPassMark }, background: { default: null }, align: { default: null }, size: { default: null } };
	},
	parseHTML() {
		return [{
			tag: "div.score",
			getAttrs: element => ({
				pass: element.dataset.pass ?? defaultPassMark,
				background: element.dataset.background ?? null,
				align: element.dataset.align ?? null,
				size: element.dataset.size ?? null,
			}),
		}];
	},
	renderHTML({ node }) {
		const optional = Object.fromEntries(["background", "align", "size"].filter(key => node.attrs[key]).map(key => [`data-${key}`, node.attrs[key]]));
		return ["div", { class: "score", "data-pass": node.attrs.pass, ...optional }, 0];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "score";
			const colors = colorTools(["header", ...scoreBackgrounds], "background", color => setAttrs(editor, getPos, { background: color === "header" ? null : color }));
			const { tools } = colors;
			tools.classList.add("score-tools");
			const insert = (kind: string) => {
				const position = getPos();
				const score = position === undefined ? null : editor.state.doc.nodeAt(position);
				if (position === undefined || !score) {
					return;
				}
				const { from, $from } = editor.state.selection;
				const inside = from > position && from < position + score.nodeSize && $from.parent.type.name === "scoreLine";
				editor.chain().focus().insertContentAt(inside ? from : position + score.nodeSize - 2, scoreNode(kind)).run();
			};
			const chips = document.createElement("span");
			chips.className = "score-chips";
			for (const [kind, title] of Object.entries(scoreKinds)) {
				const chip = chips.appendChild(document.createElement("button"));
				chip.type = "button";
				chip.className = "score-chip";
				chip.draggable = true;
				chip.title = t("Drag into the text or click to add");
				chip.dataset.kind = kind;
				const sample = chip.appendChild(document.createElement("span"));
				sample.className = kind === "circle" ? "circle" : "score-element";
				sample.dataset.kind = kind;
				sample.dataset.value = kind === "total" ? "Σ" : "✓";
				chip.append(t(title));
				chip.addEventListener("click", () => insert(kind));
				chip.addEventListener("dragstart", event => {
					event.dataTransfer?.setData(scoreDragType, kind);
					event.dataTransfer!.effectAllowed = "copy";
				});
			}
			const passLabel = document.createElement("label");
			passLabel.className = "score-pass";
			const pass = document.createElement("input");
			pass.title = t("Points or percent of the total, for example 50%");
			pass.addEventListener("change", () => {
				const value = pass.value.trim().replace(/\s+/g, "");
				if (isPassMark(value)) {
					setAttrs(editor, getPos, { pass: value });
				} else {
					pass.value = node.attrs.pass;
				}
			});
			passLabel.append(t("Pass at"), pass);
			const small = document.createElement("button");
			small.type = "button";
			small.className = "icon-button score-size";
			small.title = t("Small text");
			small.appendChild(icon("size"));
			small.addEventListener("mousedown", event => event.preventDefault());
			small.addEventListener("click", () => setAttrs(editor, getPos, { size: node.attrs.size ? null : "small" }));
			tools.prepend(chips, passLabel);
			tools.append(small);
			const contentDOM = document.createElement("div");
			contentDOM.className = "score-body";
			dom.append(tools, contentDOM);
			const render = (current: PmNode) => {
				node = current;
				pass.value = current.attrs.pass;
				colors.show(current.attrs.background ?? "header");
				small.setAttribute("aria-pressed", String(!!current.attrs.size));
				for (const key of ["background", "align", "size"]) {
					setData(dom, key, current.attrs[key]);
				}
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => tools.contains(mutation.target),
			};
		};
	},
	addProseMirrorPlugins() {
		return [new Plugin({
			props: {
				decorations(state) {
					const decorations: Decoration[] = [];
					for (const [position, values] of scoreValues(state.doc, printedDifficulty.getState(state))) {
						state.doc.nodeAt(position)!.descendants((child, offset) => {
							const kind = child.attrs.kind as string;
							if (child.type.name === "scoreElement" && (kind === "total" || kind === "pass")) {
								const at = position + 1 + offset;
								decorations.push(Decoration.node(at, at + 1, { "data-value": String(values[kind]) }));
							}
						});
					}
					return DecorationSet.create(state.doc, decorations);
				},
				handleDrop(view, event) {
					const kind = event.dataTransfer?.getData(scoreDragType);
					if (!kind) {
						return false;
					}
					const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
					if (at && view.state.doc.resolve(at.pos).parent.type.name === "scoreLine") {
						view.dispatch(view.state.tr.insert(at.pos, view.state.schema.nodeFromJSON(scoreNode(kind))));
						view.focus();
					}
					return true;
				},
			},
		})];
	},
});

export const ScoreLine = Node.create({
	name: "scoreLine",
	content: "(inline | scoreElement)*",
	parseHTML() {
		return [{ tag: "p.score-line", priority: 60 }];
	},
	renderHTML() {
		return ["p", { class: "score-line" }, 0];
	},
});

/** The total, the points to pass or a field to write in. */
export const ScoreElement = Node.create({
	name: "scoreElement",
	inline: true,
	atom: true,
	draggable: true,
	addAttributes() {
		return { kind: { default: "field" } };
	},
	parseHTML() {
		return [{ tag: "span.score-element", getAttrs: element => ({ kind: element.dataset.kind ?? "field" }) }];
	},
	renderHTML({ node }) {
		return ["span", { class: "score-element", "data-kind": node.attrs.kind }];
	},
});

const gradeNames: Record<GradingScale, string[]> = {
	austria: ["1 Very good", "2 Good", "3 Satisfactory", "4 Sufficient", "5 Insufficient"],
	germany: ["1", "2", "3", "4", "5", "6"],
};

/**
 * The lowest and highest points of each grade, from the best grade down. Points are whole and rounded up, like the points to pass
 * of a point summary, so no grade asks for less than its share, but never for more than the total, and a scale whose lowest passing grade starts at the pass mark agrees with the summary.
 */
export function gradeRanges(total: number, thresholds: readonly number[]): [number, number][] {
	const lowest = [...thresholds.map(percent => Math.min(total, Math.ceil(total * percent / 100))), 0];
	return lowest.map((low, index) => [low, index === 0 ? total : lowest[index - 1] - 1]);
}

const formatPoints = (value: number, to: Language) => to === "de" ? String(value).replace(".", ",") : String(value);

/** A table of the points each grade needs out of all points on the sheet, with a field to write the grade in. */
export const GradingScaleNode = Node.create({
	name: "gradingScale",
	group: "block",
	atom: true,
	addAttributes() {
		return { scale: { default: "austria" }, thresholds: { default: null } };
	},
	parseHTML() {
		return [{
			tag: "div.grading-scale",
			getAttrs: element => ({ scale: element.dataset.scale ?? "austria", thresholds: element.dataset.thresholds?.split(",").map(Number) ?? null }),
		}];
	},
	renderHTML({ node }) {
		return ["div", { class: "grading-scale", "data-scale": node.attrs.scale, ...node.attrs.thresholds ? { "data-thresholds": node.attrs.thresholds.join(",") } : {} }];
	},
	addNodeView() {
		return ({ node, getPos, editor, decorations }) => {
			const dom = document.createElement("div");
			dom.className = "grading-scale";
			const caption = dom.appendChild(document.createElement("div"));
			caption.className = "grading-caption";
			const table = dom.appendChild(document.createElement("table"));
			const result = dom.appendChild(document.createElement("div"));
			result.className = "grading-result";
			const resultLabel = result.appendChild(document.createElement("span"));
			result.appendChild(document.createElement("span")).className = "grading-field";
			const tools = dom.appendChild(document.createElement("div"));
			tools.className = "grading-tools";
			const scaleButtons = toggleButtons(tools, "scale", Object.keys(gradeThresholds) as GradingScale[], (button, scale) => button.textContent = t({ austria: "Austria", germany: "Germany" }[scale]), scale => setAttrs(editor, getPos, { scale, thresholds: null }));
			const render = (current: PmNode, shown: readonly Decoration[]) => {
				node = current;
				const spec = shown.find(decoration => decoration.spec.gradingTotal !== undefined)?.spec;
				const total: number = spec?.gradingTotal ?? 0;
				const to: Language = spec?.gradingLanguage ?? language;
				const scale = current.attrs.scale as GradingScale;
				const thresholds: readonly number[] = current.attrs.thresholds ?? gradeThresholds[scale];
				caption.textContent = t("Grading scale (total points: {total})", { total: formatPoints(total, to) }, to);
				resultLabel.textContent = t("Grade:", {}, to);
				table.replaceChildren(...gradeRanges(total, thresholds).map(([low, high], index) => {
					const row = document.createElement("tr");
					row.appendChild(document.createElement("th")).textContent = t(gradeNames[scale][index], {}, to);
					row.appendChild(document.createElement("td")).textContent = low > high ? "–" : low === high ? formatPoints(low, to) : `${formatPoints(low, to)}–${formatPoints(high, to)}`;
					const percent = row.appendChild(document.createElement("td"));
					percent.className = "grading-percent";
					if (index < thresholds.length) {
						const input = percent.appendChild(document.createElement("input"));
						input.type = "number";
						input.min = "1";
						input.max = "100";
						input.value = String(thresholds[index]);
						input.title = t("Percent of the total points that this grade needs");
						input.addEventListener("change", () => {
							const changed = thresholds.map((value, at) => at === index ? Number(input.value) : value);
							if (isGradeThresholds(changed, scale)) {
								setAttrs(editor, getPos, { thresholds: changed.join(",") === gradeThresholds[scale].join(",") ? null : changed });
							} else {
								input.value = String(thresholds[index]);
							}
						});
						percent.append("%");
					}
					return row;
				}));
				scaleButtons.select([scale]);
			};
			render(node, decorations);
			return {
				dom,
				update: (updated, current) => updated.type === node.type && (render(updated, current), true),
				stopEvent: event => event.target instanceof HTMLInputElement || tools.contains(event.target as globalThis.Node),
				ignoreMutation: () => true,
			};
		};
	},
	addProseMirrorPlugins() {
		const editor = this.editor;
		return [new Plugin({
			props: {
				/** The total and the language of the sheet live outside the block, so they reach its view as a decoration that changes with them. */
				decorations(state) {
					const spec = { gradingTotal: totalPoints(state.doc), gradingLanguage: sheetLanguage(editor.view.dom.closest("[lang]")?.getAttribute("lang")) };
					const decorations: Decoration[] = [];
					state.doc.descendants((node, position) => {
						if (node.type.name === "gradingScale") {
							decorations.push(Decoration.node(position, position + node.nodeSize, {}, spec));
						}
						return node.type.name !== "task";
					});
					return DecorationSet.create(state.doc, decorations);
				},
			},
		})];
	},
});

/** Entries with a date or time on the left, joined by a colored line with a circle for each entry. */
export const Timeline = Node.create({
	name: "timeline",
	group: "block",
	content: "timelineEntry+",
	addAttributes() {
		return { color: { default: "blue" } };
	},
	parseHTML() {
		return [{ tag: "div.timeline", getAttrs: element => ({ color: element.dataset.color }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "timeline", "data-color": node.attrs.color }, ["div", { class: "timeline-entries" }, 0]];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "timeline";
			const colors = colorTools(timelineColors, "color", color => setAttrs(editor, getPos, { color }));
			const contentDOM = document.createElement("div");
			contentDOM.className = "timeline-entries";
			dom.append(colors.tools, contentDOM);
			const render = (current: PmNode) => {
				dom.dataset.color = current.attrs.color;
				colors.show(current.attrs.color);
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => colors.tools.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => colors.tools.contains(mutation.target),
			};
		};
	},
});

export const TimelineEntry = Node.create({
	name: "timelineEntry",
	content: "timelineTime timelineText",
	defining: true,
	parseHTML() {
		return [{ tag: "div.timeline-entry" }];
	},
	renderHTML() {
		return ["div", { class: "timeline-entry" }, 0];
	},
});

/** Ends a list of two-part entries, such as a timeline, at an empty last entry, so the worksheet can go on with text after it. */
function leaveEntries(editor: Editor): boolean {
	const { $from, empty } = editor.state.selection;
	const entry = $from.node(-1);
	const list = $from.node(-2);
	if (!empty || entry.textContent !== "" || entry.content.size !== 4 || $from.indexAfter(-2) !== list.childCount) {
		return false;
	}
	const { tr, schema } = editor.state;
	const after = $from.after(-2);
	const [from, to] = list.childCount === 1 ? [$from.before(-2), after] : [$from.before(-1), $from.after(-1)];
	tr.insert(after, schema.nodes.paragraph.create()).delete(from, to);
	editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after - (to - from) + 1)).scrollIntoView());
	return true;
}

const inPart = (editor: Editor, name: string) => editor.state.selection.empty && editor.state.selection.$from.parent.type.name === name;

/** The keys of the first part of an entry, such as the date or time of a timeline, which is one line. */
function firstPartKeys(name: string): Record<string, (props: { editor: Editor }) => boolean> {
	return {
		/** Enter goes on to the second part of the entry. */
		Enter: ({ editor }) => {
			if (!inPart(editor, name)) {
				return false;
			}
			if (leaveEntries(editor)) {
				return true;
			}
			const { $from } = editor.state.selection;
			return editor.commands.setTextSelection($from.after() + 1);
		},
		/** Backspace at the start of an empty entry removes it and goes back to the end of the entry before. */
		Backspace: ({ editor }) => {
			const { $from } = editor.state.selection;
			if (!inPart(editor, name) || $from.parentOffset > 0) {
				return false;
			}
			if ($from.node(-1).textContent !== "" || $from.index(-2) === 0) {
				return true;
			}
			const tr = editor.state.tr.delete($from.before(-1), $from.after(-1));
			editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.before(-1) - 2)));
			return true;
		},
	};
}

/** The keys of the second part of an entry, such as the text of a timeline entry. */
function secondPartKeys(name: string): Record<string, (props: { editor: Editor }) => boolean> {
	return {
		/** Enter starts the next entry with its first part. */
		Enter: ({ editor }) => {
			if (!inPart(editor, name)) {
				return false;
			}
			if (leaveEntries(editor)) {
				return true;
			}
			const { $from } = editor.state.selection;
			const { tr } = editor.state;
			const after = $from.after(-1);
			tr.insert(after, $from.node(-1).type.createAndFill()!);
			editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 2)).scrollIntoView());
			return true;
		},
		/** Backspace at the start goes back to the first part instead of merging the two. */
		Backspace: ({ editor }) => {
			const { $from } = editor.state.selection;
			if (!inPart(editor, name) || $from.parentOffset > 0) {
				return false;
			}
			return editor.commands.setTextSelection($from.before() - 1);
		},
	};
}

export const TimelineTime = Node.create({
	name: "timelineTime",
	content: "inline*",
	parseHTML() {
		return [{ tag: "div.timeline-time" }];
	},
	renderHTML() {
		return ["div", { class: "timeline-time", "data-placeholder": t("Date or time") }, 0];
	},
	addKeyboardShortcuts() {
		return firstPartKeys(this.name);
	},
});

export const TimelineText = Node.create({
	name: "timelineText",
	content: "inline*",
	parseHTML() {
		return [{ tag: "div.timeline-text" }];
	},
	renderHTML() {
		return ["div", { class: "timeline-text", "data-placeholder": t("Event") }, 0];
	},
	addKeyboardShortcuts() {
		return secondPartKeys(this.name);
	},
});

/** The order of the right boxes once pairs are added or removed: the others keep their places, and a new one goes to a random place, so it rarely stands next to its partner. */
export function fittedOrder(order: number[], count: number): number[] {
	const result = [...new Set(order)].filter(number => Number.isInteger(number) && number >= 1 && number <= count);
	for (let number = 1; number <= count; number++) {
		if (!result.includes(number)) {
			result.splice(Math.floor(Math.random() * (result.length + 1)), 0, number);
		}
	}
	return result;
}

/** A new order in which no right box stands next to its partner, once there are two pairs. */
export function shuffledOrder(count: number): number[] {
	const numbers = Array.from({ length: count }, (_, index) => index + 1);
	for (;;) {
		const order = shuffled(numbers, Math.floor(Math.random() * 2 ** 32));
		if (count < 2 || order.every((number, index) => number !== index + 1)) {
			return order;
		}
	}
}

const svgNamespace = "http://www.w3.org/2000/svg";

/**
 * Pairs whose right boxes stand in the order of `order`, so students join the boxes that belong together with a line.
 * Each box takes its row in a grid, so the lines of the solution run from the middle of one row to the middle of another.
 */
export const Match = Node.create({
	name: "match",
	group: "block",
	content: "matchPair+",
	addAttributes() {
		return {
			order: {
				default: [1],
				parseHTML: element => (element.dataset.order ?? "1").split(",").map(Number),
				renderHTML: attributes => ({ "data-order": attributes.order.join(",") }),
			},
		};
	},
	parseHTML() {
		return [{ tag: "div.match", contentElement: "div.match-pairs" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["div", mergeAttributes(HTMLAttributes, { class: "match" }), ["div", { class: "match-pairs" }, 0]];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("div");
			dom.className = "match";
			const tools = dom.appendChild(document.createElement("span"));
			tools.className = "block-colors";
			tools.contentEditable = "false";
			const shuffle = tools.appendChild(document.createElement("button"));
			shuffle.type = "button";
			shuffle.className = "icon-button";
			shuffle.title = t("Shuffle the right boxes");
			shuffle.setAttribute("aria-label", shuffle.title);
			shuffle.append(icon("shuffle"));
			shuffle.addEventListener("mousedown", event => event.preventDefault());
			shuffle.addEventListener("click", () => setAttrs(editor, getPos, { order: shuffledOrder(node.childCount) }));
			const lines = dom.appendChild(document.createElementNS(svgNamespace, "svg"));
			lines.setAttribute("class", "match-lines");
			lines.setAttribute("preserveAspectRatio", "none");
			lines.setAttribute("aria-hidden", "true");
			const contentDOM = dom.appendChild(document.createElement("div"));
			contentDOM.className = "match-pairs";
			const render = (current: PmNode) => {
				const order = current.attrs.order as number[];
				lines.setAttribute("viewBox", `0 0 100 ${order.length}`);
				lines.replaceChildren(...order.map((pair, row) => {
					const line = document.createElementNS(svgNamespace, "line");
					Object.entries({ x1: 0, y1: pair - 0.5, x2: 100, y2: row + 0.5 }).forEach(([name, value]) => line.setAttribute(name, String(value)));
					return line;
				}));
			};
			render(node);
			return {
				dom,
				contentDOM,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					node = updated;
					render(updated);
					return true;
				},
				stopEvent: event => tools.contains(event.target as globalThis.Node),
				ignoreMutation: mutation => !contentDOM.contains(mutation.target),
			};
		};
	},
	addProseMirrorPlugins() {
		const isMatch = (node: PmNode) => node.type.name === this.name;
		return [new Plugin({
			/** Keeps the order a full list of the pairs while they are added and removed. */
			appendTransaction: (transactions, _, state) => {
				if (!transactions.some(transaction => transaction.docChanged)) {
					return null;
				}
				const tr = state.tr;
				state.doc.descendants((node, position) => {
					if (isMatch(node) && !isMatchOrder(node.attrs.order, node.childCount)) {
						tr.setNodeMarkup(position, undefined, { ...node.attrs, order: fittedOrder(node.attrs.order, node.childCount) });
					}
					return !isMatch(node) && !node.isTextblock;
				});
				return tr.docChanged ? tr : null;
			},
			props: {
				/** Puts each left box in the row of its pair and each right box in its row of the order, also in the copies made for printing. */
				decorations: state => {
					const decorations: Decoration[] = [];
					state.doc.descendants((node, position) => {
						if (isMatch(node)) {
							node.forEach((pair, offset, index) => {
								const left = position + 2 + offset;
								const right = left + pair.child(0).nodeSize;
								decorations.push(
									Decoration.node(left, right, { style: `grid-row: ${index + 1}` }),
									Decoration.node(right, right + pair.child(1).nodeSize, { style: `grid-row: ${node.attrs.order.indexOf(index + 1) + 1}` }),
								);
							});
						}
						return !isMatch(node) && !node.isTextblock;
					});
					return DecorationSet.create(state.doc, decorations);
				},
			},
		})];
	},
});

export const MatchPair = Node.create({
	name: "matchPair",
	content: "matchLeft matchRight",
	defining: true,
	parseHTML() {
		return [{ tag: "div.match-pair" }];
	},
	renderHTML() {
		return ["div", { class: "match-pair" }, 0];
	},
});

/** A box with a dot on the side of the lines; its content sits in an inner element, so text, formulas and images flow as one line in the middle. */
const matchBox = (name: string, className: string, keys: (name: string) => Record<string, (props: { editor: Editor }) => boolean>) => Node.create({
	name,
	content: "inline*",
	parseHTML() {
		return [{ tag: `div.${className}`, contentElement: "div.match-content" }];
	},
	renderHTML() {
		return ["div", { class: className }, ["div", { class: "match-content" }, 0]];
	},
	addKeyboardShortcuts() {
		return keys(this.name);
	},
});

export const MatchLeft = matchBox("matchLeft", "match-left", firstPartKeys);
export const MatchRight = matchBox("matchRight", "match-right", secondPartKeys);

function atomView(className: string, attribute: string, render: (element: HTMLElement, value: string) => void, options: Omit<EditOptions, "value">) {
	return ({ node, getPos, editor }: { node: PmNode; getPos: GetPos; editor: Editor }) => {
		const dom = document.createElement("span");
		dom.className = className;
		const show = (current: PmNode) => render(dom, String(current.attrs[attribute]));
		show(node);
		dom.addEventListener("click", async () => {
			const value = await editValue(editor, dom.getBoundingClientRect(), { ...options, value: String(node.attrs[attribute]) });
			if (value !== null) {
				setAttrs(editor, getPos, { [attribute]: value });
			}
		});
		return {
			dom,
			update: (updated: PmNode) => {
				if (updated.type !== node.type) {
					return false;
				}
				node = updated;
				show(updated);
				return true;
			},
		};
	};
}

export function renderLatex(element: HTMLElement, latex: string) {
	katex.render(latex, element, katexOptions);
}

export const formulaOptions = {
	label: t("Formula (LaTeX)"),
	placeholder: "\\frac{1}{2}",
	preview: renderLatex,
	field: visualFormula,
};

export const linkOptions = {
	label: t("Address of the link"),
	placeholder: "https://",
	hint: t("The link can be clicked in the PDF."),
};

/** Plain text with formulas between `$` signs, as the answers of gaps are written. */
export function renderAnswer(element: HTMLElement, answer: string) {
	element.replaceChildren(...answer.split(/\$([^$]+)\$/).map((part, index) => {
		if (index % 2 === 0) {
			return document.createTextNode(part);
		}
		const formula = document.createElement("span");
		renderLatex(formula, part);
		return formula;
	}));
}

export const gapOptions = {
	label: t("Answer for the gap"),
	hint: t("Students see a blank line. The answer appears on the solution sheet. Formulas go between $ signs. Without an answer and width, the line reaches to the end of the line."),
	optional: true,
	preview: renderAnswer,
	formula: visualFormula,
};

export const MathInline = Node.create({
	name: "math",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes() {
		return { latex: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "span.math" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["span", mergeAttributes(HTMLAttributes, { class: "math" })];
	},
	addNodeView() {
		return atomView("math", "latex", renderLatex, formulaOptions);
	},
});

export const Gap = Node.create({
	name: "gap",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes() {
		return {
			answer: { default: "" },
			/** A width in cm that does not give away the length of the answer. */
			width: {
				default: null,
				parseHTML: element => Number(element.dataset.width) || null,
				renderHTML: attributes => attributes.width ? { "data-width": attributes.width, style: `--gap-width: ${attributes.width}cm` } : {},
			},
			/** Off where something else marks the space to write in, such as a speech bubble. */
			line: {
				default: true,
				parseHTML: element => element.dataset.line !== "none",
				renderHTML: attributes => attributes.line ? {} : { "data-line": "none" },
			},
		};
	},
	parseHTML() {
		return [{ tag: "span.gap" }];
	},
	renderHTML({ HTMLAttributes }) {
		return ["span", mergeAttributes(HTMLAttributes, { class: "gap" })];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("span");
			dom.className = "gap";
			const show = (current: PmNode) => {
				const { answer, width, line } = current.attrs;
				renderAnswer(dom, answer);
				dom.classList.toggle("blank", !answer);
				if (line) {
					delete dom.dataset.line;
				} else {
					dom.dataset.line = "none";
				}
				dom.style.setProperty("--gap-length", String(Math.max(6, answer.length + 2)));
				if (width) {
					dom.dataset.width = String(width);
					dom.style.setProperty("--gap-width", `${width}cm`);
				} else {
					delete dom.dataset.width;
					dom.style.removeProperty("--gap-width");
				}
			};
			show(node);
			dom.addEventListener("click", async () => {
				const edited = await editValueAndWidth(editor, dom.getBoundingClientRect(), { ...gapOptions, value: node.attrs.answer, width: node.attrs.width, line: node.attrs.line });
				if (edited) {
					setAttrs(editor, getPos, { answer: edited.value, width: edited.width, line: edited.line });
				}
			});
			return {
				dom,
				update: updated => {
					if (updated.type !== node.type) {
						return false;
					}
					node = updated;
					show(updated);
					return true;
				},
			};
		};
	},
});

/**
 * Shows dragged column widths as shares of the table, as they are saved, so a table keeps its proportions
 * inside a narrower task and on paper.
 */
class PercentTableView extends TableView {
	constructor(...args: ConstructorParameters<typeof TableView>) {
		super(...args);
		this.showWidths();
	}

	update(node: PmNode) {
		const kept = super.update(node);
		if (kept) {
			this.showWidths();
		}
		return kept;
	}

	private showWidths() {
		const widths = columnWidths(this.node.toJSON());
		if (!widths) {
			return;
		}
		[...this.colgroup.children].forEach((col, index) => (col as HTMLElement).style.cssText = `width: ${widths[index]}%`);
		this.table.style.width = "";
		this.table.style.minWidth = "";
	}
}

export type ColumnAlign = "left" | "center" | "right";

declare module "@tiptap/core" {
	interface Commands<ReturnType> {
		stripedTable: {
			toggleStripes: () => ReturnType;
			toggleBorderless: () => ReturnType;
			toggleVerticalCenter: () => ReturnType;
			setColumnAlign: (align: ColumnAlign | null) => ReturnType;
			toggleAnswerCell: () => ReturnType;
			equalColumnWidths: () => ReturnType;
			setColumnWidth: (cm: number) => ReturnType;
		};
	}
}

/**
 * Rows shaded in turn, which guide the eye along long rows such as those of a self-assessment, tables without borders,
 * which lay out text without looking like a form, and cells centered vertically.
 */
export const StripedTable = Table.extend({
	addAttributes() {
		return {
			...this.parent?.(),
			striped: {
				default: false,
				parseHTML: element => element.hasAttribute("data-striped"),
				renderHTML: attributes => attributes.striped ? { "data-striped": "" } : {},
			},
			borderless: {
				default: false,
				parseHTML: element => element.hasAttribute("data-borderless"),
				renderHTML: attributes => attributes.borderless ? { "data-borderless": "" } : {},
			},
			valign: {
				default: null,
				parseHTML: element => element.getAttribute("data-valign") === "middle" ? "middle" : null,
				renderHTML: attributes => attributes.valign ? { "data-valign": attributes.valign } : {},
			},
		};
	},
	addCommands() {
		const toggle = (change: (attrs: Record<string, unknown>) => Record<string, unknown>): Command => ({ state, tr, dispatch }) => {
			const { $from } = state.selection;
			for (let depth = $from.depth; depth > 0; depth--) {
				const node = $from.node(depth);
				if (node.type.name === this.name) {
					dispatch?.(tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, ...change(node.attrs) }));
					return true;
				}
			}
			return false;
		};
		return {
			...this.parent?.(),
			toggleStripes: () => toggle(attrs => ({ striped: !attrs.striped })),
			toggleBorderless: () => toggle(attrs => ({ borderless: !attrs.borderless })),
			toggleVerticalCenter: () => toggle(attrs => ({ valign: attrs.valign ? null : "middle" })),
			setColumnAlign: align => ({ state, tr, dispatch }) => {
				if (!isInTable(state)) {
					return false;
				}
				const { map, tableStart, left, right } = selectedRect(state);
				for (let row = 0; row < map.height; row++) {
					for (let column = left; column < right; column++) {
						const pos = tableStart + map.map[row * map.width + column];
						tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, align });
					}
				}
				dispatch?.(tr);
				return true;
			},
			toggleAnswerCell: () => ({ state, tr, dispatch }) => {
				if (!isInTable(state)) {
					return false;
				}
				const { map, tableStart, top, bottom, left, right } = selectedRect(state);
				const cells = [...new Set(map.cellsInRect({ top, bottom, left, right }))].map(offset => tableStart + offset);
				const answer = !cells.every(pos => tr.doc.nodeAt(pos)!.attrs.answer);
				for (const pos of cells) {
					tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, answer });
				}
				dispatch?.(tr);
				return true;
			},
			mergeCells: () => ({ state, tr, dispatch }) => {
				if (!(state.selection instanceof CellSelection) || !mergeCells(state)) {
					return false;
				}
				if (dispatch) {
					mergeSelectedCells(state, tr);
				}
				return true;
			},
			equalColumnWidths:() => ({ state, tr, dispatch }) => setColumnWidths(state, tr, dispatch, shares => shares.map(() => sheetWidth / shares.length)),
			setColumnWidth: cm => ({ state, tr, dispatch }) => setColumnWidths(state, tr, dispatch, (shares, column) => {
				const narrowest = sheetWidth * minColumnWidth / 100;
				const width = Math.min(sheetWidth - narrowest * (shares.length - 1), Math.max(narrowest, cm * pixelsPerCm));
				const others = shares.reduce((sum, share, index) => index === column ? sum : sum + share, 0);
				return shares.map((share, index) => index === column ? width : share / others * (sheetWidth - width));
			}),
		};
	},
	/** The table's own Arrow Up leaves it for the nearest text above, outside the task or box it opens, so a gap cursor in front of it lets text go before the table. */
	addKeyboardShortcuts() {
		return {
			...this.parent?.(),
			ArrowUp: ({ editor }) => {
				const { $from, empty } = editor.state.selection;
				const depth = [...Array($from.depth + 1).keys()].reverse().find(depth => $from.node(depth).type.name === this.name);
				if (!empty || depth === undefined || $from.index(depth) !== 0 || !editor.view.endOfTextblock("up")) {
					return false;
				}
				const $table = editor.state.doc.resolve($from.before(depth));
				if ($table.depth === 0 || $table.index() !== 0 || !$table.parent.contentMatchAt(0).defaultType?.isTextblock) {
					return false;
				}
				editor.view.dispatch(editor.state.tr.setSelection(new GapCursor($table)).scrollIntoView());
				return true;
			},
		};
	},
	addProseMirrorPlugins() {
		return [...this.parent?.() ?? [], new Plugin({ appendTransaction: (transactions, _, state) => alignColumns(transactions, state, this.name) })];
	},
});

/**
 * Merges the selected cells into the first one, which keeps the widths of the columns it now spans.
 * A cell holds a single paragraph, so their texts are joined in it, separated by a space, and at most one figure, so the first one stays.
 */
function mergeSelectedCells(state: EditorState, tr: Transaction) {
	const { map, table, tableStart, top, bottom, left, right } = selectedRect(state);
	const offsets = [...new Set(map.cellsInRect({ top, bottom, left, right }))];
	const first = table.nodeAt(offsets[0])!;
	const schema = state.schema;
	const texts = offsets.map(offset => table.nodeAt(offset)!.firstChild!.content).filter(text => text.size > 0);
	const joined = texts.flatMap((text, index) => index > 0 ? [schema.text(" "), ...text.content] : text.content);
	const widths = Array.from({ length: right - left }, (_, index) => {
		const offset = map.map[top * map.width + left + index];
		return table.nodeAt(offset)!.attrs.colwidth?.[left + index - map.findCell(offset).left] as number | undefined;
	});
	for (const offset of offsets.slice(1).reverse()) {
		tr.delete(tableStart + offset, tableStart + offset + table.nodeAt(offset)!.nodeSize);
	}
	tr.setNodeMarkup(tableStart + offsets[0], undefined, { ...first.attrs, colspan: right - left, rowspan: bottom - top, colwidth: widths.every(Boolean) ? widths : null });
	const figure = offsets.map(offset => table.nodeAt(offset)!.lastChild!).find(node => node.type.name === "figure");
	tr.replaceWith(tableStart + offsets[0] + 1, tableStart + offsets[0] + first.nodeSize - 1, [schema.nodes.paragraph.create(null, joined), ...figure ? [figure] : []]);
	tr.setSelection(new CellSelection(tr.doc.resolve(tableStart + offsets[0])));
}

/** The shares of the columns in percent as they are saved, or equal shares while no width is set. */
function columnShares(table: PmNode, columns: number): number[] {
	const widths = columnWidths(table.toJSON());
	return widths?.length === columns ? widths : Array<number>(columns).fill(100 / columns);
}

/** The width of the column the cursor is in, in cm of the printed sheet that the table fills. */
export function columnWidthAtCursor(state: EditorState): number {
	const { table, map, left } = selectedRect(state);
	return columnShares(table, map.width)[left] / 100 * sheetWidth / pixelsPerCm;
}

/**
 * Gives every cell the widths in pixels of the sheet of the columns it spans, as dragging a border does,
 * so they are saved like dragged widths. A single column always fills the table.
 */
function setColumnWidths(state: EditorState, tr: Transaction, dispatch: ((tr: Transaction) => void) | undefined, widths: (shares: number[], column: number) => number[]): boolean {
	if (!isInTable(state)) {
		return false;
	}
	const { map, table, tableStart, left } = selectedRect(state);
	if (map.width < 2) {
		return false;
	}
	const pixels = widths(columnShares(table, map.width), left).map(width => Math.round(width));
	for (const offset of new Set(map.map)) {
		const cell = map.findCell(offset);
		const pos = tableStart + offset;
		tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, colwidth: pixels.slice(cell.left, cell.right) });
	}
	dispatch?.(tr);
	return true;
}

/**
 * Markdown aligns whole columns, so cells of added rows take the alignment of the first row,
 * as they are shown after the worksheet is opened again. A merged cell takes the alignment of the column it starts in.
 */
function alignColumns(transactions: readonly Transaction[], state: EditorState, name: string): Transaction | null {
	if (!transactions.some(transaction => transaction.docChanged)) {
		return null;
	}
	const tr = state.tr;
	state.doc.descendants((node, pos) => {
		if (node.type.name !== name) {
			return !node.isTextblock;
		}
		const map = TableMap.get(node);
		for (let column = 0; column < map.width; column++) {
			const align = node.nodeAt(map.map[column])?.attrs.align ?? null;
			for (let row = 1; row < map.height; row++) {
				const offset = map.map[row * map.width + column];
				const cell = node.nodeAt(offset)!;
				const continued = offset === map.map[(row - 1) * map.width + column] || (column > 0 && offset === map.map[row * map.width + column - 1]);
				if (!continued && cell.attrs.align !== align) {
					tr.setNodeMarkup(pos + 1 + offset, undefined, { ...cell.attrs, align });
				}
			}
		}
		return false;
	});
	return tr.docChanged ? tr : null;
}

/** The alignment of the column a cell is in, which Markdown writes in the row under the first one. */
function alignedCell(this: { parent?: () => Record<string, unknown> }) {
	return {
		...this.parent?.(),
		align: {
			default: null,
			parseHTML: (element: HTMLElement) => ["left", "center", "right"].includes(element.dataset.align ?? "") ? element.dataset.align : null,
			renderHTML: (attributes: Record<string, unknown>) => attributes.align ? { "data-align": attributes.align } : {},
		},
		answer: {
			default: false,
			parseHTML: (element: HTMLElement) => element.hasAttribute("data-answer"),
			renderHTML: (attributes: Record<string, unknown>) => attributes.answer ? { "data-answer": "" } : {},
		},
	};
}

/** An empty circle to tick, for answers that are no multiple choice task, such as a self-assessment in a table. */
export const Circle = Node.create({
	name: "circle",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes() {
		return { correct: { default: false } };
	},
	parseHTML() {
		return [{ tag: "span.circle", getAttrs: element => ({ correct: element.hasAttribute("data-correct") }) }];
	},
	renderHTML({ node }) {
		return ["span", { class: "circle", ...node.attrs.correct ? { "data-correct": "" } : {} }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => {
			const dom = document.createElement("span");
			dom.className = "circle";
			dom.title = t("Correct answer");
			let correct = node.attrs.correct;
			dom.addEventListener("click", () => setAttrs(editor, getPos, { correct: !correct }));
			const render = (current: PmNode) => {
				correct = current.attrs.correct;
				dom.toggleAttribute("data-correct", correct);
			};
			render(node);
			return {
				dom,
				update: updated => updated.type === node.type && (render(updated), true),
				stopEvent: event => event.type === "mousedown" || event.type === "click",
			};
		};
	},
});

/** A cell holds a single paragraph, so Enter starts a new line in it instead of doing nothing. */
function newLineInCell(this: { name: string; editor: Editor }) {
	return { Enter: () => this.editor.isActive(this.name) && this.editor.commands.setHardBreak() };
}

export const Raw = Node.create({
	name: "raw",
	group: "block",
	atom: true,
	addAttributes() {
		return { source: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "pre.raw" }];
	},
	renderHTML({ node }) {
		return ["pre", { class: "raw", title: t("Not supported by Blattbauer yet, kept as it is") }, node.attrs.source];
	},
});

export const RawInline = Node.create({
	name: "rawInline",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes() {
		return { source: { default: "" } };
	},
	parseHTML() {
		return [{ tag: "code.raw" }];
	},
	renderHTML({ node }) {
		return ["code", { class: "raw", title: t("Not supported by Blattbauer yet, kept as it is") }, node.attrs.source];
	},
});

/**
 * Where the line on screen that the cursor is on starts or ends, found by its coordinates, because Chrome stops Home and End at inline atoms such as gaps and formulas.
 * The edges come from the text on that line rather than from the block, because floats such as the points of a task cover the end of the block's first line.
 */
export function lineEdge(view: EditorView, side: "start" | "end"): number | undefined {
	const { $head } = view.state.selection;
	const block = $head.parent.inlineContent && $head.depth > 0 ? view.nodeDOM($head.before()) : null;
	if (!(block instanceof HTMLElement)) {
		return undefined;
	}
	const caret = view.coordsAtPos($head.pos);
	const top = (caret.top + caret.bottom) / 2;
	const range = document.createRange();
	range.selectNodeContents(block);
	const line = [...range.getClientRects()].filter(rect => rect.top <= top && rect.bottom >= top);
	const rects = line.length > 0 ? line : [block.getBoundingClientRect()];
	const found = view.posAtCoords({ left: side === "start" ? Math.min(...rects.map(rect => rect.left)) + 1 : Math.max(...rects.map(rect => rect.right)) - 1, top });
	return found ? Math.min($head.end(), Math.max($head.start(), found.pos)) : undefined;
}

export const LineEdges = Extension.create({
	name: "lineEdges",
	addKeyboardShortcuts() {
		const move = (side: "start" | "end", extend: boolean) => () => {
			const { view } = this.editor;
			const pos = lineEdge(view, side);
			if (pos === undefined) {
				return false;
			}
			const { state } = view;
			view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, extend ? state.selection.anchor : pos, pos)).scrollIntoView());
			return true;
		};
		return { Home: move("start", false), End: move("end", false), "Shift-Home": move("start", true), "Shift-End": move("end", true) };
	},
});

/** Backspace has nothing to join an empty first line with, so it removes the line and goes to the start of the block below. */
export const EmptyFirstLine = Extension.create({
	name: "emptyFirstLine",
	addKeyboardShortcuts() {
		return {
			Backspace: ({ editor }) => {
				const { selection, doc } = editor.state;
				const { $from } = selection;
				if (!selection.empty || $from.depth !== 1 || $from.index(0) !== 0 || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0 || doc.childCount < 2) {
					return false;
				}
				const tr = editor.state.tr.delete(0, $from.after());
				editor.view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(0))).scrollIntoView());
				return true;
			},
		};
	},
});

/**
 * Hints at the slash menu in the empty top-level paragraph the cursor is in, and in the only paragraph of an empty
 * sheet, so a new sheet does not start as a blank page. Paragraphs inside blocks keep their own meaning, such as the
 * instruction of a task, so they get no hint.
 */
export const EmptyLineHint = Extension.create({
	name: "emptyLineHint",
	addProseMirrorPlugins() {
		const { editor } = this;
		return [new Plugin({
			props: {
				decorations: ({ doc, selection: { $from, empty } }) => {
					if (!editor.isEditable) {
						return null;
					}
					const isEmptySheet = doc.childCount === 1 && doc.firstChild!.type.name === "paragraph" && doc.firstChild!.content.size === 0;
					const position = isEmptySheet ? 0
						: empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0 ? $from.before() : null;
					return position === null ? null : DecorationSet.create(doc, [
						Decoration.node(position, position + 2, { class: "empty-line-hint", "data-hint": t("Type here or press / for a task, table, figure …") }),
					]);
				},
			},
		})];
	},
});

export const extensions = [
	StarterKit.configure({
		blockquote: false,
		bulletList: false,
		code: false,
		codeBlock: false,
		horizontalRule: false,
		link: { openOnClick: false, defaultProtocol: "https" },
		listItem: false,
		listKeymap: false,
		orderedList: false,
		strike: false,
		heading: { levels: [2] },
	}),
	Highlight,
	TextColor,
	TextSize,
	Task,
	TaskTitle,
	Box,
	Solution,
	Column,
	Columns,
	ColumnsCleanup,
	PickedBlocks,
	EmptyFirstLine,
	Lines,
	PageBreak,
	StripedTable.configure({ resizable: true, View: PercentTableView, allowTableNodeSelection: true }),
	TableRow,
	TableHeader.extend({ content: "paragraph figure?", addAttributes: alignedCell, addKeyboardShortcuts: newLineInCell }),
	TableCell.extend({ content: "paragraph figure?", addAttributes: alignedCell, addKeyboardShortcuts: newLineInCell }),
	Circle,
	Qr,
	Arithmetic,
	SelfCheck,
	Figure,
	Maths,
	Exercises,
	Image,
	CellImage,
	Choice,
	ChoiceItem,
	Subtasks,
	Subtask,
	BulletList,
	BulletItem,
	Note,
	Hint,
	Score,
	ScoreLine,
	ScoreElement,
	GradingScaleNode,
	StampCard,
	Timeline,
	TimelineEntry,
	TimelineTime,
	TimelineText,
	Match,
	MatchPair,
	MatchLeft,
	MatchRight,
	MathInline,
	Gap,
	Raw,
	RawInline,
	LineEdges,
	EmptyLineHint,
];
