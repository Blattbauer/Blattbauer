import { Node, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { maxStampColumns, minStampColumns, stampCardModes } from "../format/markdown";
import { t } from "../i18n";

export interface StampCardTask {
	title: string;
	difficulty: number;
}

export interface StampCardSheet extends StampCardTask {
	tasks: StampCardTask[];
}

export interface StampCardContent {
	/** The color of the package, or empty for the header color of the worksheet. */
	color: string;
	/** The other worksheets of the folder, in the order of the package. */
	sheets: StampCardSheet[];
}

interface StampCardStorage {
	file: string | undefined;
	views: Set<() => void>;
}

declare module "@tiptap/core" {
	interface Storage {
		stampCard: StampCardStorage;
	}
}

type StampCardSource = (file: string) => Promise<StampCardContent>;

const noContent = (): StampCardContent => ({ color: "", sheets: [] });
let source: StampCardSource = async () => noContent();
const loads = new WeakMap<HTMLElement, Promise<void>>();

/** The other worksheets of the folder live in the repository, which the editor does not know, so the page tells it how to collect them. */
export function setStampCardSource(collect: StampCardSource) {
	source = collect;
}

/**
 * The worksheet the cards of an editor are on, which decides the folder they list, and fills them again.
 * A read-only sheet sets it before its editor draws the blocks, the open worksheet whenever it is loaded.
 */
export function setStampCardFile(editor: Editor, file: string | undefined) {
	editor.storage.stampCard.file = file;
	for (const refresh of editor.storage.stampCard.views) {
		refresh();
	}
}

/** Resolves once the cards in the element show the worksheets of their folder, so none prints empty. */
export async function stampCardsLoaded(root: HTMLElement) {
	await Promise.all([...root.querySelectorAll<HTMLElement>(".stamp-card")].map(card => loads.get(card)));
}

export interface StampTile {
	number: string;
	title: string;
	difficulty: number;
}

/** A single group with a tile per worksheet, or a group per worksheet with a tile per task, numbered by the place of the worksheet and the task. */
export function stampGroups(sheets: StampCardSheet[], per: string): { title: string; tiles: StampTile[] }[] {
	const groups = per === "task"
		? sheets.map((sheet, index) => ({ title: sheet.title, tiles: sheet.tasks.map((task, at) => ({ ...task, number: `${index + 1}.${at + 1}` })) }))
		: [{ title: "", tiles: sheets.map((sheet, index) => ({ title: sheet.title, difficulty: sheet.difficulty, number: String(index + 1) })) }];
	return groups.filter(group => group.tiles.length > 0);
}

export const StampCard = Node.create({
	name: "stampCard",
	group: "block",
	atom: true,
	addAttributes() {
		return { per: { default: "sheet" }, columns: { default: 3 } };
	},
	addStorage(): StampCardStorage {
		return { file: undefined, views: new Set() };
	},
	parseHTML() {
		return [{ tag: "div.stamp-card", getAttrs: element => ({ per: element.dataset.per ?? "sheet", columns: Number(element.dataset.columns) || 3 }) }];
	},
	renderHTML({ node }) {
		return ["div", { class: "stamp-card", "data-per": node.attrs.per, "data-columns": node.attrs.columns }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => stampCardView(node, getPos, editor);
	},
});

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement) => {
	const created = document.createElement(tag);
	created.className = className;
	parent?.append(created);
	return created;
};

function stampCardView(initial: PmNode, getPos: () => number | undefined, editor: Editor) {
	let node = initial;
	let content: StampCardContent | undefined;
	let request = 0;
	const setAttrs = (attrs: Record<string, unknown>) => {
		const pos = getPos();
		if (pos !== undefined) {
			editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
		}
	};
	const dom = element("div", "stamp-card");
	const tools = element("div", "stamp-card-tools", dom);
	tools.contentEditable = "false";
	tools.hidden = !editor.isEditable;
	const toggle = (label: string, attrs: Record<string, unknown>, title = "") => {
		const button = element("button", "", tools);
		button.type = "button";
		button.textContent = label;
		button.title = title;
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => setAttrs(attrs));
		return { button, attrs };
	};
	const perButtons = stampCardModes.map(per => toggle(per === "sheet" ? t("One field per worksheet") : t("One field per task"), { per }));
	element("span", "stamp-card-columns", tools).textContent = t("Columns");
	const columnButtons = Array.from({ length: maxStampColumns - minStampColumns + 1 }, (_, index) => minStampColumns + index)
		.map(columns => toggle(String(columns), { columns }, t("Number of columns")));
	const body = element("div", "stamp-card-body", dom);
	const groups = element("div", "stamp-card-groups", body);
	const hint = element("p", "stamp-card-hint", body);
	const show = () => {
		const { per, columns } = node.attrs;
		for (const { button, attrs } of [...perButtons, ...columnButtons]) {
			button.setAttribute("aria-pressed", String(Object.entries(attrs).every(([key, value]) => node.attrs[key] === value)));
		}
		dom.dataset.per = per;
		groups.style.setProperty("--columns", String(columns));
		if (content?.color) {
			body.dataset.color = content.color;
		} else {
			delete body.dataset.color;
		}
		const shown = stampGroups(content?.sheets ?? [], per);
		groups.replaceChildren(...shown.map(group => {
			const section = element("section", "stamp-card-group");
			if (group.title) {
				element("h3", "stamp-card-group-title", section).textContent = group.title;
			}
			const tiles = element("div", "stamp-card-tiles", section);
			tiles.append(...group.tiles.map(({ number, title: text, difficulty }) => {
				const tile = element("div", "stamp-tile");
				element("span", "stamp-tile-title", tile).textContent = text;
				if (difficulty) {
					element("span", "stamp-tile-difficulty stars", tile).dataset.difficulty = String(difficulty);
				}
				element("span", "stamp-tile-target", tile);
				element("span", "stamp-tile-number", tile).textContent = number;
				return tile;
			}));
			return section;
		}));
		hint.hidden = !content || shown.length > 0;
		hint.textContent = per === "task" ? t("The other worksheets of this folder have no tasks yet.") : t("There are no other worksheets in this folder yet.");
	};
	/** Only the last request shows, so a slow read of a worksheet opened before does not cover the one open now. */
	const load = () => {
		const file = editor.storage.stampCard.file;
		const current = ++request;
		loads.set(dom, (file ? source(file).catch(() => undefined) : Promise.resolve(undefined)).then(loaded => {
			if (current === request) {
				content = loaded ?? noContent();
				show();
			}
		}));
	};
	show();
	load();
	editor.storage.stampCard.views.add(load);
	return {
		dom,
		update: (updated: PmNode) => {
			if (updated.type !== node.type) {
				return false;
			}
			node = updated;
			show();
			return true;
		},
		stopEvent: (event: Event) => tools.contains(event.target as globalThis.Node),
		ignoreMutation: () => true,
		destroy: () => editor.storage.stampCard.views.delete(load),
	};
}
