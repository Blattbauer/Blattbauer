import type { Editor } from "@tiptap/core";

type TableCommand = "addRowAfter" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "toggleHeaderRow" | "toggleStripes";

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

/** Shows the buttons for rows and columns below the table the cursor is in, where they cover no points of a task. */
export function showTableTools(editor: Editor, sheet: HTMLElement, tools: HTMLElement) {
	for (const button of tools.querySelectorAll<HTMLButtonElement>("[data-table]")) {
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => editor.chain().focus()[button.dataset.table as TableCommand]().run());
	}
	const update = () => {
		const table = tableAtCursor(editor);
		tools.hidden = !table;
		if (table) {
			const header = table.querySelector("tr")?.querySelector(":scope > th") !== null;
			tools.querySelector("[data-table=toggleHeaderRow]")?.setAttribute("aria-pressed", String(header));
			tools.querySelector("[data-table=toggleStripes]")?.setAttribute("aria-pressed", String((table.querySelector("table") ?? table).hasAttribute("data-striped")));
			const rect = table.getBoundingClientRect();
			const sheetRect = sheet.getBoundingClientRect();
			tools.style.left = `${rect.right - sheetRect.left - tools.offsetWidth}px`;
			tools.style.top = `${rect.bottom - sheetRect.top + 6}px`;
		}
	};
	editor.on("transaction", update);
	window.addEventListener("resize", update);
}
