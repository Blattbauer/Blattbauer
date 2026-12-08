import type { Editor } from "@tiptap/core";

export function setAttrs(editor: Editor, getPos: () => number | undefined, attrs: Record<string, unknown>) {
	const pos = getPos();
	if (pos !== undefined) {
		editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...editor.state.doc.nodeAt(pos)?.attrs, ...attrs }));
	}
}

export function setData(element: HTMLElement, key: string, value: string | null | undefined) {
	if (value) {
		element.dataset[key] = value;
	} else {
		delete element.dataset[key];
	}
}

/** Follows a pointer drag on the window until the pointer is released. */
export function trackPointer(move: (event: PointerEvent) => void, up: () => void) {
	const release = () => {
		window.removeEventListener("pointermove", move);
		window.removeEventListener("pointerup", release);
		up();
	};
	window.addEventListener("pointermove", move);
	window.addEventListener("pointerup", release);
}

/** A button per value that shows whether its value is chosen; pressing one keeps the focus in the editor. */
export function toggleButtons<T extends string>(parent: HTMLElement, key: string, values: readonly T[], render: (button: HTMLButtonElement, value: T) => void, choose: (value: T) => void) {
	const buttons = values.map(value => {
		const button = parent.appendChild(document.createElement("button"));
		button.type = "button";
		render(button, value);
		button.dataset[key] = value;
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => choose(value));
		return button;
	});
	return { buttons, select: (chosen: readonly string[]) => buttons.forEach(button => button.setAttribute("aria-pressed", String(chosen.includes(button.dataset[key]!)))) };
}

export function icon(name: string) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "icon");
	svg.setAttribute("aria-hidden", "true");
	svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "use")).setAttribute("href", `#i-${name}`);
	return svg;
}
