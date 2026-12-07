import type { Editor } from "@tiptap/core";

/**
 * Opens a menu of the groups of palette buttons at the cursor when "/" is typed into an empty paragraph, so a
 * block can be inserted without moving to the palette. The groups are read each time the menu opens, as the favorites
 * change. The text after the slash filters the entries by their label, and the slash and the filter are removed before
 * the chosen palette button is passed on. Returns the key handler, which the editor has to call first.
 */
export function enableSlashMenu(editor: Editor, groups: () => HTMLButtonElement[][], insert: (source: HTMLButtonElement) => void): (event: KeyboardEvent) => boolean {
	const menu = document.createElement("div");
	menu.className = "slash-menu";
	menu.popover = "manual";
	menu.setAttribute("role", "listbox");
	const sources = new Map<HTMLButtonElement, HTMLButtonElement>();
	let groupElements: HTMLElement[] = [];
	let buttons: HTMLButtonElement[] = [];
	const build = () => {
		sources.clear();
		groupElements = groups().map(sourceButtons => {
			const group = document.createElement("div");
			group.setAttribute("role", "group");
			group.append(...sourceButtons.map(source => {
				const button = document.createElement("button");
				button.setAttribute("role", "option");
				button.append(source.querySelector("svg")!.cloneNode(true), source.querySelector("span")!.cloneNode(true));
				button.addEventListener("mousedown", event => event.preventDefault());
				button.addEventListener("click", () => choose(button));
				sources.set(button, source);
				return button;
			}));
			return group;
		});
		buttons = [...sources.keys()];
		menu.replaceChildren(...groupElements);
	};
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
		insert(sources.get(button)!);
	};
	const filter = (query: string) => {
		for (const button of buttons) {
			button.hidden = !button.textContent!.toLowerCase().includes(query.toLowerCase());
		}
		for (const group of groupElements) {
			group.hidden = !group.querySelector("button:not([hidden])");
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
				build();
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
