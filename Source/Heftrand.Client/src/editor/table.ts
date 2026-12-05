import type { Editor } from "@tiptap/core";
import { t } from "../i18n";
import { columnWidthAtCursor, type ColumnAlign } from "./extensions";
import { editValue } from "./popover";

type TableCommand = "addRowAfter" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "toggleHeaderRow" | "toggleStripes" | "toggleBorderless" | "toggleVerticalCenter" | "equalColumnWidths";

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

function columnAlignAtCursor(editor: Editor): ColumnAlign {
	const { $from } = editor.state.selection;
	for (let depth = $from.depth; depth > 0; depth--) {
		const node = $from.node(depth);
		if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
			return node.attrs.align ?? "left";
		}
	}
	return "left";
}

/** Shows the buttons for rows and columns below the table the cursor is in, where they cover no points of a task. */
export function showTableTools(editor: Editor, sheet: HTMLElement, tools: HTMLElement) {
	for (const button of tools.querySelectorAll<HTMLButtonElement>("[data-table]")) {
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => editor.chain().focus()[button.dataset.table as TableCommand]().run());
	}
	for (const button of tools.querySelectorAll<HTMLButtonElement>("[data-table-align]")) {
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => {
			const align = button.dataset.tableAlign as ColumnAlign;
			editor.chain().focus().setColumnAlign(align === "left" ? null : align).run();
		});
	}
	const width = tools.querySelector<HTMLButtonElement>("[data-table-width]")!;
	width.addEventListener("mousedown", event => event.preventDefault());
	width.addEventListener("click", async () => {
		const value = await editValue(editor, width.getBoundingClientRect(), {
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
			tools.querySelector("[data-table=toggleHeaderRow]")?.setAttribute("aria-pressed", String(header));
			tools.querySelector("[data-table=toggleStripes]")?.setAttribute("aria-pressed", String(element.hasAttribute("data-striped")));
			tools.querySelector("[data-table=toggleBorderless]")?.setAttribute("aria-pressed", String(element.hasAttribute("data-borderless")));
			tools.querySelector("[data-table=toggleVerticalCenter]")?.setAttribute("aria-pressed", String(element.hasAttribute("data-valign")));
			const align = columnAlignAtCursor(editor);
			for (const button of tools.querySelectorAll<HTMLElement>("[data-table-align]")) {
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
}
