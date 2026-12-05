import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

/**
 * Shows the tools for the selected text just above the selection, or below it where the toolbar of the page would
 * cover them. They hide when the selection collapses or is no text, when the editor loses the focus and while the
 * selection is scrolled out of view.
 */
export function enableTextTools(editor: Editor, tools: HTMLElement) {
	let selected = false;
	const place = () => {
		const { from, to } = editor.state.selection;
		const start = selected ? editor.view.coordsAtPos(from) : undefined;
		const end = selected ? editor.view.coordsAtPos(to) : undefined;
		const top = document.querySelector(".toolbar")!.getBoundingClientRect().bottom;
		tools.hidden = !start || !end || end.bottom < top || start.top > window.innerHeight;
		if (tools.hidden) {
			return;
		}
		const above = start!.top - tools.offsetHeight - 6;
		tools.style.top = `${above >= top ? above : end!.bottom + 6}px`;
		tools.style.left = `${Math.max(8, Math.min(start!.left, window.innerWidth - tools.offsetWidth - 8))}px`;
	};
	const update = () => {
		const { selection } = editor.state;
		selected = selection instanceof TextSelection && !selection.empty;
		place();
	};
	editor.on("transaction", update);
	editor.on("focus", update);
	editor.on("blur", () => {
		selected = false;
		place();
	});
	window.addEventListener("scroll", place, { capture: true, passive: true });
	window.addEventListener("resize", place);
}
