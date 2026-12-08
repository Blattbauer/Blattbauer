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

export function icon(name: string) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "icon");
	svg.setAttribute("aria-hidden", "true");
	svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "use")).setAttribute("href", `#i-${name}`);
	return svg;
}
