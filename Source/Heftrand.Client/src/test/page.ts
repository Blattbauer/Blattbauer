/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

/** Puts the editor's real markup into the test document, because the modules look up their elements when they are loaded. */
export function loadPage() {
	const html = readFileSync(path.resolve("index.html"), "utf8");
	document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script[\s\S]*?<\/script>/g, "");
}

export function press(element: Element, key: string, options: KeyboardEventInit = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
	element.dispatchEvent(event);
	return event;
}

export function fire(element: Element, type: "input" | "change") {
	element.dispatchEvent(new Event(type, { bubbles: true }));
}
