import { folderOf } from "./details";
import { t } from "./i18n";

export interface Entry {
	file: string;
	folder: string;
	title: string;
	subject: string;
	grade: string;
	difficulty: string;
	topics: string[];
	description: string;
}

type Facet = "grade" | "difficulty" | "topic";

const difficulties: Record<string, string> = { 1: t("Easy"), 2: t("Medium"), 3: t("Hard") };
const library = document.getElementById("library")!;
const search = document.getElementById("library-search") as HTMLInputElement;
const filters = document.getElementById("library-filters")!;
const folders = document.getElementById("library-folders")!;
const list = document.getElementById("library-list")!;
const newButton = document.getElementById("library-new")!;
const newLabel = document.getElementById("library-new-label")!;
const selected: Record<Facet, Set<string>> = { grade: new Set(), difficulty: new Set(), topic: new Set() };
let entries: Entry[] = [];
let current: string | undefined;
let folder = "";
let actions: LibraryActions = { open: () => undefined, create: () => undefined, copy: () => undefined, delete: () => undefined };

export interface LibraryActions {
	open(file: string): void;
	/** Creates a worksheet in the folder selected in the library, or at the top when all worksheets are shown. */
	create(folder: string): void;
	copy(file: string): void;
	delete(file: string): void;
}

export function entryOf(file: string, meta: Record<string, unknown>): Entry {
	const text = (value: unknown) => value === undefined || value === null ? "" : String(value);
	const name = file.slice(file.lastIndexOf("/") + 1).replace(/\.md$/, "");
	return {
		file,
		folder: folderOf(file),
		title: text(meta.title) || name,
		subject: text(meta.subject),
		grade: text(meta.grade),
		difficulty: text(meta.difficulty),
		topics: Array.isArray(meta.topics) ? meta.topics.map(String) : meta.topics ? [String(meta.topics)] : [],
		description: text(meta.description),
	};
}

export function isLibraryOpen(): boolean {
	return !library.hidden;
}

export function showLibrary(all: Entry[], currentFile: string | undefined, libraryActions: LibraryActions) {
	actions = libraryActions;
	library.hidden = false;
	updateLibrary(all, currentFile);
	search.focus();
}

export function hideLibrary() {
	library.hidden = true;
}

export function updateLibrary(all: Entry[], currentFile: string | undefined) {
	entries = all;
	current = currentFile;
	if (isLibraryOpen()) {
		render();
	}
}

function render() {
	showFilters();
	showFolders();
	showEntries();
}

function showFilters() {
	const grades = unique(entries.map(entry => entry.grade)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
	const topics = unique(entries.flatMap(entry => entry.topics)).sort((a, b) => a.localeCompare(b));
	filters.replaceChildren(
		...filterGroup(t("Grade"), "grade", grades.map(grade => [grade, grade])),
		...filterGroup(t("Difficulty"), "difficulty", Object.entries(difficulties)),
		...filterGroup(t("Topics"), "topic", topics.map(topic => [topic, topic])),
	);
}

function filterGroup(label: string, facet: Facet, values: [string, string][]): HTMLElement[] {
	for (const value of selected[facet]) {
		if (!values.some(([known]) => known === value)) {
			selected[facet].delete(value);
		}
	}
	if (values.length === 0) {
		return [];
	}
	const group = document.createElement("div");
	group.className = "filter-group";
	group.append(label);
	for (const [value, text] of values) {
		const button = document.createElement("button");
		button.textContent = text;
		button.setAttribute("aria-pressed", String(selected[facet].has(value)));
		button.addEventListener("click", () => {
			if (!selected[facet].delete(value)) {
				selected[facet].add(value);
			}
			render();
		});
		group.append(button);
	}
	return [group];
}

function showFolders() {
	const paths = unique(entries.flatMap(entry => ancestors(entry.folder))).sort((a, b) => a.localeCompare(b));
	if (folder && !paths.includes(folder)) {
		folder = "";
	}
	folders.replaceChildren(folderButton("", t("All worksheets"), 0), ...paths.map(path => folderButton(path, path.slice(path.lastIndexOf("/") + 1), path.split("/").length)));
	newLabel.textContent = folder ? t("New in {folder}", { folder: folder.slice(folder.lastIndexOf("/") + 1) }) : t("New worksheet");
	newButton.title = folder ? t("Create a worksheet in {folder}", { folder }) : t("Create a worksheet");
}

function folderButton(path: string, label: string, depth: number): HTMLButtonElement {
	const button = document.createElement("button");
	button.style.paddingLeft = `${0.65 + depth * 0.9}rem`;
	button.classList.toggle("active", path === folder);
	const count = document.createElement("small");
	count.textContent = String(entries.filter(entry => inFolder(entry, path)).length);
	const name = document.createElement("span");
	name.textContent = label;
	button.append(name, count);
	button.addEventListener("click", () => {
		folder = path;
		render();
	});
	return button;
}

function showEntries() {
	const query = search.value.trim().toLowerCase();
	const matches = entries
		.filter(entry => inFolder(entry, folder)
			&& matchesFacet("grade", [entry.grade])
			&& matchesFacet("difficulty", [entry.difficulty])
			&& matchesFacet("topic", entry.topics)
			&& (!query || [entry.title, entry.subject, entry.description, entry.file, ...entry.topics].some(value => value.toLowerCase().includes(query))))
		.sort((a, b) => a.title.localeCompare(b.title));
	list.dataset.empty = entries.length === 0 ? t("No worksheets yet. Create one with New.") : t("No worksheet matches these filters.");
	list.replaceChildren(...matches.map(entry => {
		const button = document.createElement("button");
		button.classList.toggle("active", entry.file === current);
		const title = document.createElement("strong");
		title.textContent = entry.title;
		const details = document.createElement("span");
		details.className = "entry-meta";
		details.textContent = [
			entry.subject,
			entry.grade && t("Grade {grade}", { grade: entry.grade }),
			difficulties[entry.difficulty] ?? entry.difficulty,
			entry.topics.join(", "),
			entry.folder,
		].filter(Boolean).join(" · ");
		button.append(title, details);
		if (entry.description) {
			const description = document.createElement("span");
			description.className = "entry-description";
			description.textContent = entry.description;
			button.append(description);
		}
		button.addEventListener("click", () => {
			hideLibrary();
			actions.open(entry.file);
		});
		const copy = document.createElement("button");
		copy.className = "entry-copy";
		copy.title = t("Copy {title} under a new name", { title: entry.title });
		copy.innerHTML = `<svg class="icon"><use href="#i-copy"/></svg>`;
		copy.addEventListener("click", () => {
			hideLibrary();
			actions.copy(entry.file);
		});
		const remove = document.createElement("button");
		remove.className = "entry-delete";
		remove.title = t("Delete {title}", { title: entry.title });
		remove.innerHTML = `<svg class="icon"><use href="#i-trash"/></svg>`;
		remove.addEventListener("click", () => actions.delete(entry.file));
		const item = document.createElement("li");
		item.append(button, copy, remove);
		return item;
	}));
}

/** Values of one facet widen the result, different facets narrow it down. */
function matchesFacet(facet: Facet, values: string[]): boolean {
	return selected[facet].size === 0 || values.some(value => selected[facet].has(value));
}

function inFolder(entry: Entry, path: string): boolean {
	return !path || entry.folder === path || entry.folder.startsWith(`${path}/`);
}

function ancestors(path: string): string[] {
	const result: string[] = [];
	for (let current = path; current; current = folderOf(current)) {
		result.push(current);
	}
	return result;
}

function unique(values: string[]): string[] {
	return [...new Set(values.filter(Boolean))];
}

search.addEventListener("input", showEntries);
newButton.addEventListener("click", () => {
	hideLibrary();
	actions.create(folder);
});
document.getElementById("library-close")!.addEventListener("click", hideLibrary);
library.addEventListener("keydown", event => {
	if (event.key === "Escape") {
		hideLibrary();
	}
});
