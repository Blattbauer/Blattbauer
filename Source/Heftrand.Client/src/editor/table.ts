import type { Editor } from "@tiptap/core";
import { t } from "../i18n";
import { columnWidthAtCursor, type ColumnAlign } from "./extensions";
import { editValue } from "./popover";

type TableCommand = "addRowBefore" | "addRowAfter" | "addColumnBefore" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "deleteTable" | "toggleHeaderRow" | "toggleStripes" | "toggleBorderless" | "toggleVerticalCenter" | "toggleAnswerCell" | "mergeCells" | "splitCell" | "equalColumnWidths";

/** Finds the table around the cursor, because rows and columns are changed where the cursor is. */
export function tableAtCursor(editor: Editor): HTMLElement | undefined {
	const { $from } = editor.state.selection;
	for (let depth = $from.depth; depth > 0; depth--) {
		if ($from.node(depth).type.name === "table") {
			const dom = editor.view.nodeDOM($from.before(depth));
			return dom instanceof HTMLElement ? dom : undefined;
		}
	}
	return undefined;
}

function cellAtCursor(editor: Editor) {
	const { $from } = editor.state.selection;
	for (let depth = $from.depth; depth > 0; depth--) {
		const node = $from.node(depth);
		if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
			return node;
		}
	}
	return undefined;
}

/** Runs a menu item and closes its menu, keeping the cursor in the table for typing. */
function onMenuItem(button: HTMLButtonElement, action: (anchor: DOMRect) => void) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => {
		const menu = button.closest<HTMLElement>("[popover]")!;
		const anchor = document.querySelector(`[popovertarget="${menu.id}"]`)!.getBoundingClientRect();
		menu.hidePopover();
		action(anchor);
	});
}

/** Shows the menus for rows, columns and the table below the table the cursor is in, where they cover no points of a task. */
export function showTableTools(editor: Editor, sheet: HTMLElement, tools: HTMLElement) {
	for (const button of tools.querySelectorAll<HTMLButtonElement>("[popovertarget]")) {
		button.addEventListener("mousedown", event => event.preventDefault());
	}
	const items = (selector: string) => sheet.querySelectorAll<HTMLButtonElement>(`.table-menu ${selector}`);
	for (const button of items("[data-table]")) {
		onMenuItem(button, () => editor.chain().focus()[button.dataset.table as TableCommand]().run());
	}
	for (const button of items("[data-table-align]")) {
		onMenuItem(button, () => {
			const align = button.dataset.tableAlign as ColumnAlign;
			editor.chain().focus().setColumnAlign(align === "left" ? null : align).run();
		});
	}
	onMenuItem(items("[data-table-width]")[0], async anchor => {
		const value = await editValue(editor, anchor, {
			label: t("Column width in cm"),
			value: String(Math.round(columnWidthAtCursor(editor.state) * 10) / 10),
			hint: t("The other columns share the rest of the width."),
		});
		const cm = Number(value?.replace(",", "."));
		if (cm > 0) {
			editor.chain().focus().setColumnWidth(cm).run();
		}
	});
	const update = () => {
		const table = tableAtCursor(editor);
		tools.hidden = !table;
		if (table) {
			const header = table.querySelector("tr")?.querySelector(":scope > th") !== null;
			const element = table.querySelector("table") ?? table;
			items("[data-table=toggleHeaderRow]")[0].setAttribute("aria-pressed", String(header));
			items("[data-table=toggleStripes]")[0].setAttribute("aria-pressed", String(element.hasAttribute("data-striped")));
			items("[data-table=toggleBorderless]")[0].setAttribute("aria-pressed", String(element.hasAttribute("data-borderless")));
			items("[data-table=toggleVerticalCenter]")[0].setAttribute("aria-pressed", String(element.hasAttribute("data-valign")));
			const cell = cellAtCursor(editor);
			items("[data-table=toggleAnswerCell]")[0].setAttribute("aria-pressed", String(!!cell?.attrs.answer));
			items("[data-table=mergeCells]")[0].disabled = !editor.can().mergeCells();
			items("[data-table=splitCell]")[0].disabled = !editor.can().splitCell();
			const align: ColumnAlign = cell?.attrs.align ?? "left";
			for (const button of items("[data-table-align]")) {
				button.setAttribute("aria-pressed", String(button.dataset.tableAlign === align));
			}
			const rect = table.getBoundingClientRect();
			const sheetRect = sheet.getBoundingClientRect();
			tools.style.left = `${rect.right - sheetRect.left - tools.offsetWidth}px`;
			tools.style.top = `${rect.bottom - sheetRect.top + 6}px`;
		}
	};
	editor.on("transaction", update);
	window.addEventListener("resize", update);
	showAddHandles(editor, sheet);
}

/**
 * Shows a "+" at the bottom and the right edge of the table under the mouse, so adding a row or column at the end needs no menu.
 * The column "+" stays inside the table, because the block tools take the right margin of the sheet.
 */
function showAddHandles(editor: Editor, sheet: HTMLElement) {
	const addRow = sheet.querySelector<HTMLButtonElement>("#table-add-row")!;
	const addColumn = sheet.querySelector<HTMLButtonElement>("#table-add-column")!;
	let hovered: HTMLTableElement | undefined;
	const place = () => {
		const shown = !!hovered?.isConnected;
		addRow.hidden = addColumn.hidden = !shown;
		if (shown) {
			const rect = hovered!.getBoundingClientRect();
			const sheetRect = sheet.getBoundingClientRect();
			addRow.style.left = `${rect.left - sheetRect.left}px`;
			addRow.style.top = `${rect.bottom - sheetRect.top + 2}px`;
			addColumn.style.left = `${rect.right - sheetRect.left - addColumn.offsetWidth}px`;
			addColumn.style.top = `${rect.top - sheetRect.top + (rect.height - addColumn.offsetHeight) / 2}px`;
		}
	};
	/** The row "+" sits just below the table, so the mouse keeps it while it moves down to it. */
	const isNear = (table: HTMLTableElement, event: MouseEvent) => {
		const rect = table.getBoundingClientRect();
		return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom + 32;
	};
	sheet.addEventListener("mousemove", event => {
		const table = (event.target as Element).closest<HTMLTableElement>(".ProseMirror table");
		hovered = table ?? (hovered?.isConnected && isNear(hovered, event) ? hovered : undefined);
		place();
	});
	sheet.addEventListener("mouseleave", () => {
		hovered = undefined;
		place();
	});
	editor.on("transaction", place);
	const addAt = (cell: HTMLTableCellElement, add: "addRowAfter" | "addColumnAfter") =>
		editor.chain().focus().setTextSelection(editor.view.posAtDOM(cell, 0) + 1)[add]().run();
	for (const button of [addRow, addColumn]) {
		button.addEventListener("mousedown", event => event.preventDefault());
	}
	addRow.addEventListener("click", () => hovered && addAt([...hovered.rows].at(-1)!.cells[0], "addRowAfter"));
	addColumn.addEventListener("click", () => hovered && addAt([...hovered.rows[0].cells].at(-1)!, "addColumnAfter"));
}
