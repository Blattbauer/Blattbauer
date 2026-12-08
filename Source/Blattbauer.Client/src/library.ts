import { chooseFolder, folderOf } from "./details";
import { footerField, packageBlocks } from "./footer-field";
import { shortDate, t } from "./i18n";
import { inPackageOrder, type Package } from "./package";

export interface Entry {
	file: string;
	folder: string;
	title: string;
	subject: string;
	grade: string;
	difficulty: string;
	topics: string[];
	description: string;
	color: string;
	changed?: Date;
}

/** A deleted worksheet, whose `changed` is when it was deleted, with the commit that still has it. */
export interface DeletedEntry extends Entry {
	version: string;
}

type Facet = "grade" | "difficulty" | "topic";

const difficulties: Record<string, string> = { 1: t("Easy"), 2: t("Medium"), 3: t("Hard") };
const facetLabels: Record<Facet, string> = { grade: t("Grade"), difficulty: t("Difficulty"), topic: t("Topics") };
const library = document.getElementById("library")!;
const search = document.getElementById("library-search") as HTMLInputElement;
const sort = document.getElementById("library-sort") as HTMLSelectElement;
const reset = document.getElementById("library-reset")!;
const folders = document.getElementById("library-folders")!;
const list = document.getElementById("library-list")!;
const newButton = Object.assign(document.createElement("button"), { id: "library-new", className: "library-new-worksheet", innerHTML: `<svg class="icon"><use href="#i-plus"/></svg>` });
newButton.append(Object.assign(document.createElement("span"), { textContent: t("New worksheet") }));
const newRow = document.createElement("li");
newRow.append(newButton);
const entryMenu = document.getElementById("library-entry-menu")!;
const packageBox = document.getElementById("library-package")!;
const packageTitle = document.getElementById("package-title") as HTMLInputElement;
const packageDescription = document.getElementById("package-description") as HTMLTextAreaElement;
const packageFooter = document.getElementById("package-footer") as HTMLInputElement;
const packagePrint = document.getElementById("package-print") as HTMLButtonElement;
const packagePrintMenu = document.getElementById("package-print-menu")!;
const packageOrderHint = document.getElementById("package-order-hint")!;
const packageLanguage = document.getElementById("package-language") as HTMLSelectElement;
const packageColors = [...packageBox.querySelectorAll<HTMLInputElement>("[name=package-color]")];
const packageTopics = document.getElementById("package-topics")!;
const packageTopicList = document.getElementById("package-topic-list")!;
const showPackageFooter = footerField(packageFooter, packageBlocks());
/** Topics whose worksheets are left out of the printout of the selected package, not saved. */
const excluded = new Set<string>();
const selected: Record<Facet, Set<string>> = { grade: new Set(), difficulty: new Set(), topic: new Set() };
const values: Record<Facet, [string, string][]> = { grade: [], difficulty: [], topic: [] };
let entries: Entry[] = [];
let packages = new Map<string, Package>();
let current: string | undefined;
let folder = "";
/** Whether the trash is shown instead of the worksheets. */
let inTrash = false;
/** Counts the requests for the deleted worksheets, so a slow one does not replace the list of a later one. */
let trashRequests = 0;
/** The worksheet whose menu is open. */
let menuEntry: Entry | undefined;
/** The worksheet dragged to a new place in its package. */
let dragged: string | undefined;
let actions: LibraryActions = { open: () => undefined, create: () => undefined, createFolder: async () => undefined, rename: () => undefined, move: () => undefined, copy: () => undefined, delete: () => undefined, deleted: async () => [], restore: () => undefined, savePackage: () => undefined, print: () => undefined, preview: async () => () => undefined };
/** Each removes a preview of a row shown before. */
let previews: Promise<() => void>[] = [];
/** Previews only the worksheets scrolled into view, since each needs an editor of its own. */
const previewObserver = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(observed => {
	for (const { target, isIntersecting } of observed) {
		if (isIntersecting) {
			previewObserver!.unobserve(target);
			showPreview(target as HTMLElement);
		}
	}
});

export interface LibraryActions {
	open(file: string): void;
	/** Creates a worksheet in the folder selected in the library, or at the top when all worksheets are shown. */
	create(folder: string): void;
	/** Creates a folder in the selected folder and resolves to its path, or to nothing when none was created. */
	createFolder(parent: string): Promise<string | undefined>;
	rename(file: string): void;
	move(file: string, folder: string): void;
	copy(file: string): void;
	delete(file: string): void;
	/** Resolves to the deleted worksheets, the latest deletion first. */
	deleted(): Promise<DeletedEntry[]>;
	restore(entry: DeletedEntry): void;
	savePackage(folder: string, pack: Package): void;
	/** Prints the worksheets of a package in their order as worksheets, solutions or both. */
	print(folder: string, files: string[], version: string): void;
	/** Shows the first page of a worksheet, or of the given version of it, in the box and resolves to how to remove it again. */
	preview(file: string, box: HTMLElement, version?: string): Promise<() => void>;
}

export function entryOf(file: string, meta: Record<string, unknown>, changed?: Date): Entry {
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
		color: text(meta.color),
		changed,
	};
}

export function isLibraryOpen(): boolean {
	return !library.hidden;
}

export function showLibrary(all: Entry[], currentFile: string | undefined, libraryActions: LibraryActions, allPackages = new Map<string, Package>()) {
	actions = libraryActions;
	library.hidden = false;
	updateLibrary(all, currentFile, allPackages);
	search.focus();
}

export function hideLibrary() {
	library.hidden = true;
}

/** The packages are keyed by their folder. */
export function updateLibrary(all: Entry[], currentFile: string | undefined, allPackages = new Map<string, Package>()) {
	entries = all;
	packages = allPackages;
	current = currentFile;
	if (isLibraryOpen()) {
		render();
	}
}

/** A selected folder shows its own worksheets as a package, while the search and the filters belong to all worksheets. */
function render() {
	showFolders();
	library.dataset.view = inTrash ? "trash" : folder ? "package" : "all";
	if (inTrash) {
		packageBox.hidden = true;
		void showTrash();
		return;
	}
	showFilters();
	showPackage();
	showEntries();
}

function packageOf(path: string): Package {
	return packages.get(path) ?? { title: "", description: "", language: "", color: "", footer: "", order: [] };
}

function showPackage() {
	packageBox.hidden = !folder;
	packageTitle.placeholder = folder.slice(folder.lastIndexOf("/") + 1);
	const pack = packageOf(folder);
	for (const [field, value] of [[packageTitle, pack.title], [packageDescription, pack.description], [packageFooter, pack.footer], [packageLanguage, pack.language]] as const) {
		if (document.activeElement !== field) {
			field.value = value;
		}
	}
	for (const radio of packageColors) {
		radio.checked = radio.value === pack.color;
	}
	showPackageFooter();
	const topics =unique(packageEntries().flatMap(entry => entry.topics)).sort((a, b) => a.localeCompare(b));
	packageTopics.hidden = topics.length === 0;
	packageTopicList.replaceChildren(...topics.map(topic => {
		const box = document.createElement("input");
		box.type = "checkbox";
		box.checked = !excluded.has(topic);
		box.addEventListener("change", () => {
			if (!excluded.delete(topic)) {
				excluded.add(topic);
			}
			showEntries();
		});
		const option = document.createElement("label");
		option.append(box, topic);
		return option;
	}));
}

function inPrintout(entry: Entry): boolean {
	return !entry.topics.some(topic => excluded.has(topic));
}

function savePackage(change: Partial<Package>) {
	const pack = { ...packageOf(folder), ...change };
	packages.set(folder, pack);
	actions.savePackage(folder, pack);
	showEntries();
}

function packageEntries(): Entry[] {
	return inPackageOrder(entries.filter(entry => entry.folder === folder), packageOf(folder).order);
}

function reorder(file: string, target: string, after: boolean) {
	const files = packageEntries().map(entry => entry.file).filter(other => other !== file);
	files.splice(files.indexOf(target) + (after ? 1 : 0), 0, file);
	savePackage({ order: files.map(other => other.slice(other.lastIndexOf("/") + 1)) });
}

function showFilters() {
	const inView = entries.filter(entry => inFolder(entry, folder));
	values.grade = unique(entries.map(entry => entry.grade)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).map(grade => [grade, grade]);
	values.difficulty = Object.entries(difficulties);
	values.topic = unique(entries.flatMap(entry => entry.topics)).sort((a, b) => a.localeCompare(b)).map(topic => [topic, topic]);
	for (const facet of Object.keys(selected) as Facet[]) {
		for (const value of selected[facet]) {
			if (!values[facet].some(([known]) => known === value)) {
				selected[facet].delete(value);
			}
		}
		document.getElementById(`library-${facet}-menu`)!.replaceChildren(...values[facet].map(([value, text]) => {
			const box = document.createElement("input");
			box.type = "checkbox";
			box.value = value;
			box.checked = selected[facet].has(value);
			box.addEventListener("change", () => {
				if (!selected[facet].delete(value)) {
					selected[facet].add(value);
				}
				showFilterButtons();
				showEntries();
			});
			const name = document.createElement("span");
			name.textContent = text;
			const count = document.createElement("small");
			count.textContent = String(inView.filter(entry => facetValues(entry, facet).includes(value)).length);
			const option = document.createElement("label");
			option.append(box, name, count);
			return option;
		}));
	}
	showFilterButtons();
}

/** Shows the chosen value on the button, or how many when there are several. */
function showFilterButtons() {
	for (const facet of Object.keys(selected) as Facet[]) {
		const button = document.getElementById(`library-${facet}`)!;
		const chosen = values[facet].filter(([value]) => selected[facet].has(value)).map(([, text]) => text);
		button.hidden = values[facet].length === 0;
		button.classList.toggle("active", chosen.length > 0);
		button.firstElementChild!.textContent = chosen.length === 0 ? facetLabels[facet] : `${facetLabels[facet]}: ${chosen.length === 1 ? chosen[0] : chosen.length}`;
	}
	reset.hidden = Object.values(selected).every(set => set.size === 0);
}

function showFolders() {
	const paths = unique([...entries.map(entry => entry.folder), ...packages.keys()].flatMap(ancestors)).sort((a, b) => a.localeCompare(b));
	if (folder && !paths.includes(folder)) {
		folder = "";
	}
	folders.replaceChildren(folderButton("", t("All worksheets"), 0), ...paths.map(path => folderButton(path, path.slice(path.lastIndexOf("/") + 1), path.split("/").length)), newFolderButton(), trashButton());
	newButton.title = folder ? t("Create a worksheet in {folder}", { folder }) : t("Create a worksheet");
}

function folderButton(path: string, label: string, depth: number): HTMLButtonElement {
	const button = document.createElement("button");
	button.style.paddingLeft = `${0.65 + depth * 0.9}rem`;
	button.classList.toggle("active", !inTrash && path === folder);
	const count = document.createElement("small");
	count.textContent = String(entries.filter(entry => inFolder(entry, path)).length);
	const name = document.createElement("span");
	name.textContent = label;
	button.append(name, count);
	button.addEventListener("click", () => {
		excluded.clear();
		folder = path;
		inTrash = false;
		render();
	});
	return button;
}

function newFolderButton(): HTMLButtonElement {
	const button = document.createElement("button");
	button.className = "library-new-folder";
	button.title = folder ? t("Create a folder in {folder}", { folder }) : t("Create a folder");
	button.innerHTML = `<svg class="icon"><use href="#i-folder-plus"/></svg>`;
	const label = document.createElement("span");
	label.textContent = t("New folder");
	button.append(label);
	button.addEventListener("click", async () => {
		const created = await actions.createFolder(folder);
		if (created) {
			excluded.clear();
			folder = created;
			inTrash = false;
			render();
		}
	});
	return button;
}

function trashButton(): HTMLButtonElement {
	const button = document.createElement("button");
	button.id = "library-trash";
	button.classList.toggle("active", inTrash);
	button.innerHTML = `<svg class="icon"><use href="#i-trash"/></svg>`;
	button.append(Object.assign(document.createElement("span"), { textContent: t("Trash") }));
	button.addEventListener("click", () => {
		inTrash = true;
		render();
	});
	return button;
}

/** Deleted worksheets can only be looked at and restored, never opened in the editor. */
async function showTrash() {
	const request = ++trashRequests;
	const deleted = await actions.deleted();
	if (request !== trashRequests || !inTrash) {
		return;
	}
	previewObserver?.disconnect();
	for (const removal of previews) {
		void removal.then(remove => remove());
	}
	previews = [];
	list.dataset.empty = t("The trash is empty.");
	list.replaceChildren(...deleted.length === 0 ? [] : [trashColumns(), ...deleted.map(trashRow)]);
}

function trashColumns(): HTMLLIElement {
	const item = document.createElement("li");
	item.className = "library-columns";
	item.setAttribute("aria-hidden", "true");
	item.append(cell("main", t("Title")), cell("changed", t("Deleted")));
	return item;
}

function trashRow(entry: DeletedEntry): HTMLLIElement {
	const main = cell("main");
	const color = document.createElement("span");
	color.className = "entry-color";
	if (entry.color) {
		color.dataset.color = entry.color;
	}
	const text = document.createElement("span");
	text.className = "entry-text";
	const title = document.createElement("strong");
	title.textContent = entry.title;
	text.append(title, cell("description", entry.folder ? entry.folder.split("/").join(" / ") : t("Without folder")));
	main.append(color, text);
	const deleted = cell("changed", entry.changed ? shortDate(entry.changed) : "");
	if (entry.changed) {
		deleted.title = entry.changed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	}
	const row = document.createElement("div");
	row.className = "entry";
	row.append(main, deleted);
	const restore = document.createElement("button");
	restore.className = "entry-restore";
	restore.title = t("Restore {title} to its folder", { title: entry.title });
	restore.textContent = t("Restore");
	restore.addEventListener("click", () => {
		restore.disabled = true;
		actions.restore(entry);
	});
	const preview = document.createElement("div");
	preview.className = "entry-preview";
	preview.dataset.file = entry.file;
	preview.dataset.version = entry.version;
	const item = document.createElement("li");
	item.append(row, restore, preview);
	if (previewObserver) {
		previewObserver.observe(preview);
	} else {
		showPreview(preview);
	}
	return item;
}

function showEntries() {
	if (inTrash) {
		return;
	}
	const query = search.value.trim().toLowerCase();
	const byTitle = (a: Entry, b: Entry) => a.title.localeCompare(b.title);
	// A worksheet without a commit is new, so it counts as the latest.
	const byChange = (a: Entry, b: Entry) => (b.changed?.getTime() ?? Infinity) - (a.changed?.getTime() ?? Infinity) || byTitle(a, b);
	const matches = folder ? packageEntries() : entries
		.filter(entry => (Object.keys(selected) as Facet[]).every(facet => matchesFacet(facet, facetValues(entry, facet)))
			&& (!query || [entry.title, entry.subject, entry.description, entry.file, ...entry.topics].some(value => value.toLowerCase().includes(query))))
		.sort(sort.value === "title" ? byTitle : byChange);
	packagePrint.disabled = !matches.some(inPrintout);
	packagePrint.hidden = matches.length === 0;
	packageOrderHint.hidden = matches.length === 0;
	list.dataset.empty = entries.length === 0 ? t("No worksheets yet. Create one below.") : folder ? t("No worksheets directly in this folder. Choose a subfolder or create one below.") : t("No worksheet matches these filters.");
	list.classList.toggle("without-grade", !matches.some(entry => entry.grade));
	list.classList.toggle("without-difficulty", !matches.some(entry => entry.difficulty));
	list.classList.toggle("without-topics", !matches.some(entry => entry.topics.length > 0));
	const groups = [...new Set(matches.map(entry => entry.folder))].sort((a, b) => a.localeCompare(b));
	previewObserver?.disconnect();
	for (const removal of previews) {
		void removal.then(remove => remove());
	}
	previews = [];
	list.replaceChildren(...matches.length === 0 ? [] : [
		columns(),
		...groups.flatMap(group => [
			...groups.length > 1 ? [groupHeading(group, matches.filter(entry => entry.folder === group).length)] : [],
			...matches.filter(entry => entry.folder === group).map(row),
		]),
	], newRow);
}

function columns(): HTMLLIElement {
	const item = document.createElement("li");
	item.className = "library-columns";
	item.setAttribute("aria-hidden", "true");
	for (const [name, text] of [["main", t("Title")], ["grade", t("Grade")], ["difficulty", t("Difficulty")], ["topics", t("Topics")], ["changed", t("Changed")]]) {
		const cell = document.createElement("span");
		cell.className = `entry-${name}`;
		cell.textContent = text;
		item.append(cell);
	}
	return item;
}

/** Names the folder below the selected one, so the headings stay short. */
function groupHeading(group: string, count: number): HTMLLIElement {
	const item = document.createElement("li");
	item.className = "library-group";
	const relative = !group ? t("Without folder") : !folder ? group : group === folder ? group.slice(group.lastIndexOf("/") + 1) : group.slice(folder.length + 1);
	const name = document.createElement("span");
	name.textContent = relative.split("/").join(" / ");
	const total = document.createElement("small");
	total.textContent = String(count);
	item.append(name, total);
	return item;
}

function row(entry: Entry): HTMLLIElement {
	const button = document.createElement("button");
	button.className = "entry";
	button.classList.toggle("active", entry.file === current);
	const main = cell("main");
	const color = document.createElement("span");
	color.className = "entry-color";
	if (entry.color) {
		color.dataset.color = entry.color;
	}
	const text = document.createElement("span");
	text.className = "entry-text";
	const title = document.createElement("strong");
	title.textContent = entry.title;
	text.append(title);
	if (entry.file === current) {
		const open = document.createElement("span");
		open.className = "entry-open";
		open.textContent = t("Open");
		title.after(open);
	}
	if (entry.description || entry.topics.length > 0) {
		const description = document.createElement("span");
		description.className = "entry-description";
		description.textContent = entry.description || entry.topics.join(", ");
		text.append(description);
	}
	main.append(color, text);
	const grade = cell("grade", entry.grade && t("Grade {grade}", { grade: entry.grade }));
	const difficulty = cell("difficulty");
	if (entry.difficulty) {
		const level = document.createElement("span");
		level.className = "level";
		level.dataset.level = entry.difficulty;
		level.innerHTML = "<i></i><i></i><i></i>";
		difficulty.append(level, difficulties[entry.difficulty] ?? entry.difficulty);
	}
	const topics = cell("topics");
	for (const topic of entry.topics) {
		topics.append(cell("topic", topic));
	}
	const changed = cell("changed", entry.changed ? shortDate(entry.changed) : "");
	if (entry.changed) {
		changed.title = entry.changed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	}
	button.append(main, grade, difficulty, topics, changed);
	button.addEventListener("click", () => {
		hideLibrary();
		actions.open(entry.file);
	});
	const more = document.createElement("button");
	more.className = "entry-more";
	more.title = t("Rename, move, copy or delete {title}", { title: entry.title });
	more.innerHTML = `<svg class="icon"><use href="#i-more"/></svg>`;
	more.addEventListener("click", () => {
		document.getElementById("library-entry-anchor")?.removeAttribute("id");
		more.id = "library-entry-anchor";
		menuEntry = entry;
		entryMenu.hidePopover();
		entryMenu.showPopover();
	});
	const item = document.createElement("li");
	item.classList.toggle("excluded", !inPrintout(entry));
	item.append(button, more);
	if (folder) {
		enableReorder(item, entry);
		const preview = document.createElement("div");
		preview.className = "entry-preview";
		preview.dataset.file = entry.file;
		item.append(preview);
		if (previewObserver) {
			previewObserver.observe(preview);
		} else {
			showPreview(preview);
		}
	}
	return item;
}

function showPreview(box: HTMLElement) {
	previews.push(actions.preview(box.dataset.file!, box, box.dataset.version).catch(() => () => undefined));
}

/** Dropping on the upper half of a worksheet puts the dragged one before it, on the lower half after it. */
function enableReorder(item: HTMLLIElement, entry: Entry) {
	const grip = document.createElement("span");
	grip.className = "entry-grip";
	grip.title = t("Drag to change the order");
	grip.innerHTML = `<svg class="icon"><use href="#i-grip"/></svg>`;
	item.prepend(grip);
	item.draggable = true;
	const unmark = () => list.querySelectorAll(".drop-before, .drop-after").forEach(other => other.classList.remove("drop-before", "drop-after"));
	item.addEventListener("dragstart", event => {
		dragged = entry.file;
		event.dataTransfer?.setData("text/plain", entry.file);
		item.classList.add("dragging");
	});
	item.addEventListener("dragend", () => {
		dragged = undefined;
		item.classList.remove("dragging");
		unmark();
	});
	item.addEventListener("dragover", event => {
		if (!dragged || dragged === entry.file) {
			return;
		}
		event.preventDefault();
		const bounds = item.getBoundingClientRect();
		const after = event.clientY > bounds.top + bounds.height / 2;
		unmark();
		item.classList.add(after ? "drop-after" : "drop-before");
	});
	item.addEventListener("drop", event => {
		const file = dragged;
		if (!file || file === entry.file) {
			return;
		}
		event.preventDefault();
		const after = item.classList.contains("drop-after");
		dragged = undefined;
		reorder(file, entry.file, after);
	});
}

function cell(name: string, text = ""): HTMLSpanElement {
	const span = document.createElement("span");
	span.className = `entry-${name}`;
	span.textContent = text;
	return span;
}

function facetValues(entry: Entry, facet: Facet): string[] {
	return facet === "topic" ? entry.topics : [entry[facet]];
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

packageTitle.addEventListener("change", () => savePackage({ title: packageTitle.value.trim() }));
packageDescription.addEventListener("change", () => savePackage({ description: packageDescription.value.trim() }));
packageFooter.addEventListener("change", () => savePackage({ footer: packageFooter.value.trim() }));packageLanguage.addEventListener("change", () => savePackage({ language: packageLanguage.value }));
for (const radio of packageColors) {
	radio.addEventListener("change", () => savePackage({ color: radio.value }));
}
document.getElementById("package-print-now")!.addEventListener("click", () => {
	packagePrintMenu.hidePopover();
	const version = packagePrintMenu.querySelector<HTMLInputElement>("[name=package-version]:checked")!.value;
	actions.print(folder, packageEntries().filter(inPrintout).map(entry => entry.file), version);
});
search.addEventListener("input", showEntries);
sort.addEventListener("change", showEntries);
reset.addEventListener("click", () => {
	for (const set of Object.values(selected)) {
		set.clear();
	}
	render();
});
newButton.addEventListener("click", () => actions.create(folder));
entryMenu.addEventListener("click", async event => {
	const action = (event.target as HTMLElement).closest("button")?.dataset.action;
	const entry = menuEntry;
	if (!action || !entry) {
		return;
	}
	entryMenu.hidePopover();
	if (action === "move") {
		const target = await chooseFolder(entry.folder);
		if (target !== null && target !== entry.folder) {
			actions.move(entry.file, target);
		}
	} else {
		actions[action as "rename" | "copy" | "delete"](entry.file);
	}
});
document.getElementById("library-close")!.addEventListener("click", hideLibrary);
library.addEventListener("keydown", event => {
	if (event.key === "Escape" && !document.querySelector(".filter-menu:popover-open, .entry-menu:popover-open, #package-print-menu:popover-open")) {
		hideLibrary();
	}
});
