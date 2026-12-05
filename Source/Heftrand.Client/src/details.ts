import { footerField, pageBlocks } from "./footer-field";
import { t } from "./i18n";

export type DetailKey = "folder" | "grade" | "difficulty" | "topics" | "description" | "language" | "color" | "nameLine" | "footer";

const form = document.getElementById("details") as HTMLFormElement;
const chips = document.getElementById("topics")!;
const topicInput = document.getElementById("topic-input") as HTMLInputElement;
const field = <T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(name: string) => form.elements.namedItem(name) as T;
const grade = field<HTMLSelectElement>("grade");
const language = field<HTMLSelectElement>("language");
const listeners: ((key: DetailKey) => void)[] = [];
const closedSectionsKey = "heftrand.closed-detail-sections";
const folderMenu = document.getElementById("folder-menu")!;
const folderSearch = document.getElementById("folder-search") as HTMLInputElement;
const folderList = document.getElementById("folder-list")!;
const folderNew = document.getElementById("folder-new")!;
const newFolderName = document.getElementById("folder-new-name") as HTMLInputElement;
const showFooter = footerField(field<HTMLInputElement>("footer"), pageBlocks());
let topics: string[] = [];
let knownFolders: string[] = [];
/** Set while the folder menu picks a folder for a worksheet in the library instead of the one in the panel. */
let picking: { current: string; resolve: (folder: string | null) => void } | undefined;

/** Turns any typed folder into the form used in paths: no empty, current or parent folders, `/` as separator. */
export function normalizeFolder(folder: string): string {
	return folder.split(/[\\/]/).map(name => name.trim()).filter(name => name && name !== "." && name !== "..").join("/");
}

export function folderOf(file: string | undefined): string {
	return file?.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
}

/**
 * Reads the subject and grade a folder like "Mathematik/Klasse 6" already names, so the teacher does not type them twice.
 * The subject is the first folder unless that one names the grade; a grade is only taken when the panel offers it.
 */
export function detailsOfFolder(folder: string): { subject?: string; grade?: number } {
	const gradeOf = (name: string) => /^(?:(?:klasse|grade)\s*(\d+)|(\d+)\.?\s*klasse)$/i.exec(name)?.slice(1).find(Boolean);
	const names = folder ? folder.split("/") : [];
	const number = names.map(gradeOf).find(Boolean);
	const valid = number && [...grade.options].some(option => option.value === String(Number(number)));
	return {
		...names.length > 0 && !gradeOf(names[0]) ? { subject: names[0] } : {},
		...valid ? { grade: Number(number) } : {},
	};
}

export function onDetailChange(listener: (key: DetailKey) => void) {
	listeners.push(listener);
}

export function detailFolder(): string {
	return normalizeFolder(field<HTMLInputElement>("folder").value);
}

export function showDetails(meta: Record<string, unknown>, folder: string) {
	field<HTMLInputElement>("folder").value = folder;
	showFolderName();
	const value = meta.grade === undefined || meta.grade === null ? "" : String(meta.grade);
	if (![...grade.options].some(option => option.value === value)) {
		grade.add(new Option(value, value));
	}
	grade.value = value;
	(form.elements.namedItem("difficulty") as RadioNodeList).value = String(meta.difficulty ?? "");
	topics = Array.isArray(meta.topics) ? meta.topics.map(String) : typeof meta.topics === "string" ? [meta.topics] : [];
	field<HTMLTextAreaElement>("description").value = typeof meta.description === "string" ? meta.description : "";
	const worksheetLanguage = typeof meta.language === "string" ? meta.language : "";
	if (![...language.options].some(option => option.value === worksheetLanguage)) {
		language.add(new Option(worksheetLanguage, worksheetLanguage));
	}
	language.value = worksheetLanguage;
	(form.elements.namedItem("color") as RadioNodeList).value = typeof meta.color === "string" ? meta.color : "";
	field<HTMLInputElement>("nameLine").checked = meta.nameLine === true;
	field<HTMLInputElement>("footer").value = typeof meta.footer === "string" ? meta.footer : "";
	showFooter();
	showTopics();
}

/** Sums up each section in one line, so a closed section still shows what is set in it. */
function showSummaries() {
	const checked = (name: string) => form.querySelector<HTMLInputElement>(`input[name=${name}]:checked`);
	const difficulty = checked("difficulty");
	const summaries: Record<string, (string | false | undefined)[]> = {
		filing: [field<HTMLInputElement>("folder").value],
		classification: [
			(document.getElementById("subject") as HTMLInputElement).value,
			grade.value && t("Grade {grade}", { grade: grade.value }),
			difficulty?.value && difficulty.parentElement!.textContent,
			...topics,
		],
		library: [field<HTMLTextAreaElement>("description").value],
		printout: [
			language.value && language.selectedOptions[0].textContent,
			checked("color")?.value && checked("color")!.parentElement!.title,
			!!checked("nameLine") && t("Name line"),
			field<HTMLInputElement>("footer").value && t("Footer"),
		],
	};
	for (const section of form.querySelectorAll<HTMLDetailsElement>("details[data-section]")) {
		section.querySelector(".summary")!.textContent = summaries[section.dataset.section!].map(part => part && part.trim()).filter(Boolean).join(" · ");
	}
}

/**
 * Writes one detail from the panel into the front matter and drops it when it is empty, so the file stays short.
 * Only the detail the teacher changed is written, so values the panel cannot show, like a grade range typed by hand, stay as they are.
 */
export function applyDetail(meta: Record<string, unknown>, key: Exclude<DetailKey, "folder">) {
	const difficulty = (form.elements.namedItem("difficulty") as RadioNodeList).value;
	const value = {
		grade: grade.value === "" ? undefined : Number.isNaN(Number(grade.value)) ? grade.value : Number(grade.value),
		difficulty: difficulty ? Number(difficulty) : undefined,
		topics: topics.length > 0 ? [...topics] : undefined,
		description: field<HTMLTextAreaElement>("description").value.trim() || undefined,
		language: language.value || undefined,
		color: (form.elements.namedItem("color") as RadioNodeList).value || undefined,
		nameLine: field<HTMLInputElement>("nameLine").checked || undefined,
		footer: field<HTMLInputElement>("footer").value.trim() || undefined,
	}[key];
	if (value === undefined) {
		delete meta[key];
	} else {
		meta[key] = value;
	}
}

/** Opens the folder menu for a worksheet in the library and resolves with the chosen folder, or null when it is closed without a choice. */
export function chooseFolder(current: string): Promise<string | null> {
	return new Promise(resolve => {
		picking = { current, resolve };
		folderMenu.showPopover();
	});
}

export function setSuggestions(folders: string[], knownTopics: string[]) {
	knownFolders = folders;
	document.getElementById("topic-suggestions")!.replaceChildren(...knownTopics.map(value => new Option(value)));
}

/** Sorts by the names of the folders, so every folder follows its parent even when a sibling's name sorts between them. */
function byPath(a: string, b: string): number {
	const [first, second] = [a.split("/"), b.split("/")];
	for (let index = 0; index < Math.min(first.length, second.length); index++) {
		const order = first[index].localeCompare(second[index]);
		if (order !== 0) {
			return order;
		}
	}
	return first.length - second.length;
}

/** Shows the folders as a tree, or as full paths while searching, since a match may sit deep in another folder. */
function showFolders() {
	const query = folderSearch.value.trim().toLowerCase();
	const current = picking?.current ?? field<HTMLInputElement>("folder").value;
	const folders = query
		? knownFolders.filter(folder => folder.toLowerCase().includes(query))
		: ["", ...knownFolders];
	folderList.replaceChildren(...folders.sort(byPath).map(folder => {
		const button = document.createElement("button");
		button.type = "button";
		button.dataset.folder = folder;
		button.style.setProperty("--depth", String(query ? 0 : folder.split("/").length - 1));
		button.setAttribute("aria-current", String(folder === current));
		const name = document.createElement("span");
		name.textContent = !folder ? t("Without folder") : query ? folder.split("/").join(" / ") : folder.slice(folder.lastIndexOf("/") + 1);
		button.append(icon("folder"), name);
		button.addEventListener("click", () => pickFolder(folder));
		const item = document.createElement("li");
		item.append(button);
		return item;
	}));
}

function icon(name: string): SVGSVGElement {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.classList.add("icon");
	const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
	use.setAttribute("href", `#i-${name}`);
	svg.append(use);
	return svg;
}

function showFolderName() {
	document.getElementById("folder-name")!.textContent = field<HTMLInputElement>("folder").value.split("/").join(" / ") || t("Without folder");
}

function pickFolder(folder: string) {
	const library = picking;
	picking = undefined;
	folderMenu.hidePopover();
	if (library) {
		library.resolve(folder);
		return;
	}
	if (folder === field<HTMLInputElement>("folder").value) {
		return;
	}
	field<HTMLInputElement>("folder").value = folder;
	showFolderName();
	field<HTMLInputElement>("folder").dispatchEvent(new Event("change", { bubbles: true }));
}

function showNewFolder(shown: boolean) {
	folderNew.hidden = shown;
	newFolderName.hidden = !shown;
	if (shown) {
		const current = picking?.current ?? field<HTMLInputElement>("folder").value;
		newFolderName.value = current ? `${current}/` : "";
		newFolderName.focus();
	}
}

function showTopics() {
	chips.replaceChildren(...topics.map(topic => {
		const remove = document.createElement("button");
		remove.type = "button";
		remove.title = t("Remove {topic}", { topic });
		remove.textContent = `${topic} ×`;
		remove.addEventListener("click", () => {
			topics = topics.filter(other => other !== topic);
			showTopics();
			changed("topics");
		});
		const item = document.createElement("li");
		item.append(remove);
		return item;
	}));
	showSummaries();
}

function addTopic() {
	const topic = topicInput.value.trim();
	topicInput.value = "";
	if (topic && !topics.some(other => other.toLowerCase() === topic.toLowerCase())) {
		topics.push(topic);
		showTopics();
		changed("topics");
	}
}

function changed(key: DetailKey) {
	for (const listener of listeners) {
		listener(key);
	}
}

form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("input", showSummaries);
form.addEventListener("change", showSummaries);
const closedSections = new Set<string>(JSON.parse(localStorage.getItem(closedSectionsKey) ?? "[]"));
for (const section of form.querySelectorAll<HTMLDetailsElement>("details[data-section]")) {
	section.open = !closedSections.has(section.dataset.section!);
	section.addEventListener("toggle", () => {
		if (section.open) {
			closedSections.delete(section.dataset.section!);
		} else {
			closedSections.add(section.dataset.section!);
		}
		localStorage.setItem(closedSectionsKey, JSON.stringify([...closedSections]));
	});
}
topicInput.addEventListener("keydown", event => {
	if (event.key === "Enter" || event.key === ",") {
		event.preventDefault();
		addTopic();
	}
});
topicInput.addEventListener("change", addTopic);
form.addEventListener("change", event => {
	const name = (event.target as HTMLInputElement).name;
	if (name === "folder" || name === "grade" || name === "difficulty" || name === "language" || name === "color" || name === "nameLine") {
		changed(name);
	}
});
field<HTMLTextAreaElement>("description").addEventListener("input", () => changed("description"));
field<HTMLInputElement>("footer").addEventListener("input", () => changed("footer"));
folderMenu.addEventListener("toggle", event => {
	if ((event as ToggleEvent).newState === "open") {
		folderSearch.value = "";
		showNewFolder(false);
		showFolders();
		folderSearch.focus();
	} else {
		picking?.resolve(null);
		picking = undefined;
	}
});
folderSearch.addEventListener("input", showFolders);
folderNew.addEventListener("click", () => showNewFolder(true));
newFolderName.addEventListener("keydown", event => {
	if (event.key === "Enter") {
		event.preventDefault();
		pickFolder(normalizeFolder(newFolderName.value));
	}
});
/** Arrow keys walk from the search through the folders to the new folder, as in a list. */
folderMenu.addEventListener("keydown", event => {
	if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
		return;
	}
	const items = [...folderMenu.querySelectorAll<HTMLElement>("input, button")].filter(item => !item.hidden);
	const next = items[items.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)];
	if (next) {
		event.preventDefault();
		next.focus();
	}
});
