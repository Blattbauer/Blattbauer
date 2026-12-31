import type { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { boxBlocks } from "../format/markdown";

export interface DragItem {
	node: PmNode;
	/** Where the block is now, or undefined for a new block from the menu. */
	pos?: number;
	label: string;
	/** Further selected blocks, which move along with the block and land together with it in the order of the worksheet. */
	others?: Place[];
}

export interface Place {
	pos: number;
	node: PmNode;
}

interface Unit extends Place {
	rect: DOMRect;
}

interface Drop<T extends Place = Unit> {
	side: "before" | "after" | "left" | "right";
	row: T;
	/** The block that a left or right drop goes beside: the row itself, or a block inside it if the row is columns. */
	target: T;
}

const maxColumns = 4;
const dragThreshold = 5;

/** A page break in columns would break no page, columns do not nest, also not through a styled box, and a task's title stays its first line. */
const fitsInColumns = (node: PmNode) => !["columns", "column", "pageBreak", "taskTitle"].includes(node.type.name)
	&& !(node.type.name === "box" && node.children.some(child => child.type.name === "columns"));

/** Columns take any block, so those that go into a styled box are checked for blocks the box cannot hold. */
const canHold = (parent: PmNode, node: PmNode) => !!parent.type.contentMatch.matchType(node.type)
	&& (parent.type.name !== "box" || node.type.name !== "columns" || node.children.every(column => column.children.every(block => boxBlocks.includes(block.type.name))));

const movedOf = (item: DragItem): Place[] => item.pos === undefined ? [] : [{ pos: item.pos, node: item.node }, ...item.others ?? []].sort((a, b) => a.pos - b.pos);

const nodesOf = (item: DragItem) => item.pos === undefined ? [item.node] : movedOf(item).map(place => place.node);

export const contains = (outer: Place, pos: number) => pos >= outer.pos && pos < outer.pos + outer.node.nodeSize;

/**
 * What leaves its place when the item moves: a column, columns or styled box whose blocks all move go with them, so nothing empty is left.
 * Columns with a single column left are dissolved by the columns cleanup afterwards.
 */
function removedOf(editor: Editor, item: DragItem): Place[] {
	let places = movedOf(item);
	for (const container of ["column", "columns", "box"]) {
		places = places.map(place => {
			const $place = editor.state.doc.resolve(place.pos);
			const parent = $place.parent;
			let all = parent.type.name === container;
			parent.forEach((_, offset) => all &&= places.some(other => other.pos === $place.start() + offset));
			return all ? { pos: $place.before(), node: parent } : place;
		});
		places = places.filter((place, index) => places.findIndex(other => other.pos === place.pos) === index);
	}
	return places;
}

const isMoved = (removed: Place[], pos: number) => removed.some(place => contains(place, pos));

function unitsOf(editor: Editor, parent: PmNode, start: number): Unit[] {
	const units: Unit[] = [];
	parent.forEach((node, offset) => {
		const dom = editor.view.nodeDOM(start + offset);
		if (dom instanceof HTMLElement) {
			units.push({ pos: start + offset, node, rect: dom.getBoundingClientRect() });
		}
	});
	return units;
}

const edgeOf = (left: number, right: number) => Math.min(100, (right - left) / 4);

/**
 * A drop on the outer quarter of the block, or of the column nearest to the pointer, puts the item beside it in a column of its own.
 * Only the part of the block between the given bounds counts, so the edges of a task stay for the task itself.
 */
function besideDrop(editor: Editor, x: number, y: number, row: Unit, nodes: PmNode[], removed: Place[], bounds = { left: -Infinity, right: Infinity }): Drop | undefined {
	const isColumns = row.node.type.name === "columns";
	const target = isColumns
		? unitsOf(editor, row.node, row.pos + 1).reduce((best, unit) => Math.abs(x - (unit.rect.left + unit.rect.right) / 2) < Math.abs(x - (best.rect.left + best.rect.right) / 2) ? unit : best)
		: row;
	const leaving = removed.filter(place => place.node.type.name === "column" && contains(row, place.pos)).length;
	const canGoBeside = !isMoved(removed, target.pos) && nodes.every(fitsInColumns) && (isColumns || fitsInColumns(target.node)) &&
		(!isColumns || row.node.childCount - leaving < maxColumns);
	if (canGoBeside && y >= row.rect.top) {
		const left = Math.max(target.rect.left, bounds.left);
		const right = Math.min(target.rect.right, bounds.right);
		const edge = edgeOf(left, right);
		if (x < left + edge) {
			return { side: "left", row, target };
		}
		if (x > right - edge) {
			return { side: "right", row, target };
		}
	}
	return undefined;
}

/**
 * Inside a column, a block goes above or below the block of the column under the pointer, so a column holds several blocks,
 * as long as the task or worksheet the columns stand in can hold it. The space above the columns still puts it before the whole columns.
 */
function columnDrop(editor: Editor, x: number, y: number, row: Unit, nodes: PmNode[], removed: Place[], parent: PmNode): Drop | undefined {
	if (row.node.type.name !== "columns" || !nodes.every(node => fitsInColumns(node) && parent.type.contentMatch.matchType(node.type))) {
		return undefined;
	}
	const column = unitsOf(editor, row.node, row.pos + 1).find(unit => x >= unit.rect.left && x <= unit.rect.right && y >= unit.rect.top);
	const blocks = column ? unitsOf(editor, column.node, column.pos + 1) : [];
	const block = blocks.find(unit => y < unit.rect.bottom) ?? blocks.at(-1);
	if (!block || isMoved(removed, block.pos)) {
		return undefined;
	}
	return { side: y < (block.rect.top + block.rect.bottom) / 2 ? "before" : "after", row: block, target: block };
}

/**
 * Finds where a block dropped at the pointer would go. The outer quarter of a block puts it beside
 * that block in columns, a column puts it above or below a block of the column, anywhere else puts it above or below the row, so blocks always line up.
 * Between the edges of a task, a block that a task can hold goes beside, above or below the block of the task under the pointer,
 * so it can also go in front of a table or image that opens the task; the space above the task still puts it before the task.
 * A styled box takes blocks the same way.
 * Several blocks go above or below a row only if the worksheet holds them all, as fitting them in would wrap neighbours into a new task.
 */
function findDrop(editor: Editor, x: number, y: number, nodes: PmNode[], removed: Place[]): Drop | undefined {
	const rows = unitsOf(editor, editor.state.doc, 0);
	const row = rows.find(unit => y < unit.rect.bottom) ?? rows.at(-1);
	if (!row) {
		return undefined;
	}
	const edge = edgeOf(row.rect.left, row.rect.right);
	const inside = { left: row.rect.left + edge, right: row.rect.right - edge };
	const inner = ["task", "box"].includes(row.node.type.name) && nodes.every(node => canHold(row.node, node)) && x >= inside.left && x <= inside.right
		? unitsOf(editor, row.node, row.pos + 1).find(unit => y >= unit.rect.top && y < unit.rect.bottom && unit.node.type.name !== "taskTitle")
		: undefined;
	const beside = inner ? besideDrop(editor, x, y, inner, nodes, removed, inside) : besideDrop(editor, x, y, row, nodes, removed);
	if (beside) {
		return beside;
	}
	const stacked = inner ? columnDrop(editor, x, y, inner, nodes, removed, row.node) : columnDrop(editor, x, y, row, nodes, removed, editor.state.doc);
	if (stacked) {
		return stacked;
	}
	if (inner) {
		return isMoved(removed, inner.pos) ? undefined : { side: y < (inner.rect.top + inner.rect.bottom) / 2 ? "before" : "after", row: inner, target: inner };
	}
	if (isMoved(removed, row.pos) || (nodes.length > 1 && !nodes.every(node => editor.state.doc.type.contentMatch.matchType(node.type)))) {
		return undefined;
	}
	return { side: y < (row.rect.top + row.rect.bottom) / 2 ? "before" : "after", row, target: row };
}

function moveBlock(editor: Editor, drop: Drop<Place>, item: DragItem) {
	const { state } = editor;
	const tr = state.tr;
	for (const moved of removedOf(editor, item).reverse()) {
		tr.delete(moved.pos, moved.pos + moved.node.nodeSize);
	}
	const map = (pos: number) => tr.mapping.map(pos);
	const nodes = nodesOf(item);
	const column = (blocks: PmNode[]) => state.schema.nodes.column.create(null, blocks);
	const { side, row, target } = drop;
	let at: number;
	if (side === "before" || side === "after") {
		at = map(side === "before" ? row.pos : row.pos + row.node.nodeSize);
		tr.insert(at, nodes);
	} else if (target !== row) {
		at = map(side === "left" ? target.pos : target.pos + target.node.nodeSize);
		tr.insert(at, column(nodes));
		at += 1;
	} else {
		const from = map(row.pos);
		const blocks = side === "left" ? [nodes, [row.node]] : [[row.node], nodes];
		tr.replaceWith(from, map(row.pos + row.node.nodeSize), state.schema.nodes.columns.create(null, blocks.map(column)));
		at = from + 2 + (side === "left" ? 0 : row.node.nodeSize + 2);
	}
	tr.setSelection(item.pos === undefined ? TextSelection.near(tr.doc.resolve(at + 1)) : NodeSelection.create(tr.doc, at));
	editor.view.dispatch(tr.scrollIntoView());
	editor.view.focus();
}

/** Puts a block of the worksheet, of a task or of a styled box that is not in columns or a task itself to the right of the block before it, as a new column if that block is columns already. */
function besidePrevious(editor: Editor, { pos, node }: Place): Drop<Place> | undefined {
	const $pos = editor.state.doc.resolve(pos);
	const previous = $pos.nodeBefore;
	const takesColumns = ["doc", "task"].includes($pos.parent.type.name) || ($pos.parent.type.name === "box" && $pos.depth === 1);
	if (!previous || !takesColumns || !fitsInColumns(node) || (previous.type.name !== "columns" && !fitsInColumns(previous))) {
		return undefined;
	}
	const row = { pos: pos - previous.nodeSize, node: previous };
	if (previous.type.name !== "columns") {
		return { side: "right", row, target: row };
	}
	if (previous.childCount >= maxColumns) {
		return undefined;
	}
	return { side: "right", row, target: { pos: pos - 1 - previous.lastChild!.nodeSize, node: previous.lastChild! } };
}

export const canPutBesidePrevious = (editor: Editor, block: Place) => !!besidePrevious(editor, block);

export function putBesidePrevious(editor: Editor, block: Place) {
	const drop = besidePrevious(editor, block);
	if (drop) {
		moveBlock(editor, drop, { ...block, label: "" });
	}
}

function showIndicator(indicator: HTMLElement, sheet: HTMLElement, drop: Drop | undefined) {
	indicator.hidden = !drop;
	if (!drop) {
		return;
	}
	const sheetRect = sheet.getBoundingClientRect();
	const { side, row, target } = drop;
	const vertical = side === "left" || side === "right";
	indicator.classList.toggle("vertical", vertical);
	const left = vertical ? (side === "left" ? target.rect.left - 8 : target.rect.right + 6) : row.rect.left;
	const top = vertical ? row.rect.top : (side === "before" ? row.rect.top - 6 : row.rect.bottom + 4);
	indicator.style.left = `${left - sheetRect.left}px`;
	indicator.style.top = `${top - sheetRect.top}px`;
	indicator.style.width = vertical ? "" : `${row.rect.width}px`;
	indicator.style.height = vertical ? `${row.rect.height}px` : "";
}

/**
 * Lets the element drag a block once the pointer moved a few pixels, so a plain click on it keeps
 * working. A blue line shows where the block will land.
 */
export function enableDrag(element: HTMLElement, editor: Editor, sheet: HTMLElement, item: () => DragItem | undefined) {
	const indicator = sheet.querySelector<HTMLElement>(".drop-indicator") ?? sheet.appendChild(Object.assign(document.createElement("div"), { className: "drop-indicator", hidden: true }));
	element.addEventListener("pointerdown", down => {
		if (down.button !== 0) {
			return;
		}
		const dragged = item();
		if (!dragged) {
			return;
		}
		const nodes = nodesOf(dragged);
		const removed = removedOf(editor, dragged);
		let ghost: HTMLElement | undefined;
		let drop: Drop | undefined;
		const move = (event: PointerEvent) => {
			if (!ghost) {
				if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < dragThreshold) {
					return;
				}
				ghost = document.body.appendChild(Object.assign(document.createElement("div"), { className: "drag-ghost", textContent: dragged.label }));
				document.body.classList.add("dragging");
			}
			ghost.style.left = `${event.clientX + 12}px`;
			ghost.style.top = `${event.clientY + 12}px`;
			drop = findDrop(editor, event.clientX, event.clientY, nodes, removed);
			showIndicator(indicator, sheet, drop);
			if (event.clientY < 60 || event.clientY > window.innerHeight - 60) {
				window.scrollBy(0, event.clientY < 60 ? -12 : 12);
			}
		};
		const up = (event: PointerEvent) => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			if (!ghost) {
				return;
			}
			ghost.remove();
			indicator.hidden = true;
			document.body.classList.remove("dragging");
			const swallow = (click: Event) => click.stopImmediatePropagation();
			element.addEventListener("click", swallow, { capture: true });
			setTimeout(() => element.removeEventListener("click", swallow, { capture: true }));
			if (drop && event.type === "pointerup") {
				moveBlock(editor, drop, dragged);
			}
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	});
}
