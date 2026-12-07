import { t } from "./i18n";

/** A building block of a footer, stored as `{name}` in its text. */
export interface FooterBlock {
	name: string;
	label: string;
	/** What the preview shows in its place. */
	example: string;
}

export function pageBlocks(): FooterBlock[] {
	return [
		{ name: "page", label: t("page number"), example: "3" },
		{ name: "pages", label: t("number of pages"), example: "4" },
		{ name: "date", label: t("date of printing"), example: new Date().toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" }) },
	];
}

export function packageBlocks(): FooterBlock[] {
	const [page, pages, date] = pageBlocks();
	return [page, { ...pages, example: "12" }, { name: "worksheet", label: t("sheet number"), example: "2" }, { name: "worksheets", label: t("number of sheets"), example: "5" }, date];
}

/**
 * Shows the footer text of the input with its blocks as labeled marks instead of codes, with buttons that insert them and a preview of the bottom of a page.
 * The hidden input keeps the text and gets its `input` and `change` events, so the code that reads and saves it stays the same.
 * Returns how to show the text again after it was set from outside, which a popover around the field does by itself when it opens.
 */
export function footerField(input: HTMLInputElement, blocks: FooterBlock[]): () => void {
	const field = document.createElement("div");
	field.className = "footer-field";
	field.contentEditable = "true";
	field.setAttribute("role", "textbox");
	field.dataset.placeholder = t("Text of the footer");
	field.setAttribute("aria-labelledby", input.getAttribute("aria-labelledby") ?? "");
	const insert = document.createElement("div");
	insert.className = "footer-blocks";
	const preview = document.createElement("div");
	preview.className = "footer-preview";
	preview.setAttribute("aria-hidden", "true");
	const previewText = document.createElement("span");
	preview.append(previewText);
	input.hidden = true;
	input.after(field, insert, preview);

	const mark = (block: FooterBlock) => {
		const element = document.createElement("span");
		element.className = "footer-block";
		element.contentEditable = "false";
		element.dataset.block = block.name;
		element.textContent = block.label;
		element.title = t("Click to remove");
		return element;
	};
	const text = () => [...field.childNodes].map(node => node instanceof HTMLElement && node.dataset.block ? `{${node.dataset.block}}` : node.textContent).join("").replace(/\s+/g, " ");
	const showPreview = () => {
		previewText.textContent = input.value.replace(/\{(\w+)\}/g, (code, name: string) => blocks.find(block => block.name === name)?.example ?? code);
	};
	const show = () => {
		if (document.activeElement === field) {
			return;
		}
		field.replaceChildren(...input.value.split(/(\{\w+\})/).filter(Boolean).map(part => {
			const block = blocks.find(known => `{${known.name}}` === part);
			return block ? mark(block) : document.createTextNode(part);
		}));
		showPreview();
	};
	const changed = () => {
		input.value = text();
		input.dispatchEvent(new Event("input", { bubbles: true }));
		showPreview();
	};

	insert.append(...blocks.map(block => {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = `+ ${block.label}`;
		// Keeps the cursor in the field, where the block goes.
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => {
			const selection = getSelection();
			const range = selection && selection.rangeCount > 0 && field.contains(selection.getRangeAt(0).commonAncestorContainer) ? selection.getRangeAt(0) : undefined;
			const element = mark(block);
			if (range) {
				range.deleteContents();
				range.insertNode(element);
				range.setStartAfter(element);
				range.collapse(true);
			} else {
				field.append(element);
			}
			changed();
			input.dispatchEvent(new Event("change", { bubbles: true }));
		});
		return button;
	}));
	field.addEventListener("input", changed);
	field.addEventListener("blur", () => input.dispatchEvent(new Event("change", { bubbles: true })));
	field.addEventListener("click", event => {
		if ((event.target as HTMLElement).dataset.block) {
			(event.target as HTMLElement).remove();
			changed();
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}
	});
	field.addEventListener("keydown", event => {
		if (event.key === "Enter") {
			event.preventDefault();
		}
	});
	field.addEventListener("paste", event => {
		event.preventDefault();
		document.execCommand("insertText", false, event.clipboardData?.getData("text/plain").replace(/\s+/g, " ") ?? "");
	});
	// The text is set from outside while the menu is closed, so it is shown again when the menu opens.
	input.closest("[popover]")?.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState === "open") {
			show();
		}
	});
	show();
	return show;
}
