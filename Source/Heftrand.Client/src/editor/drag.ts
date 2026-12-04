import type { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

export interface DragItem {
	node: PmNode;
	/** Where the block is now, or undefined for a new block from the menu. */
	pos?: number;
	label: string;
}

interface Unit {
	pos: number;
	node: PmNode;
	rect: DOMRect;
}

interface Drop {
	side: "before" | "after" | "left" | "right";
	row: Unit;
	/** The block that a left or right drop goes beside: the row itself, or a block inside it if the row is columns. */
	target: Unit;
}

const maxColumns = 3;
const dragThreshold = 5;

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

/**
 * Finds where a block dropped at the pointer would go. The outer quarter of a block puts it beside
 * that block in columns, anywhere else puts it above or below the row, so blocks always line up.
 */
function findDrop(editor: Editor, x: number, y: number, item: DragItem): Drop | undefined {
	const rows = unitsOf(editor, editor.state.doc, 0);
	const row = rows.find(unit => y < unit.rect.bottom) ?? rows.at(-1);
	if (!row) {
		return undefined;
	}
	const isColumns = row.node.type.name === "columns";
	const target = isColumns
		? unitsOf(editor, row.node, row.pos + 1).reduce((best, unit) => Math.abs(x - (unit.rect.left + unit.rect.right) / 2) < Math.abs(x - (best.rect.left + best.rect.right) / 2) ? unit : best)
		: row;
	const fromSameColumns = isColumns && item.pos !== undefined && item.pos > row.pos && item.pos < row.pos + row.node.nodeSize;
	const canGoBeside = target.pos !== item.pos && item.node.type.name !== "columns" &&
		(!isColumns || fromSameColumns || row.node.childCount < maxColumns);
	if (canGoBeside && y >= row.rect.top) {
		const edge = Math.min(100, target.rect.width / 4);
		if (x < target.rect.left + edge) {
			return { side: "left", row, target };
		}
		if (x > target.rect.right - edge) {
			return { side: "right", row, target };
		}
	}
	if (row.pos === item.pos) {
		return undefined;
	}
	return { side: y < (row.rect.top + row.rect.bottom) / 2 ? "before" : "after", row, target };
}

function moveBlock(editor: Editor, drop: Drop, item: DragItem) {
	const { state } = editor;
	const tr = state.tr;
	if (item.pos !== undefined) {
		tr.delete(item.pos, item.pos + item.node.nodeSize);
	}
	const map = (pos: number) => tr.mapping.map(pos);
	const { side, row, target } = drop;
	let at: number;
	if (side === "before" || side === "after") {
		at = map(side === "before" ? row.pos : row.pos + row.node.nodeSize);
		tr.insert(at, item.node);
	} else if (target !== row) {
		at = map(side === "left" ? target.pos : target.pos + target.node.nodeSize);
		tr.insert(at, item.node);
	} else {
		const from = map(row.pos);
		const blocks = side === "left" ? [item.node, row.node] : [row.node, item.node];
		tr.replaceWith(from, map(row.pos + row.node.nodeSize), state.schema.nodes.columns.create(null, blocks));
		at = from + 1 + (side === "left" ? 0 : row.node.nodeSize);
	}
	tr.setSelection(item.pos === undefined ? TextSelection.near(tr.doc.resolve(at + 1)) : NodeSelection.create(tr.doc, at));
	editor.view.dispatch(tr.scrollIntoView());
	editor.view.focus();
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
			drop = findDrop(editor, event.clientX, event.clientY, dragged);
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
