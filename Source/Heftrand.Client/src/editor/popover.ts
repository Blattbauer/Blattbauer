import type { Editor } from "@tiptap/core";
import { maxGapWidth, minGapWidth } from "../format/markdown";
import { t } from "../i18n";

export interface EditOptions {
	label: string;
	value: string;
	placeholder?: string;
	hint?: string;
	preview?: (element: HTMLElement, value: string) => void;
	/** Offers a width in cm as well, or none when left out. */
	width?: number | null;
}

/**
 * Shows a popover to edit text of several lines next to the anchor, with a preview of what it draws.
 * Resolves with the text on Ctrl+Enter, Done or a click elsewhere, and with null on Escape.
 */
export function editText(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<string | null> {
	const popover = document.createElement("form");
	popover.className = "value-popover text-popover";
	popover.popover = "auto";
	const label = document.createElement("label");
	label.textContent = options.label;
	const input = document.createElement("textarea");
	input.value = options.value;
	input.rows = Math.min(14, Math.max(6, options.value.split("\n").length + 1));
	input.spellcheck = false;
	label.append(input);
	const preview = document.createElement("div");
	preview.className = "value-preview";
	const show = () => options.preview?.(preview, input.value);
	input.addEventListener("input", show);
	show();
	const hint = document.createElement("p");
	hint.className = "hint";
	hint.textContent = options.hint ?? "";
	const done = document.createElement("button");
	done.textContent = t("Done");
	popover.append(label, preview, hint, done);
	document.body.append(popover);

	let settle!: (value: string | null) => void;
	const result = new Promise<string | null>(resolve => settle = resolve);
	const close = (cancel: boolean) => {
		settle(cancel ? null : input.value);
		editor.view.focus();
		popover.hidePopover();
	};
	input.addEventListener("keydown", event => {
		if (event.key === "Escape" || (event.key === "Enter" && event.ctrlKey)) {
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
			settle(input.value);
		}
	});
	popover.showPopover();
	const below = anchor.bottom + 6;
	popover.style.top = `${Math.max(8, below + popover.offsetHeight > window.innerHeight ? anchor.top - popover.offsetHeight - 6 : below)}px`;
	popover.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - popover.offsetWidth - 8))}px`;
	input.focus();
	return result;
}

/** Shows a small editing popover for a value alone, see {@link editValueAndWidth}. */
export async function editValue(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<string | null> {
	return (await editValueAndWidth(editor, anchor, options))?.value ?? null;
}

/**
 * Shows a small editing popover next to the anchor. Resolves with the trimmed value and the width when the
 * teacher presses Enter or clicks elsewhere, so typing is never lost, and with null on Escape
 * or when the field is left empty.
 */
export function editValueAndWidth(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<{ value: string; width: number | null } | null> {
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
	const width = document.createElement("input");
	if (options.width !== undefined) {
		const widthLabel = document.createElement("label");
		widthLabel.className = "value-width";
		widthLabel.textContent = t("Width in cm");
		width.type = "number";
		width.min = String(minGapWidth);
		width.max = String(maxGapWidth);
		width.step = "0.5";
		width.placeholder = "auto";
		width.value = options.width ? String(options.width) : "";
		widthLabel.append(width);
		popover.append(widthLabel);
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

	let settle!: (result: { value: string; width: number | null } | null) => void;
	const result = new Promise<{ value: string; width: number | null } | null>(resolve => settle = resolve);
	const edited = () => {
		const value = input.value.trim();
		const cm = Number(width.value);
		return value ? { value, width: width.value && cm ? Math.min(maxGapWidth, Math.max(minGapWidth, Math.round(cm * 2) / 2)) : null } : null;
	};
	/**
	 * Settles before the asynchronous toggle event, so the caller edits the document before any further keystroke.
	 * Focuses the editor itself, because the browser would otherwise refocus it with the caret at the start.
	 */
	const close = (cancel: boolean) => {
		settle(cancel ? null : edited());
		editor.view.focus();
		popover.hidePopover();
	};
	for (const field of [input, width]) {
		field.addEventListener("keydown", event => {
			if (event.key === "Enter" || event.key === "Escape") {
				event.preventDefault();
				close(event.key === "Escape");
			}
		});
	}
	popover.addEventListener("submit", event => {
		event.preventDefault();
		close(false);
	});
	popover.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState === "closed") {
			popover.remove();
			settle(edited());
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
