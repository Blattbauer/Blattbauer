import type { Editor } from "@tiptap/core";

/**
 * Opens a menu of the given palette buttons at the cursor when "/" is typed into an empty paragraph, so a block can be
 * inserted without moving to the palette. The text after the slash filters the blocks by their label, and the slash
 * and the filter are removed before the block is inserted. Returns the key handler, which the editor has to call first.
 */
export function enableSlashMenu(editor: Editor, blocks: HTMLButtonElement[], insert: (command: string) => void): (event: KeyboardEvent) => boolean {
	const menu = document.createElement("div");
	menu.className = "slash-menu";
	menu.popover = "manual";
	menu.setAttribute("role", "listbox");
	const buttons = blocks.map(block => {
		const button = document.createElement("button");
		button.setAttribute("role", "option");
		button.dataset.slashCommand = block.dataset.command;
		button.append(block.querySelector("svg")!.cloneNode(true), block.querySelector("span")!.cloneNode(true));
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => choose(button));
		return button;
	});
	menu.append(...buttons);
	document.body.append(menu);

	/** Where the paragraph with the slash starts, or null while the menu is closed. */
	let start: number | null = null;
	let active = 0;
	const shown = () => buttons.filter(button => !button.hidden);
	const select = (index: number) => {
		const options = shown();
		active = (index + options.length) % options.length;
		options.forEach((button, i) => button.setAttribute("aria-selected", String(i === active)));
		options[active].scrollIntoView({ block: "nearest" });
	};
	const close = () => {
		start = null;
		menu.hidePopover();
	};
	const choose = (button: HTMLButtonElement) => {
		const from = start!;
		close();
		editor.chain().focus().deleteRange({ from, to: editor.state.selection.from }).run();
		insert(button.dataset.slashCommand!);
	};
	const filter = (query: string) => {
		for (const button of buttons) {
			button.hidden = !button.textContent!.toLowerCase().includes(query.toLowerCase());
		}
		if (shown().length === 0) {
			close();
			return;
		}
		select(0);
	};

	editor.on("transaction", ({ transaction }) => {
		const { $from, empty } = editor.state.selection;
		const text = empty && $from.parent.type.name === "paragraph" && $from.parentOffset === $from.parent.content.size ? $from.parent.textContent : "";
		if (start === null) {
			if (transaction.docChanged && text === "/") {
				start = $from.start();
				menu.showPopover();
				filter("");
				const { left, top, bottom } = editor.view.coordsAtPos(start);
				menu.style.top = `${bottom + 6 + menu.offsetHeight > window.innerHeight ? top - menu.offsetHeight - 6 : bottom + 6}px`;
				menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - menu.offsetWidth - 8))}px`;
			}
		} else if ($from.start() !== start || !text.startsWith("/")) {
			close();
		} else {
			filter(text.slice(1));
		}
	});
	editor.on("blur", close);

	return event => {
		if (start === null) {
			return false;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			select(active + (event.key === "ArrowDown" ? 1 : -1));
		} else if (event.key === "Enter") {
			choose(shown()[active]);
		} else if (event.key === "Escape") {
			close();
		} else {
			return false;
		}
		return true;
	};
}
