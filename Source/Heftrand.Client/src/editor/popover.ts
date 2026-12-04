import type { Editor } from "@tiptap/core";
import { t } from "../i18n";

export interface EditOptions {
	label: string;
	value: string;
	placeholder?: string;
	hint?: string;
	preview?: (element: HTMLElement, value: string) => void;
}

/**
 * Shows a small editing popover next to the anchor. Resolves with the trimmed value when the
 * teacher presses Enter or clicks elsewhere, so typing is never lost, and with null on Escape
 * or when the field is left empty.
 */
export function editValue(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<string | null> {
	const popover = document.createElement("form");
	popover.className = "value-popover";
	popover.popover = "auto";
	const label = document.createElement("label");
	label.textContent = options.label;
	const input = document.createElement("input");
	input.value = options.value;
	input.placeholder = options.placeholder ?? "";
	input.autocomplete = "off";
	input.spellcheck = false;
	label.append(input);
	popover.append(label);
	if (options.preview) {
		const preview = document.createElement("div");
		preview.className = "value-preview";
		preview.dataset.empty = t("Preview");
		const show = () => options.preview!(preview, input.value);
		input.addEventListener("input", show);
		show();
		popover.append(preview);
	}
	if (options.hint) {
		const hint = document.createElement("p");
		hint.className = "hint";
		hint.textContent = options.hint;
		popover.append(hint);
	}
	const done = document.createElement("button");
	done.textContent = t("Done");
	popover.append(done);
	document.body.append(popover);

	let settle!: (value: string | null) => void;
	const result = new Promise<string | null>(resolve => settle = resolve);
	/**
	 * Settles before the asynchronous toggle event, so the caller edits the document before any further keystroke.
	 * Focuses the editor itself, because the browser would otherwise refocus it with the caret at the start.
	 */
	const close = (cancel: boolean) => {
		settle(cancel ? null : input.value.trim() || null);
		editor.view.focus();
		popover.hidePopover();
	};
	input.addEventListener("keydown", event => {
		if (event.key === "Enter" || event.key === "Escape") {
			event.preventDefault();
			close(event.key === "Escape");
		}
	});
	popover.addEventListener("submit", event => {
		event.preventDefault();
		close(false);
	});
	popover.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState === "closed") {
			popover.remove();
			settle(input.value.trim() || null);
		}
	});
	popover.showPopover();
	const below = anchor.bottom + 6;
	popover.style.top = `${below + popover.offsetHeight > window.innerHeight ? anchor.top - popover.offsetHeight - 6 : below}px`;
	popover.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - popover.offsetWidth - 8))}px`;
	input.focus();
	input.select();
	return result;
}
