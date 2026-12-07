import type { JSONContent } from "@tiptap/core";
import { t } from "../i18n";

export interface Template {
	name: string;
	group: string;
	/** Words that find the template by its topic; they are only searched, never shown. */
	keywords: string;
	preview: string;
	content: JSONContent;
}

/** Its templates lie as a row above the search results and the groups, so an empty figure is always one click away. */
const startGroup = "Start empty";
const recentCount = 3;

/**
 * Fills the popover with a search, the templates used last and all templates by group. The search matches names, in English
 * and in the chosen language, groups and keywords. Enter in the search inserts the first template found, and the arrow keys go through the templates in order and
 * back up into the search. Each time the menu opens, the search starts empty and has the focus.
 */
export function enableTemplateMenu(menu: HTMLElement, templates: Template[], placeholder: string, insert: (content: JSONContent) => void) {
	const recentKey = `blattbauer.recent.${menu.id}`;
	const search = document.createElement("input");
	search.type = "search";
	search.autocomplete = "off";
	search.className = "template-search";
	const start = document.createElement("div");
	start.className = "template-start";
	const list = document.createElement("div");
	list.className = "template-list";
	const keys = document.createElement("p");
	keys.className = "template-keys";
	menu.append(search, start, list, keys);

	const recentNames = (): string[] => JSON.parse(localStorage.getItem(recentKey) ?? "[]");
	const heading = (text: string) => {
		const title = document.createElement("h3");
		title.textContent = text;
		return title;
	};
	const button = (template: Template, note = "") => {
		const choose = document.createElement("button");
		choose.type = "button";
		choose.className = "template";
		const preview = choose.appendChild(document.createElement("span"));
		preview.className = "figure-preview";
		preview.innerHTML = template.preview;
		choose.appendChild(document.createElement("span")).textContent = t(template.name);
		if (note) {
			choose.appendChild(document.createElement("small")).textContent = note;
		}
		choose.addEventListener("mousedown", event => event.preventDefault());
		choose.addEventListener("click", () => {
			localStorage.setItem(recentKey, JSON.stringify([template.name, ...recentNames().filter(name => name !== template.name)].slice(0, recentCount)));
			menu.hidePopover();
			insert(template.content);
		});
		return choose;
	};
	const show = () => {
		const query = search.value.trim().toLowerCase();
		const found = templates.filter(template => [template.name, t(template.name), t(template.group), template.keywords].join(" ").toLowerCase().includes(query));
		const starts = found.filter(template => template.group === startGroup);
		const others = found.filter(template => template.group !== startGroup);
		const row = document.createElement("div");
		row.className = "template-row";
		row.append(...starts.map(template => button(template)));
		start.replaceChildren(heading(t(startGroup)), row);
		start.hidden = starts.length === 0;
		if (query) {
			const none = document.createElement("p");
			none.className = "hint";
			none.textContent = t("No template found");
			list.replaceChildren(...others.length ? [heading(t("{count} found", { count: others.length })), ...others.map(template => button(template, t(template.group)))] : found.length ? [] : [none]);
		} else {
			const used = recentNames().flatMap(name => others.filter(template => template.name === name));
			list.replaceChildren(
				...used.length ? [heading(t("Recently used")), ...used.map(template => button(template))] : [],
				...[...new Set(others.map(template => template.group))].flatMap(group => [heading(t(group)), ...others.filter(template => template.group === group).map(template => button(template))]),
			);
		}
		menu.querySelector(".template")?.classList.toggle("first", query !== "");
	};
	const reset = () => {
		search.value = "";
		search.placeholder = t(placeholder);
		search.setAttribute("aria-label", t(placeholder));
		keys.textContent = t("↑ ↓ choose · Enter insert · Esc close");
		show();
	};
	reset();

	search.addEventListener("input", show);
	menu.addEventListener("beforetoggle", event => {
		if ((event as ToggleEvent).newState === "open") {
			reset();
		}
	});
	menu.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState === "open") {
			search.focus();
		}
	});
	menu.addEventListener("keydown", event => {
		const buttons = [...menu.querySelectorAll<HTMLButtonElement>(".template")];
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const step = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[event.key];
		if (event.target === search && (event.key === "Enter" || event.key === "ArrowDown") && buttons.length) {
			event.preventDefault();
			if (event.key === "Enter") {
				buttons[0].click();
			} else {
				buttons[0].focus();
			}
		} else if (step && index >= 0) {
			event.preventDefault();
			(index + step < 0 ? search : buttons[Math.min(buttons.length - 1, index + step)]).focus();
		}
	});
}
