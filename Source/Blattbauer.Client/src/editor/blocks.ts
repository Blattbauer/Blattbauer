import { Extension, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type BlockStyle, boxBlocks, styleKeys } from "../format/markdown";
import { contains, enableDrag, type Place } from "./drag";

export type { BlockStyle };

export interface Block {
	pos: number;
	node: PmNode;
	dom: HTMLElement;
}

const styledTypes = ["task", "box"];
const textTypes = ["paragraph", "heading"];

/** A styled box with a single block, such as framed text, is one block with it. */
const holdsBlocks = (node: PmNode) => ["columns", "column", "task"].includes(node.type.name)
	|| (node.type.name === "box" && (node.childCount > 1 || node.firstChild?.type.name === "columns"));

/** Finds the block that contains a DOM node: a top-level block, or a block inside columns, a task or a styled box. */
export function blockAt(editor: Editor, target: Node): Block | undefined {
	let found: Block | undefined;
	const visit = (parent: PmNode, start: number) => parent.forEach((node, offset) => {
		const pos = start + offset;
		const dom = editor.view.nodeDOM(pos);
		if (found || !(dom instanceof HTMLElement) || !dom.contains(target) || node.type.name === "taskTitle") {
			return;
		}
		if (holdsBlocks(node)) {
			visit(node, pos + 1);
		}
		if (node.type.name !== "column") {
			found ??= { pos, node, dom };
		}
	});
	visit(editor.state.doc, 0);
	return found;
}

export function selectedBlock(editor: Editor): Block | undefined {
	const selection = editor.state.selection;
	if (!(selection instanceof NodeSelection)) {
		return undefined;
	}
	const { depth, parent } = selection.$from;
	const dom = editor.view.nodeDOM(selection.from);
	if ((depth === 0 || (holdsBlocks(parent) && parent.type.name !== "columns")) && dom instanceof HTMLElement) {
		return { pos: selection.from, node: selection.node, dom };
	}
	return undefined;
}

export function labelOf(node: PmNode): string {
	const text = node.textContent.trim();
	return text.length > 40 ? `${text.slice(0, 40)}…` : text || node.type.name;
}

/** A task and a styled box hold no styled boxes, so the blocks inside them take no style of their own. */
export function isStyleable(editor: Editor, block: Block): boolean {
	const $pos = editor.state.doc.resolve(block.pos);
	const inside = [...Array($pos.depth + 1).keys()].some(depth => styledTypes.includes($pos.node(depth).type.name));
	return [...styledTypes, ...boxBlocks].includes(block.node.type.name) && !inside;
}

export function styleOf(block: Block): BlockStyle {
	const styled = styledTypes.includes(block.node.type.name);
	return Object.fromEntries(styleKeys.map(key => [key, styled ? block.node.attrs[key] : null])) as BlockStyle;
}

/**
 * Text, tables, images and writing lines get a style by being wrapped in a styled box, which is removed again once it has no style left.
 * A selected block stays selected, and a text cursor stays on its text, which moves by the box's opening.
 */
export function setBlockStyle(editor: Editor, block: Block, style: BlockStyle) {
	const { state } = editor;
	const tr = state.tr;
	const { node, pos } = block;
	const plain = styleKeys.every(key => !style[key]);
	let shift = 0;
	if (node.type.name === "box" && plain) {
		tr.replaceWith(pos, pos + node.nodeSize, node.content);
		shift = -1;
	} else if (styledTypes.includes(node.type.name)) {
		tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...style });
	} else if (boxBlocks.includes(node.type.name) && !plain) {
		tr.replaceWith(pos, pos + node.nodeSize, state.schema.nodes.box.create(style, node));
		shift = 1;
	} else {
		return;
	}
	const { selection } = state;
	tr.setSelection(selection instanceof NodeSelection
		? NodeSelection.create(tr.doc, pos)
		: TextSelection.create(tr.doc, selection.from + shift, selection.to + shift));
	editor.view.dispatch(tr);
}

/** The block the text cursor is in: a top-level block, or a block inside columns. */
export function blockAtCursor(editor: Editor): Block | undefined {
	const { $from } = editor.state.selection;
	const depth = $from.depth >= 3 && $from.node(1).type.name === "columns" ? 3 : 1;
	if ($from.depth < depth) {
		return selectedBlock(editor);
	}
	const pos = $from.before(depth);
	const dom = editor.view.nodeDOM(pos);
	return dom instanceof HTMLElement ? { pos, node: $from.node(depth), dom } : undefined;
}

/** In a task the line the cursor is in is aligned on its own, so a formula can be centered without the rest of the task. */
export function alignableAtCursor(editor: Editor): Block | undefined {
	const block = blockAtCursor(editor);
	const { $from } = editor.state.selection;
	const task = [...Array($from.depth + 1).keys()].find(depth => $from.node(depth) === block?.node);
	if (block?.node.type.name !== "task" || task === undefined) {
		return block;
	}
	const depth = task + 1 < $from.depth && $from.node(task + 1).type.name === "columns" ? task + 3 : task + 1;
	if (depth > $from.depth || !["paragraph", "box"].includes($from.node(depth).type.name)) {
		return block;
	}
	const pos = $from.before(depth);
	const dom = editor.view.nodeDOM(pos);
	return dom instanceof HTMLElement ? { pos, node: $from.node(depth), dom } : block;
}

/** Point summaries are aligned like text, but take no border or pattern, so their alignment is an attribute of their own. */
const alignedTypes = ["score"];

/** Only text, styled blocks and point summaries take an alignment, as images have their own. */
export const isAlignable = (block: Block) => [...styledTypes, ...textTypes, ...alignedTypes].includes(block.node.type.name);

export const alignOf = (block: Block): string => (alignedTypes.includes(block.node.type.name) ? block.node.attrs.align : styleOf(block).align) ?? "left";

/** Left is the default, so it is stored as no alignment. */
export function alignBlock(editor: Editor, block: Block, align: "left" | "center" | "right") {
	const value = align === "left" ? null : align;
	if (!alignedTypes.includes(block.node.type.name)) {
		setBlockStyle(editor, block, { ...styleOf(block), align: value });
		return;
	}
	const { selection } = editor.state;
	const tr = editor.state.tr.setNodeAttribute(block.pos, "align", value);
	editor.view.dispatch(selection instanceof NodeSelection ? tr.setSelection(NodeSelection.create(tr.doc, block.pos)) : tr);
}

export const hasPoints = (block: Block) => block.node.type.name === "task" && Number(block.node.attrs.points) > 0;

const pointsLabelKey = "blattbauer.pointsLabel";

/** The text after the points that the teacher typed last, which the next task with points starts with. */
export const lastPointsLabel = () => localStorage.getItem(pointsLabelKey) ?? "P";

export function rememberPointsLabel(label: string) {
	localStorage.setItem(pointsLabelKey, label);
}

/** A text cursor stays where it is, so the teacher keeps typing in the task instead of replacing it. */
function keepSelection(editor: Editor, tr: Transaction, pos: number) {
	editor.view.dispatch(editor.state.selection instanceof TextSelection ? tr : tr.setSelection(NodeSelection.create(tr.doc, pos)));
}

/** Points are off at 0, so a task without points stays plain in the Markdown; turning them on starts at one point. */
export function toggleBlockPoints(editor: Editor, block: Block) {
	const attrs = hasPoints(block) ? { points: 0, label: "" } : { points: 1, label: lastPointsLabel() };
	keepSelection(editor, editor.state.tr.setNodeMarkup(block.pos, undefined, { ...block.node.attrs, ...attrs }), block.pos);
}

export function toggleTaskRestart(editor: Editor, block: Block) {
	keepSelection(editor, editor.state.tr.setNodeAttribute(block.pos, "restart", !block.node.attrs.restart), block.pos);
}

export function setTaskDifficulty(editor: Editor, block: Block, difficulty: number) {
	keepSelection(editor, editor.state.tr.setNodeAttribute(block.pos, "difficulty", difficulty), block.pos);
}

/** The subtasks that are selected or that the cursor is in. */
export function subtasksAt(editor: Editor): { pos: number; node: PmNode } | undefined {
	const { selection } = editor.state;
	if (selection instanceof NodeSelection && selection.node.type.name === "subtasks") {
		return { pos: selection.from, node: selection.node };
	}
	const { $from } = selection;
	const depth = [...Array($from.depth + 1).keys()].findLast(depth => $from.node(depth).type.name === "subtasks");
	return depth === undefined ? undefined : { pos: $from.before(depth), node: $from.node(depth) };
}

/** One column is the default, so it is stored as none. */
export function setSubtaskColumns(editor: Editor, columns: number) {
	const subtasks = subtasksAt(editor);
	if (subtasks) {
		keepSelection(editor, editor.state.tr.setNodeAttribute(subtasks.pos, "columns", columns > 1 ? columns : null), subtasks.pos);
	}
}

export const hasTitle = (block: Block) => block.node.firstChild?.type.name === "taskTitle";

export function addTaskTitle(editor: Editor, block: Block) {
	const tr = editor.state.tr.insert(block.pos + 1, editor.schema.nodes.taskTitle.create());
	editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2)).scrollIntoView());
	editor.view.focus();
}

export function duplicateBlock(editor: Editor, block: Block) {
	const after = block.pos + block.node.nodeSize;
	const tr = editor.state.tr.insert(after, block.node);
	editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, after)));
}

/**
 * What the delete button removes: the selected block, or else the subtask, answer or block of a task or column the cursor is in,
 * so the rest of the task stays. The title and the question stand for the task itself.
 */
export function deletableAtCursor(editor: Editor): Place | undefined {
	const { selection } = editor.state;
	if (selection instanceof NodeSelection && selection.node.isBlock) {
		return { pos: selection.from, node: selection.node };
	}
	const { $from } = selection;
	for (let depth = $from.depth; depth > 0; depth--) {
		const node = $from.node(depth);
		const parent = $from.node(depth - 1);
		const isQuestion = parent.type.name === "task" && ["taskTitle", "paragraph", "box"].includes(node.type.name)
			&& $from.index(depth - 1) <= (parent.firstChild!.type.name === "taskTitle" ? 1 : 0);
		if (["subtask", "choiceItem"].includes(node.type.name) || (["doc", "column", "task"].includes(parent.type.name) && !isQuestion)) {
			return { pos: $from.before(depth), node };
		}
	}
	return undefined;
}

/**
 * The last block of a column takes its column with it, as an empty column would only leave a gap, and so does the last item of a list.
 * The cursor stays beside what is gone, so deleting again does not reach into the block that follows the task.
 */
export function deleteBlock(editor: Editor, { pos }: Place) {
	let $pos = editor.state.doc.resolve(pos);
	while (["column", "subtasks", "choice"].includes($pos.parent.type.name) && $pos.parent.childCount === 1) {
		$pos = editor.state.doc.resolve($pos.before());
	}
	const isLast = $pos.depth > 0 && $pos.index() > 0 && $pos.index() === $pos.parent.childCount - 1;
	editor.chain().setNodeSelection($pos.pos).deleteSelection().command(({ tr }) => {
		if (isLast) {
			tr.setSelection(Selection.near(tr.doc.resolve($pos.pos), -1));
		}
		return true;
	}).focus().run();
}

/** Columns with a single column left, for example after deleting the other one, turn back into the blocks of that column, and a cursor in them stays there. */
export const ColumnsCleanup = Extension.create({
	name: "columnsCleanup",
	addProseMirrorPlugins() {
		return [new Plugin({
			appendTransaction: (transactions, _, state) => {
				if (!transactions.some(transaction => transaction.docChanged)) {
					return null;
				}
				const single: number[] = [];
				const tr = state.tr;
				state.doc.descendants((node, pos) => {
					if (node.type.name === "columns" && node.childCount < 2) {
						single.push(pos);
					} else if (node.type.name === "columns" && node.attrs.widths && node.attrs.widths.length !== node.childCount) {
						tr.setNodeAttribute(pos, "widths", null);
					}
					return ["columns", "column", "task", "box"].includes(node.type.name);
				});
				if (single.length === 0) {
					return tr.docChanged ? tr : null;
				}
				for (const pos of single.reverse()) {
					const node = tr.doc.nodeAt(pos)!;
					const { from } = tr.selection;
					tr.replaceWith(pos, pos + node.nodeSize, node.firstChild?.content ?? []);
					if (contains({ pos, node }, from)) {
						tr.setSelection(Selection.near(tr.doc.resolve(Math.max(pos, from - 2))));
					}
				}
				return tr;
			},
		})];
	},
});

/** Undefined until the first pick after a selection, which takes along the selected block. */
const pickedKey = new PluginKey<number[] | undefined>("pickedBlocks");

/** The blocks picked with Ctrl+click, in the order of the worksheet. */
export const pickedBlocks = (editor: Editor): Place[] =>
	(pickedKey.getState(editor.state) ?? []).map(pos => ({ pos, node: editor.state.doc.nodeAt(pos)! }));

/** Ctrl+click on a Mac opens the context menu, so there it is Cmd+click, as in ProseMirror. */
export const isPickClick = (event: MouseEvent) => /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey;

/**
 * Picks a block in addition to the selected one, or lets go of it if it is picked already. A block and a block inside it
 * are never picked together, as moving the one moves the other.
 */
export function togglePickedBlock(editor: Editor, block: Place) {
	const picked = pickedBlocks(editor);
	const selected = selectedBlock(editor);
	if (pickedKey.getState(editor.state) === undefined && selected) {
		picked.push(selected);
	}
	const next = picked.some(place => place.pos === block.pos)
		? picked.filter(place => place.pos !== block.pos)
		: [...picked.filter(place => !contains(place, block.pos) && !contains(block, place.pos)), block];
	editor.view.dispatch(editor.state.tr.setMeta(pickedKey, next.map(place => place.pos).sort((a, b) => a - b)));
}

/**
 * Picks blocks to move together. Changes that plugins append, like the trailing paragraph, keep them;
 * any other change of the worksheet or the selection lets go of them.
 */
export const PickedBlocks = Extension.create({
	name: "pickedBlocks",
	addProseMirrorPlugins() {
		const editor = this.editor;
		return [new Plugin<number[] | undefined>({
			key: pickedKey,
			state: {
				init: () => undefined,
				apply: (tr, picked) => {
					if (tr.getMeta(pickedKey)) {
						return tr.getMeta(pickedKey);
					}
					if (tr.getMeta("appendedTransaction")) {
						return picked?.flatMap(pos => {
							const mapped = tr.mapping.mapResult(pos, 1);
							return mapped.deleted ? [] : [mapped.pos];
						});
					}
					return tr.docChanged || tr.selectionSet ? undefined : picked;
				},
			},
			props: {
				decorations: state => DecorationSet.create(state.doc, (pickedKey.getState(state) ?? []).map(pos =>
					Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: "picked-block" }))),
				handleDOMEvents: {
					mousedown: (_, event) => {
						const block = isPickClick(event) && event.button === 0 && blockAt(editor, event.target as Node);
						if (!block) {
							return false;
						}
						event.preventDefault();
						togglePickedBlock(editor, block);
						return true;
					},
				},
			},
		})];
	},
});

/**
 * Shows a handle next to the block under the mouse, which selects the block on a click and moves it
 * on a drag, and a toolbar for the selected block or else the block the cursor is in, so its actions
 * are found without the handle. Both sit in the sheet, so they scroll with it, and in its margins
 * beside the block's top, so they cover neither the block nor the one above it. The gap between
 * columns keeps the handle of the block in a column, as that handle sits in the gap, and so does the
 * padding of a task or styled box between a block and its handle.
 */
export function showBlockTools(editor: Editor, sheet: HTMLElement, handle: HTMLElement, tools: HTMLElement, onSelect: (block: Block | undefined) => void) {
	let hovered: Block | undefined;
	const place = (element: HTMLElement, rect: DOMRect, left: number, top: number) => {
		const sheetRect = sheet.getBoundingClientRect();
		element.style.left = `${rect.left - sheetRect.left + left}px`;
		element.style.top = `${rect.top - sheetRect.top + top}px`;
	};
	const isBesideHovered = (event: MouseEvent) => {
		const { left, top, bottom } = hovered!.dom.getBoundingClientRect();
		return event.clientX <= left && event.clientX >= left - handle.offsetWidth - 6 && event.clientY >= top && event.clientY <= bottom;
	};
	editor.view.dom.addEventListener("mousemove", event => {
		const block = blockAt(editor, event.target as Node);
		if (!block || (hovered && block.dom.contains(hovered.dom) && (block.node.type.name === "columns" || isBesideHovered(event)))) {
			return;
		}
		hovered = block;
		handle.hidden = false;
		place(handle, block.dom.getBoundingClientRect(), -handle.offsetWidth - 6, 0);
	});
	sheet.addEventListener("mouseleave", () => {
		if (!document.body.classList.contains("dragging")) {
			handle.hidden = true;
		}
	});
	const current = () => hovered && blockAt(editor, hovered.dom);
	handle.addEventListener("mousedown", event => event.preventDefault());
	handle.addEventListener("click", event => {
		const block = current();
		if (block && isPickClick(event)) {
			togglePickedBlock(editor, block);
		} else if (block) {
			editor.chain().setNodeSelection(block.pos).focus().run();
		}
	});
	enableDrag(handle, editor, sheet, () => {
		const block = current();
		const picked = pickedBlocks(editor);
		const others = block && picked.some(place => place.pos === block.pos) ? picked.filter(place => place.pos !== block.pos) : undefined;
		return block && { node: block.node, pos: block.pos, label: labelOf(block.node), others };
	});
	const update = () => {
		const block = selectedBlock(editor) ?? blockAtCursor(editor);
		tools.hidden = !block;
		if (block) {
			const rect = block.dom.getBoundingClientRect();
			place(tools, rect, editor.view.dom.getBoundingClientRect().right - rect.left + 6, 0);
		}
		onSelect(block);
	};
	editor.on("transaction", update);
	window.addEventListener("resize", update);
}
