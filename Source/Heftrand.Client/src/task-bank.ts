import type { JSONContent } from "@tiptap/core";
import { parseWorksheet } from "./format/markdown";
import { t } from "./i18n";
import type { Entry } from "./library";

export interface BankTask {
	entry: Entry;
	task: JSONContent;
}

export interface TaskFilter {
	query: string;
	subject: string;
	grade: string;
	topic: string;
}

const textOf = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textOf).join(" ");

/** The tasks of a worksheet, also those inside columns. */
export function tasksIn(entry: Entry, markdown: string): BankTask[] {
	const tasks: BankTask[] = [];
	const visit = (node: JSONContent) => node.type === "task" ? tasks.push({ entry, task: node }) : node.content?.forEach(visit);
	visit(parseWorksheet(markdown).content);
	return tasks;
}

export function firstLine(task: JSONContent): string {
	return textOf(task.content?.[0] ?? {}).replace(/\s+/g, " ").trim();
}

const matchesSheet = (entry: Entry, filter: TaskFilter) => (!filter.subject || entry.subject === filter.subject)
	&& (!filter.grade || entry.grade === filter.grade)
	&& (!filter.topic || entry.topics.includes(filter.topic));

export function matchesTask({ entry, task }: BankTask, filter: TaskFilter): boolean {
	const query = filter.query.trim().toLowerCase();
	return matchesSheet(entry, filter) && (!query || [textOf(task), entry.title].some(text => text.toLowerCase().includes(query)));
}

const sourceOf = (entry: Entry) => [entry.subject, entry.grade && t("Grade {grade}", { grade: entry.grade })].filter(Boolean);

/** The copy starts no new numbering, since where the source restarted it says nothing about the new worksheet. */
const copyOf = (task: JSONContent): JSONContent => structuredClone({ ...task, attrs: { ...task.attrs, restart: false } });

/**
 * Resolves with a copy of the chosen task, or null when the teacher closes the picker.
 * It lists the worksheets first, so a large library does not open as one long list of tasks; a search finds tasks across all of them.
 */
export function pickTask(tasks: BankTask[]): Promise<JSONContent | null> {
	const sheets = [...new Set(tasks.map(({ entry }) => entry))];
	let sheet: Entry | undefined;
	const dialog = document.createElement("dialog");
	dialog.className = "task-bank";
	const header = dialog.appendChild(document.createElement("header"));
	const back = header.appendChild(document.createElement("button"));
	back.type = "button";
	back.className = "icon-button task-bank-back";
	back.title = t("All worksheets");
	back.innerHTML = `<svg class="icon"><use href="#i-chevron"/></svg>`;
	const search = header.appendChild(document.createElement("input"));
	search.type = "search";
	search.placeholder = t("Search tasks and worksheets");
	search.autocomplete = "off";
	const close = header.appendChild(document.createElement("button"));
	close.type = "button";
	close.className = "icon-button";
	close.title = t("Close (Esc)");
	close.innerHTML = `<svg class="icon"><use href="#i-close"/></svg>`;
	const filters = dialog.appendChild(document.createElement("div"));
	filters.className = "task-bank-filters";
	const select = (all: string, values: string[]) => {
		const element = filters.appendChild(document.createElement("select"));
		const known = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
		element.append(new Option(all, ""), ...known.map(value => new Option(value, value)));
		element.hidden = known.length === 0;
		return element;
	};
	const subject = select(t("All subjects"), tasks.map(({ entry }) => entry.subject));
	const grade = select(t("All grades"), tasks.map(({ entry }) => entry.grade));
	const topic = select(t("All topics"), tasks.flatMap(({ entry }) => entry.topics));
	const list = dialog.appendChild(document.createElement("ul"));
	list.className = "task-bank-list";
	document.body.append(dialog);
	const row = (line: string, count: string, source: string[], choose: () => void) => {
		const button = document.createElement("button");
		button.type = "button";
		const first = button.appendChild(document.createElement("span"));
		first.className = "task-bank-line";
		first.textContent = line;
		if (count) {
			const label = button.appendChild(document.createElement("span"));
			label.className = "task-bank-points";
			label.textContent = count;
		}
		button.appendChild(document.createElement("small")).textContent = source.join(" · ");
		button.addEventListener("click", choose);
		const item = document.createElement("li");
		item.append(button);
		return item;
	};
	return new Promise(resolve => {
		const finish = (result: JSONContent | null) => {
			resolve(result);
			dialog.close();
			dialog.remove();
		};
		const show = () => {
			const filter = { query: search.value, subject: subject.value, grade: grade.value, topic: topic.value };
			back.hidden = !sheet;
			filters.hidden = Boolean(sheet);
			search.placeholder = sheet ? t("Search the tasks of {title}", { title: sheet.title }) : t("Search tasks and worksheets");
			if (!sheet && !filter.query.trim()) {
				list.dataset.empty = tasks.length === 0 ? t("No other worksheet has tasks yet.") : t("No worksheet matches these filters.");
				list.replaceChildren(...sheets.filter(entry => matchesSheet(entry, filter)).map(entry => {
					const count = tasks.filter(task => task.entry === entry).length;
					return row(entry.title, count === 1 ? t("1 task") : t("{count} tasks", { count }), sourceOf(entry), () => {
						sheet = entry;
						search.value = "";
						show();
						search.focus();
					});
				}));
				return;
			}
			list.dataset.empty = t("No task matches these filters.");
			list.replaceChildren(...tasks.filter(task => (!sheet || task.entry === sheet) && matchesTask(task, filter)).map(({ entry, task }) => {
				const points = Number(task.attrs?.points) || 0;
				const count = points > 0 ? `${points} ${task.attrs?.label ?? ""}`.trim() : "";
				return row(firstLine(task) || t("Task"), count, sheet ? [] : [entry.title, ...sourceOf(entry)], () => finish(copyOf(task)));
			}));
		};
		back.addEventListener("click", () => {
			sheet = undefined;
			search.value = "";
			show();
			search.focus();
		});
		search.addEventListener("input", show);
		for (const element of [subject, grade, topic]) {
			element.addEventListener("change", show);
		}
		close.addEventListener("click", () => finish(null));
		dialog.addEventListener("cancel", event => {
			event.preventDefault();
			finish(null);
		});
		show();
		dialog.showModal();
		search.focus();
	});
}
