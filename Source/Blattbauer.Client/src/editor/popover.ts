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
	/** Offers a checkbox to leave out the line, or none when left out. */
	line?: boolean;
	/** Resolves with an empty value instead of null, so emptying the field can remove a setting. */
	optional?: boolean;
	/** Loads a richer field that replaces the text input and the preview, or returns null to keep them. */
	field?: () => Promise<RichField> | null;
	/** Offers a button that puts a formula from this richer field between `$` signs at the cursor of the text input. */
	formula?: () => Promise<RichField> | null;
}

export type Field = HTMLElement & { value: string; select(): void };

export interface Edited {
	value: string;
	width: number | null;
	line: boolean;
}

/** A field that edits the value as it looks, like the visual formula editor. */
export interface RichField {
	label: string;
	/** Creates the field, what is shown below it and, if not the field, what to focus first. */
	create: (value: string) => { field: Field; below?: HTMLElement; focus?: Field };
}

/** Shows a small editing popover for a value alone, see {@link editValueAndWidth}. */
export async function editValue(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<string | null> {
	return (await editValueAndWidth(editor, anchor, options))?.value ?? null;
}

/** Shows the popover once the richer field has loaded, or with the text input when it does not load. */
export function editValueAndWidth(editor: Editor, anchor: DOMRect, options: EditOptions): Promise<Edited | null> {
	const rich = options.field?.();
	return rich ? rich.then(field => showEditor(editor, anchor, options, field), () => showEditor(editor, anchor, options)) : showEditor(editor, anchor, options);
}

/**
 * Shows a small editing popover next to the anchor. Resolves with the trimmed value and the width when the
 * teacher presses Enter or clicks elsewhere, so typing is never lost, and with null on Escape
 * or when the field is left empty and not optional.
 */
function showEditor(editor: Editor, anchor: DOMRect, options: EditOptions, rich?: RichField): Promise<Edited | null> {
	const popover = document.createElement("form");
	popover.className = "value-popover";
	popover.popover = "auto";
	const label = document.createElement("label");
	label.textContent = rich?.label ?? options.label;
	const { field: input, below: extra, focus = input } = rich?.create(options.value) ?? { field: textInput(options) };
	label.append(input);
	popover.append(label);
	if (extra) {
		popover.append(extra);
	}
	if (options.formula && !rich) {
		popover.append(formulaInsert(input as HTMLInputElement, options.formula));
	}
	if (options.preview && !rich) {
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
	const lineless = document.createElement("input");
	lineless.type = "checkbox";
	lineless.checked = options.line === false;
	if (options.line !== undefined) {
		const linelessLabel = document.createElement("label");
		linelessLabel.className = "value-line";
		linelessLabel.append(lineless, t("Without line"));
		popover.append(linelessLabel);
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
	/** Inside an open modal dialog, since everything outside it cannot be used. */
	(document.querySelector("dialog[open]") ?? document.body).append(popover);

	let settle!: (result: Edited | null) => void;
	const result = new Promise<Edited | null>(resolve => settle = resolve);
	const edited = () => {
		const value = input.value.trim();
		const cm = Number(width.value);
		return value || options.optional ? { value, width: width.value && cm ? Math.min(maxGapWidth, Math.max(minGapWidth, Math.round(cm * 2) / 2)) : null, line: !lineless.checked } : null;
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
	/** Listens while capturing, so a richer field cannot use Enter and Escape for itself. Buttons and disclosures keep Enter. */
	popover.addEventListener("keydown", event => {
		if ((event.key === "Escape" || event.key === "Enter" && !(event.target as Element).closest("button, summary")) && !(event.target as Element).closest(".formula-insert")) {
			event.preventDefault();
			close(event.key === "Escape");
		}
	}, true);
	popover.addEventListener("submit", event => {
		event.preventDefault();
		close(false);
	});
	popover.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState === "closed") {
			settle(edited());
			popover.remove();
		}
	});
	popover.showPopover();
	const below = anchor.bottom + 6;
	popover.style.top = `${below + popover.offsetHeight > window.innerHeight ? anchor.top - popover.offsetHeight - 6 : below}px`;
	popover.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - popover.offsetWidth - 8))}px`;
	focus.focus();
	focus.select();
	return result;
}

/**
 * Edits a formula below the text input, so an answer can mix text and formulas, and puts it at the cursor with Enter or the button.
 * Escape goes back to the text input without it. Where the richer field does not load, the `$` signs go in with the cursor between them.
 * Catches the change of the visual field, which would otherwise confirm the whole popover.
 */
function formulaInsert(input: HTMLInputElement, load: () => Promise<RichField> | null): HTMLElement {
	const container = document.createElement("div");
	container.className = "value-formula";
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = t("Insert formula");
	container.append(button);
	const insert = (latex: string) => {
		const start = input.selectionStart ?? input.value.length;
		input.setRangeText(`$${latex}$`, start, input.selectionEnd ?? start, "end");
		if (!latex) {
			input.setSelectionRange(start + 1, start + 1);
		}
		input.dispatchEvent(new Event("input"));
		input.focus();
	};
	button.addEventListener("click", async () => {
		const rich = await load()?.catch(() => null);
		if (!rich) {
			insert("");
			return;
		}
		const { field, below } = rich.create("");
		const area = document.createElement("div");
		area.className = "formula-insert";
		const label = document.createElement("label");
		label.textContent = rich.label;
		label.append(field);
		const confirm = document.createElement("button");
		confirm.type = "button";
		confirm.textContent = t("Insert");
		area.append(label, ...below ? [below] : [], confirm);
		const finish = (keep: boolean) => {
			if (!area.isConnected) {
				return;
			}
			const latex = field.value;
			container.replaceChildren(button);
			if (keep && latex) {
				insert(latex);
			} else {
				input.focus();
			}
		};
		area.addEventListener("keydown", event => {
			if (event.key === "Escape" || event.key === "Enter" && !(event.target as Element).closest("button, summary")) {
				event.preventDefault();
				finish(event.key === "Enter");
			}
		}, true);
		area.addEventListener("change", event => {
			if (event.target === field) {
				event.stopPropagation();
				if (document.activeElement === field) {
					finish(true);
				}
			}
		}, true);
		confirm.addEventListener("click", () => finish(true));
		container.replaceChildren(area);
		field.focus();
	});
	return container;
}

function textInput(options: EditOptions): Field {
	const input = document.createElement("input");
	input.value = options.value;
	input.placeholder = options.placeholder ?? "";
	input.autocomplete = "off";
	input.spellcheck = false;
	return input;
}
