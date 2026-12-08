/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

/** Puts the editor's real markup into the test document, because the modules look up their elements when they are loaded. */
export function loadPage() {
	const html = readFileSync(path.resolve("index.html"), "utf8");
	document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script[\s\S]*?<\/script>/g, "");
}

/** Adds what jsdom lacks and the editor needs: popovers, whose content jsdom only lets take focus while shown, modal dialogs, object URLs for images, and the layout of text ranges that ProseMirror measures to scroll, and to resize table columns on mouse moves, and scrolling the slash menu, and seeing every element, so lazily loaded images load at once. */
export function addMissingBrowserApis() {
	HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
		this.open = true;
	};
	HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement, value?: string) {
		this.open = false;
		this.returnValue = value ?? "";
	};
	let objects = 0;
	URL.createObjectURL ??= () => `blob:test/${++objects}`;
	HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
		this.dataset.popoverOpen = "";
	};
	HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
		delete this.dataset.popoverOpen;
	};
	const shownPopovers = document.createElement("style");
	shownPopovers.textContent = "[popover][data-popover-open] { display: block; }";
	document.head.append(shownPopovers);
	Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
	Range.prototype.getBoundingClientRect ??= () => new DOMRect();
	Element.prototype.scrollIntoView ??= () => undefined;
	document.elementFromPoint ??= () => null;
	globalThis.IntersectionObserver ??= class {
		callback: IntersectionObserverCallback;
		constructor(callback: IntersectionObserverCallback) {
			this.callback = callback;
		}
		observe(target: Element) {
			this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
		}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof IntersectionObserver;
}

export function press(element: Element, key: string, options: KeyboardEventInit = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
	element.dispatchEvent(event);
	return event;
}

export function fire(element: Element, type: "input" | "change") {
	element.dispatchEvent(new Event(type, { bubbles: true }));
}

export function element<T extends HTMLElement>(id: string) {
	return document.getElementById(id) as T;
}

export async function until(condition: () => boolean | undefined, what: string, status?: () => string | null) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}${status ? `. Status: ${status()}` : ""}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}
