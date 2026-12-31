import "katex/dist/katex.min.css";
import "./style.css";
import { Editor, type JSONContent } from "@tiptap/core";
import { Fragment, type Node as PmNode, type ResolvedPos, Slice } from "@tiptap/pm/model";
import { NodeSelection, type Transaction } from "@tiptap/pm/state";
import { dropPoint } from "@tiptap/pm/transform";
import { arithmeticOptions, arithmeticSource, extensions, formulaOptions, gapOptions, linkOptions, printDifficulty, qrOptions, totalPoints } from "./editor/extensions";
import { type Block, type BlockStyle, addTaskTitle, alignBlock, alignOf, alignableAtCursor, isAlignable, deletableAtCursor, deleteBlock, duplicateBlock, hasPoints, hasTitle, isStyleable, setBlockStyle, setSubtaskColumns, setTaskDifficulty, showBlockTools, styleOf, subtasksAt, toggleBlockPoints, toggleTaskRestart } from "./editor/blocks";
import { canPutBesidePrevious, enableDrag, putBesidePrevious } from "./editor/drag";
import { newSeed } from "./editor/exercise-generator";
import { showGroup } from "./editor/exercises";
import { figureTemplates, parseFigure, renderFigure } from "./editor/figure";
import { mathsTemplates, renderMaths } from "./editor/maths";
import { imageName, imagePath, imagesIn, imageUrl, setImagePicker, setImageSource, svgFile } from "./editor/images";
import { editValue, editValueAndWidth } from "./editor/popover";
import { setStampCardFile, setStampCardSource, stampCardsLoaded } from "./editor/stamp-card";
import { enableSlashMenu } from "./editor/slash-menu";
import { enableTemplateMenu } from "./editor/template-menu";
import { showTableTools } from "./editor/table";
import { enableTextTools } from "./editor/text-tools";
import { addressOf, fileInAddress } from "./address";
import { confirmDialog, promptDialog } from "./dialog";
import { applyDetail, detailFolder, detailsOfFolder, folderOf, normalizeFolder, onDetailChange, setSuggestions, showDetails } from "./details";
import { boxBlocks, parseWorksheet, readMeta, serializeWorksheet } from "./format/markdown";
import { embedFont, sheetFont, sheetFonts } from "./fonts";
import { gettingStarted } from "./getting-started";
import { printCopy, showFooter, showHeaders, showHintCards } from "./print";
import { type DeletedEntry, type Entry, entryOf, hideLibrary, isLibraryOpen, showLibrary, updateLibrary } from "./library";
import { inPackageOrder, type Package, packageFile, parsePackage, serializePackage, sheetFooter } from "./package";
import { Repository, type Settings } from "./git/repository";
import { type Account, type GitHubApp, type Purpose, type Tokens, SignInRefused, accepts, account, comeBack, finishSignIn, forgetSignIn, installUrl, keepSignIn, loadApp, refresh, rememberReturn, repositories, revoke, signedIn, signInUrl } from "./github";
import { askOtherTabs, forgetSessionTokens, forgetSettings, isLocked, onOtherTab, readSettings, storeSettings, storeTokens, tellOtherTabs, tokensOf, viaApp } from "./connection";
import { type Comparison, compareVersions } from "./history";
import { type Language, language, setLanguage, sheetLanguage, shortDate, t, translatePage } from "./i18n";
import { showLicenses } from "./licenses";
import { type BankTask, firstLine, pickTask, tasksIn } from "./task-bank";

translatePage(document.body);
/** Each sheet sets the label of its hints in its own language; this is the label before a worksheet is loaded. */
document.documentElement.style.setProperty("--hint-label", JSON.stringify(t("Hint")));

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const title = element<HTMLInputElement>("title");
const subject = element<HTMLInputElement>("subject");
const subtitle = element<HTMLInputElement>("subtitle");
const headerColorKey = "blattbauer.headerColor";
const nameLineKey = "blattbauer.nameLine";
const pointsTotalKey = "blattbauer.pointsTotal";
const status = element("status");
const settingsPanel = element("settings");
const settingsForm = element<HTMLFormElement>("connection-form");
const repositoryForm = element<HTMLFormElement>("repository-form");
declare const __VERSION__: string;

let repository: Repository | undefined;
/** The settings the repository was opened with, whose token renewing replaces in place. */
let connection: Settings | undefined;
/** Undefined until the server says it has the Blattbauer GitHub App, and where it has none. */
let gitHubApp: GitHubApp | undefined;
/** Whether the server could not be asked for the app, as offline, so signing in waits for the internet. */
let appUnreachable = false;
/** Why syncing stopped in a way the teacher has to act on: the sign-in ended, or GitHub refuses access to the storage location although it accepts the sign-in. */
let syncProblem: "expired" | "lost" | undefined;
/** Whether the teacher chose to try Blattbauer first, so the worksheets are only in this browser until GitHub is connected. */
let browserOnly = false;
let currentFile: string | undefined;
let meta: Record<string, unknown> = {};
let loading = false;
let saveTimer: number | undefined;
let commitTimer: number | undefined;
let busy: Promise<unknown> = Promise.resolve();

const editor = new Editor({
	element: element("editor"),
	extensions,
	content: { type: "doc", content: [{ type: "paragraph" }] },
	onUpdate: () => changed(),
	editorProps: {
		handleDrop: (_view, event) => dropImages(event),
		handlePaste: (_view, event) => pasteSvg(event),
		handleKeyDown: (_view, event) => slashMenuKey(event),
		handleDOMEvents: {
			dragover: (_view, event) => showImageDrop(event),
			dragleave: (view, event) => !view.dom.contains(event.relatedTarget as Node) && showImageDrop(),
		},
	},
});

function describe(error: unknown): string {
	const message = (error as Error).message;
	if (message.includes("403")) {
		return t("GitHub refused access. Check that the token is valid and has Contents: Read and write on this repository.");
	}
	if (message.includes("404")) {
		return t("GitHub knows no storage location at this address, or the token has no access to it.");
	}
	return message;
}

function describeOrOffline(error: unknown): string {
	return navigator.onLine ? describe(error) : t("You are offline. Connect to the internet to check the storage location.");
}

type Tone = "none" | "unsaved" | "busy" | "local" | "synced" | "error";

/** The full text shows in the tooltip and the version history; the toolbar shows words only when the teacher has to act. */
function setStatus(text: string, tone: Tone) {
	status.textContent = text;
	document.body.dataset.sync = tone;
	element("history-button").title = text;
	element("status-hint").textContent = tone === "none" ? t("Connect a storage location") : tone === "error" || syncProblem ? browserOnly ? t("Not saved") : t("Not saved on GitHub") : browserOnly ? t("Only in this browser") : "";
	element("sync").lastChild!.nodeValue = browserOnly ? t("Connect GitHub") : syncProblem === "expired" ? t("Sign in") : syncProblem === "lost" ? t("What now?") : tone === "error" ? t("Try again") : t("Update now");
	element("sync").title = browserOnly ? t("Opens the form to connect GitHub, which keeps your worksheets safe and brings them to your other devices") : syncTitle;
}

/** The tooltip of the page, already translated, for when GitHub is connected. */
const syncTitle = element("sync").title;

const onlyInThisBrowser = "Your worksheets are only in this browser. Connect GitHub to keep them safe and use them on other devices.";

/** Runs repository work one after another, so a sync never races a save. */
function queue<T>(work: () => Promise<T>): Promise<T> {
	const next = busy.then(work);
	busy = next.catch(() => undefined);
	return next;
}

function changed() {
	// While a storage location opens, a change would be saved into the one it replaces.
	if (loading || !repository || "opening" in document.body.dataset) {
		return;
	}
	setStatus(t("Unsaved changes"), "unsaved");
	clearTimeout(saveTimer);
	saveTimer = window.setTimeout(() => void save(), 800);
}

function currentMarkdown(): string {
	for (const [key, input] of [["title", title], ["subtitle", subtitle], ["subject", subject]] as const) {
		if (input.value.trim()) {
			meta[key] = input.value.trim();
		} else {
			delete meta[key];
		}
	}
	return serializeWorksheet({ meta, content: editor.getJSON() });
}

async function saveIfPending() {
	if (saveTimer !== undefined) {
		await save();
	}
}

function cancelSave() {
	clearTimeout(saveTimer);
	saveTimer = undefined;
}

function save(): Promise<void> {
	cancelSave();
	const file = currentFile;
	if (!repository) {
		return Promise.resolve();
	}
	const markdown = currentMarkdown();
	return queue(async () => {
		const target = file ?? currentFile ?? (currentFile = await unusedFileName(detailFolder(), slugify(title.value)));
		await repository!.write(target, markdown);
		if (!file) {
			await showFiles();
		}
		setStatus(t("Saved in this browser"), "local");
		clearTimeout(commitTimer);
		commitTimer = window.setTimeout(() => void commitAndSync(), 15000);
	});
}

/** A name makes the commit a named version of the current worksheet. */
async function commitAndSync(name = ""): Promise<void> {
	clearTimeout(commitTimer);
	commitTimer = undefined;
	await saveIfPending();
	if (!repository) {
		return;
	}
	const file = currentFile;
	try {
		const committed = await queue(() => file && name ? repository!.commit(name, file) : repository!.commit(file ? `Update ${file}` : "Update worksheets"));
		if (committed) {
			setStatus(t("Saved as a new version"), "local");
			await showHistory();
		}
		if (browserOnly) {
			setStatus(t(onlyInThisBrowser), "local");
		} else if (navigator.onLine) {
			await sync();
		} else {
			setStatus(t("Offline: changes will be saved on GitHub later"), "local");
		}
	} catch (error) {
		setStatus(t("Saving failed: {error}", { error: (error as Error).message }), "error");
	}
}

/** Returns whether the sync succeeded. */
async function sync(): Promise<boolean> {
	if (!repository || browserOnly) {
		return false;
	}
	setStatus(t("Updating…"), "busy");
	try {
		await queue(async () => {
			await renewToken(connection!);
			await repository!.sync();
		});
		syncProblem = undefined;
		await showFiles();
		if (currentFile && saveTimer === undefined) {
			// Typing during the read must not be replaced by the older file.
			const shown = currentMarkdown();
			const markdown = await repository.read(currentFile).catch(() => undefined);
			if (markdown !== undefined && markdown !== shown && currentMarkdown() === shown) {
				load(markdown);
			}
		}
		await showHistory();
		// Only now, so that it means the sync is done.
		setStatus(t("Saved on GitHub"), "synced");
		return true;
	} catch (error) {
		if (!syncProblem && connection && viaApp(connection) && /HTTP Error: 40[34]/.test((error as Error).message)) {
			const accepted = await accepts(connection.token);
			syncProblem = accepted === true ? "lost" : accepted === false ? "expired" : undefined;
		}
		if (syncProblem === "expired") {
			setStatus(t("Saved in this browser. Sign in to save on GitHub."), "local");
		} else if (syncProblem === "lost") {
			setStatus(t("Blattbauer may no longer save into {repository}.", { repository: repositoryName(connection!.url) }), "error");
		} else {
			setStatus(t("Updating with GitHub failed: {error}", { error: describe(error) }), "error");
		}
		return false;
	}
}

/**
 * A GitHub sign-in lasts eight hours, so its token is renewed shortly before it ends. Access tokens are never renewed.
 * GitHub ends the old refresh token with each renewal, so only one tab renews at a time and tells the others the new tokens.
 */
async function renewToken(settings: Settings) {
	const due = () => !!settings.refreshToken && Date.now() >= (settings.expiresAt ?? Infinity) - 5 * 60 * 1000;
	if (!due()) {
		return;
	}
	const renew = async () => {
		// Another tab may have renewed it while this one waited, and its message may not have arrived yet.
		const stored = readSettings();
		if (stored?.url === settings.url && stored.token && (stored.expiresAt ?? 0) > (settings.expiresAt ?? 0)) {
			Object.assign(settings, tokensOf(stored));
		}
		if (due() && settings.stay === false) {
			const tokens = await askOtherTabs(settings.url);
			if (tokens && (tokens.expiresAt ?? 0) > (settings.expiresAt ?? 0)) {
				Object.assign(settings, tokens);
			}
		}
		if (!due()) {
			return;
		}
		let renewed: Tokens;
		try {
			renewed = await refresh(settings.refreshToken!);
		} catch (error) {
			// Only GitHub's refusal ends the sign-in; without network or with a failing server it may still be valid.
			if (error instanceof SignInRefused) {
				syncProblem = "expired";
			}
			throw error;
		}
		Object.assign(settings, renewed);
		// Signed out meanwhile, here or in another tab, so the new tokens must not bring the sign-in back.
		const current = readSettings();
		if (!connection || connection.url !== settings.url || current?.url !== settings.url || !current.token) {
			return;
		}
		// The connection may have been replaced by one with the same storage location, as after changing the name, which needs the new tokens too.
		Object.assign(connection, renewed);
		storeTokens(settings.url, renewed);
		tellOtherTabs({ type: "tokens", url: settings.url, tokens: renewed });
	};
	// Without the browser's locks, this tab at least renews only once at a time.
	if (renewing?.settings !== settings) {
		const promise: Promise<void> = (navigator.locks ? navigator.locks.request("blattbauer.token", renew) : renew()).finally(() => {
			if (renewing?.promise === promise) {
				renewing = undefined;
			}
		});
		renewing = { settings, promise };
	}
	await renewing.promise;
}

let renewing: { settings: Settings; promise: Promise<void> } | undefined;

function load(markdown: string) {
	const worksheet = parseWorksheet(markdown);
	meta = worksheet.meta;
	title.value = String(meta.title ?? "");
	subtitle.value = String(meta.subtitle ?? "");
	subject.value = String(meta.subject ?? "");
	showDetails(meta, folderOf(currentFile));
	showPrintDetails();
	setStampCardFile(editor, currentFile);
	loading = true;
	editor.commands.setContent(worksheet.content);
	loading = false;
}

/** The sheet of the open worksheet, as the library shows previews of other sheets before it. */
function openSheet(): HTMLElement {
	return element("sheet-header").closest<HTMLElement>(".sheet")!;
}

function showPrintDetails() {
	showSheetLook(openSheet(), meta);
	showPointsTotal(element("points-total"), totalPoints(editor.state.doc), meta);
	element("header-name-line").setAttribute("aria-pressed", String(meta.nameLine === true));
	element("header-points-total").setAttribute("aria-pressed", String(meta.pointsTotal === true));
	for (const button of element("header-color-menu").querySelectorAll<HTMLElement>("button")) {
		button.setAttribute("aria-pressed", String(button.dataset.headerColor === (meta.color ?? "")));
	}
	showFooter(typeof meta.footer === "string" ? meta.footer : "");
	element("sheet-header").querySelector(".solution-label")!.textContent = t("Solution", {}, sheetLanguage(meta.language));
}

/** In the language of the sheet, as it prints with the sheet. */
function showPointsTotal(total: HTMLElement, count: number, meta: Record<string, unknown>) {
	const to = sheetLanguage(meta.language);
	total.hidden = meta.pointsTotal !== true || count === 0;
	total.textContent = count === 1 ? t("Total: 1 point", {}, to) : t("Total: {count} points", { count }, to);
}

/** The header color, the name line, the language and the font of a worksheet, shared by the sheet and the preview of a version. */
function showSheetLook(sheet: HTMLElement, meta: Record<string, unknown>) {
	const header = sheet.querySelector<HTMLElement>(".sheet-header")!;
	if (typeof meta.color === "string") {
		header.dataset.color = meta.color;
		sheet.dataset.headerColor = meta.color;
	} else {
		delete header.dataset.color;
		delete sheet.dataset.headerColor;
	}
	header.querySelector(".name-line")?.remove();
	if (meta.nameLine === true) {
		const nameLine = document.createElement("span");
		nameLine.className = "name-line";
		// The same word in German and English, the languages Blattbauer has sheet texts in.
		nameLine.textContent = "Name:";
		header.firstElementChild!.after(nameLine);
	}
	if (typeof meta.language === "string") {
		sheet.lang = meta.language;
	} else {
		sheet.removeAttribute("lang");
	}
	if (typeof meta.font === "string" && Object.hasOwn(sheetFonts, meta.font)) {
		sheet.dataset.font = meta.font;
	} else {
		delete sheet.dataset.font;
	}
	void embedFont(sheetFont(meta.font));
	sheet.style.setProperty("--hint-label", JSON.stringify(t("Hint", {}, sheetLanguage(meta.language))));
}

/** Opening another worksheet adds a step to the browser's history, so going back returns to the one before. */
async function open(file: string, step = true) {
	if (saveTimer !== undefined || commitTimer !== undefined) {
		await commitAndSync();
	}
	currentFile = file;
	showInAddress(file, step);
	load(await repository!.read(file));
	await showFiles();
	await showHistory();
}

/** Refreshes everything that lists the worksheets: the name in the header, the address, the suggestions in the details and the library. */
async function showFiles() {
	showInAddress(currentFile);
	const name = currentFile ? (title.value.trim() || fileName(currentFile)) : undefined;
	element("file-name").textContent = name ?? t("No worksheet");
	document.title = name ? `${name} – Blattbauer` : "Blattbauer";
	element("start").hidden = currentFile !== undefined || !repository;
	element("file-folder").textContent = folderOf(currentFile).split("/").join(" / ");
	const entries = await catalog();
	const packages = await packagesOf();
	const folders = new Set<string>();
	for (const path of [...entries.map(entry => entry.folder), ...packages.keys()]) {
		for (let folder = path; folder; folder = folderOf(folder)) {
			folders.add(folder);
		}
	}
	const sorted = (values: Iterable<string>) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
	setSuggestions(sorted(folders), sorted(entries.flatMap(entry => entry.topics)));
	updateLibrary(entries, currentFile, packages);
}

async function packagesOf(): Promise<Map<string, Package>> {
	const packages = new Map<string, Package>();
	for (const folder of await repository!.listPackageFolders()) {
		packages.set(folder, parsePackage(await repository!.read(`${folder}/${packageFile}`)));
	}
	return packages;
}

async function savePackage(folder: string, pack: Package) {
	const file = `${folder}/${packageFile}`;
	await queue(() => repository!.write(file, serializePackage(pack)));
	await queue(() => repository!.commit(`Update ${file}`));
	await commitAndSync();
}

/** A renamed worksheet keeps its place in the package of its folder. */
async function renameInPackage(from: string, to: string) {
	const file = `${folderOf(from)}/${packageFile}`;
	const source = folderOf(from) && await repository!.read(file).catch(() => undefined);
	const pack = source ? parsePackage(source) : undefined;
	const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);
	const index = pack?.order.indexOf(name(from)) ?? -1;
	if (pack && index >= 0) {
		pack.order[index] = name(to);
		await queue(() => repository!.write(file, serializePackage(pack)));
	}
}

/** Reads the worksheets one after another, asking `include` about each only when its turn comes. */
async function readWorksheets(include = (_file: string) => true): Promise<{ entry: Entry; markdown: string }[]> {
	const sheets: { entry: Entry; markdown: string }[] = [];
	for (const file of await repository?.listWorksheets() ?? []) {
		if (include(file)) {
			const markdown = await repository!.read(file);
			sheets.push({ entry: entryOf(file, readMeta(markdown)), markdown });
		}
	}
	return sheets;
}

async function catalog(): Promise<Entry[]> {
	const changes = await repository?.lastChanges();
	return (await readWorksheets()).map(({ entry }) => ({ ...entry, changed: changes?.get(entry.file) }));
}

/** Keeps the worksheet in the address, so reloading the page opens it again. */
function showInAddress(file: string | undefined, step = false) {
	const address = addressOf(file);
	if (step && address !== location.pathname) {
		history.pushState(null, "", address);
	} else {
		history.replaceState(history.state, "", address);
	}
}

const positionKey = "blattbauer.position";

/**
 * Kept for this tab only, so a reload returns to the same place without the place ending up in shared links.
 * The place is the block at the top of the window, as the height of the blocks above it is only estimated until they have been in view.
 */
function rememberPosition() {
	if (currentFile) {
		const { from, to } = editor.state.selection;
		const tops = [...editor.view.dom.children].map(block => block.getBoundingClientRect());
		const block = Math.max(0, tops.findIndex(({ bottom }) => bottom > 0));
		sessionStorage.setItem(positionKey, JSON.stringify({ file: currentFile, block, offset: -(tops[block]?.top ?? 0), from, to }));
	}
}

function restorePosition(file: string) {
	const position = JSON.parse(sessionStorage.getItem(positionKey) ?? "null") as { file: string; block: number; offset: number; from: number; to: number } | null;
	sessionStorage.removeItem(positionKey);
	if (position?.file !== file) {
		return;
	}
	const size = editor.state.doc.content.size;
	editor.chain().setTextSelection({ from: Math.min(position.from, size), to: Math.min(position.to, size) }).focus(null, { scrollIntoView: false }).run();
	// Again in the frames after, as the blocks around the place only get their height once they are near the window.
	const place = (frames: number) => requestAnimationFrame(() => {
		const block = editor.view.dom.children[position.block];
		if (block && frames > 0) {
			scrollTo(0, scrollY + block.getBoundingClientRect().top + position.offset);
			place(frames - 1);
		}
	});
	place(3);
}

function fileName(file: string): string {
	return file.slice(file.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

async function moveTo(folder: string) {
	const from = currentFile;
	if (!repository || !from || folderOf(from) === folder) {
		return;
	}
	await save();
	const to = await unusedFileName(folder, fileName(from));
	await queue(() => repository!.move(from, to));
	currentFile = to;
	setStampCardFile(editor, to);
	const named = detailsOfFolder(folder);
	if (!subject.value.trim() && named.subject) {
		subject.value = named.subject;
		changed();
	}
	if ((meta.grade ?? "") === "" && named.grade !== undefined) {
		meta.grade = named.grade;
		changed();
	}
	showDetails(meta, folder);
	await showFiles();
	await showHistory();
	await commitAndSync();
}

/** The open worksheet moves as from the details, which also fills its subject and grade from the folder. */
async function moveWorksheet(file: string, folder: string) {
	if (file === currentFile) {
		await moveTo(folder);
		return;
	}
	const to = await unusedFileName(folder, fileName(file));
	await queue(() => repository!.move(file, to));
	await showFiles();
	await commitAndSync();
}

/**
 * Replaces the list only once the versions are read, so it never stands empty meanwhile and two overlapping calls do not both add their entries.
 * A call for a worksheet that was closed meanwhile stops, so it cannot replace the history of the one opened since.
 */
async function showHistory() {
	const list = element("history");
	element("save-named").hidden = !repository || !currentFile;
	if (!repository || !currentFile) {
		list.replaceChildren();
		list.hidden = false;
		return;
	}
	if (!historyOpen) {
		// Until it is listed again, as it may still list the versions of another worksheet.
		list.hidden = true;
		return;
	}
	const file = currentFile;
	const versions = await repository.history(file);
	if (file !== currentFile) {
		return;
	}
	list.replaceChildren();
	list.hidden = false;
	historyCounts.disconnect();
	const days = new Map<string, string>();
	const day = (date: Date) => {
		const key = date.toDateString();
		return days.get(key) ?? days.set(key, dayOf(date)).get(key)!;
	};
	/** A named version shows everything since the named version before it; an automatic save only its own step. */
	const entry = (index: number) => {
		const version = versions[index];
		const previous = version.named ? versions.slice(index + 1).find(older => older.named) : versions[index + 1];
		const button = document.createElement("button");
		button.className = version.named ? "history-named" : "history-auto";
		const label = document.createElement("span");
		const count = document.createElement("small");
		count.className = "history-count";
		if (version.named) {
			label.textContent = version.message;
			const date = document.createElement("small");
			date.textContent = shortDate(version.date);
			button.innerHTML = `<svg class="icon"><use href="#i-mark"/></svg>`;
			button.append(label, count, date);
		} else {
			label.textContent = `${day(version.date)}, ${timeOfDay.format(version.date)}`;
			button.append(label, count);
		}
		const changes = () => compareWithPrevious(file, version.oid, previous?.oid);
		uncounted.set(button, async () => {
			const { added, removed } = await changes();
			count.replaceChildren(...countOf(added, removed));
		});
		historyCounts.observe(button);
		const preview = async () => {
			previewed = button;
			const comparison = await changes();
			if (previewed === button) {
				showPreview(button, version.named ? version.message : label.textContent!, version.named ? previous ? t("Since “{name}”", { name: previous.message }) : t("Since the start") : undefined, comparison);
			}
		};
		button.addEventListener("mouseenter", preview);
		button.addEventListener("focus", preview);
		button.addEventListener("mouseleave", hidePreview);
		button.addEventListener("blur", hidePreview);
		button.addEventListener("click", () => {
			hidePreview();
			void showVersion(file, version.oid, version.named ? version.message : t("Automatic save"), version.date);
		});
		const item = document.createElement("li");
		item.append(button);
		return item;
	};
	const group = (key: string, label: string, members: number[], shownFirst = false) => {
		const toggle = document.createElement("button");
		toggle.className = "history-toggle";
		toggle.textContent = label;
		const inner = document.createElement("ul");
		const changed = shownFirst ? collapsedGroups : expandedGroups;
		const open = (shown: boolean) => {
			if (shown && !inner.hasChildNodes()) {
				inner.append(...members.map(entry));
			}
			inner.hidden = !shown;
			toggle.setAttribute("aria-expanded", String(shown));
			if (shown !== shownFirst) {
				changed.add(key);
			} else {
				changed.delete(key);
			}
		};
		open(changed.has(key) !== shownFirst);
		toggle.addEventListener("click", () => open(toggle.getAttribute("aria-expanded") !== "true"));
		const item = document.createElement("li");
		item.append(toggle, inner);
		return item;
	};
	const saves = (count: number) => count === 1 ? t("1 automatic save") : t("{count} automatic saves", { count });
	let index = 0;
	// Saves since the newest named version, or all of them when nothing was named yet, are grouped by day.
	while (index < versions.length && !versions[index].named) {
		const first = day(versions[index].date);
		const members: number[] = [];
		while (index < versions.length && !versions[index].named && day(versions[index].date) === first) {
			members.push(index++);
		}
		list.append(group(first, `${first} · ${saves(members.length)}`, members, true));
	}
	while (index < versions.length) {
		const named = index++;
		const members: number[] = [];
		while (index < versions.length && !versions[index].named) {
			members.push(index++);
		}
		list.append(entry(named));
		if (members.length) {
			list.append(group(versions[named].oid, saves(members.length), members));
		}
	}
}

/** A long history takes long to list, so it is listed when it is opened and while it shows, rather than after every save. */
let historyOpen = false;
const timeOfDay = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const uncounted = new WeakMap<Element, () => Promise<void>>();
/** Compares a version only once its entry is scrolled into view, as comparing a long history keeps the browser busy for long. */
const historyCounts = new IntersectionObserver(entries => {
	for (const { target, isIntersecting } of entries) {
		if (isIntersecting) {
			historyCounts.unobserve(target);
			void uncounted.get(target)!();
		}
	}
});

/** Keeps the groups the teacher opened open when the history is shown again after the next save. */
const expandedGroups = new Set<string>();
/** The saves since the last named version are open at first, as the steps the teacher is still working through. */
const collapsedGroups = new Set<string>();

function dayOf(date: Date): string {
	return date.toDateString() === new Date().toDateString() ? t("Today") : shortDate(date);
}

function countOf(added: number, removed: number): HTMLElement[] {
	return [
		...(added ? [Object.assign(document.createElement("ins"), { textContent: `+${added}` })] : []),
		...(removed ? [Object.assign(document.createElement("del"), { textContent: `−${removed}` })] : []),
	];
}

/** Versions never change, so each comparison is read and worked out only once. */
const comparisons = new Map<string, Promise<Comparison>>();

function compareWithPrevious(file: string, oid: string, previous: string | undefined): Promise<Comparison> {
	const key = `${file}:${oid}:${previous}`;
	if (!comparisons.has(key)) {
		comparisons.set(key, Promise.all([previous ? repository!.readVersion(previous, file) : "", repository!.readVersion(oid, file)]).then(([before, after]) => compareVersions(before, after)));
	}
	return comparisons.get(key)!;
}

const previewLength = 4;

function showPreview(button: HTMLElement, title: string, since: string | undefined, comparison: Comparison) {
	const card = element("history-preview");
	const heading = document.createElement("strong");
	heading.textContent = title;
	const caption = since ? [Object.assign(document.createElement("small"), { textContent: since })] : [];
	const lines = comparison.changes.slice(0, previewLength).map(change => {
		const line = document.createElement("p");
		if ("figure" in change) {
			line.className = "history-figure";
			line.textContent = t("Figure changed");
		} else {
			line.append(...change.parts.map((part, index) => part.change ? Object.assign(document.createElement(part.change === "added" ? "ins" : "del"), { textContent: part.text }) : shorten(part.text, index, change.parts.length)));
		}
		return line;
	});
	if (!comparison.changes.length) {
		lines.push(Object.assign(document.createElement("p"), { className: "history-note", textContent: t("Only the layout changed") }));
	} else if (comparison.changes.length > previewLength) {
		lines.push(Object.assign(document.createElement("p"), { className: "history-note", textContent: t("+{count} more", { count: String(comparison.changes.length - previewLength) }) }));
	}
	const hint = Object.assign(document.createElement("small"), { textContent: t("Click to see this version") });
	card.replaceChildren(heading, ...caption, ...lines, hint);
	card.hidden = false;
	card.style.left = `${Math.max(8, element("history-menu").getBoundingClientRect().left - card.offsetWidth - 8)}px`;
	card.style.top = `${Math.max(8, Math.min(button.getBoundingClientRect().top, innerHeight - card.offsetHeight - 8))}px`;
}

/** The entry under the pointer or focus, so a slow comparison does not show a card for an entry already left. */
let previewed: HTMLElement | undefined;

function hidePreview() {
	previewed = undefined;
	element("history-preview").hidden = true;
}

const versionDialog = element<HTMLDialogElement>("version-preview");
/** Not editable, so looking at an old version never changes it; only the restore button takes it over. */
const versionEditor = new Editor({ element: element("version-preview-editor"), extensions, editable: false });
/** The Markdown of the version in the preview, which the restore button loads. */
let shownVersion: string | undefined;

async function showVersion(file: string, oid: string, name: string, date: Date) {
	const markdown = await repository!.readVersion(oid, file);
	const worksheet = parseWorksheet(markdown);
	element("version-preview-title").textContent = name;
	element("version-preview-date").textContent = date.toLocaleString();
	element("version-preview-sheet-title").textContent = String(worksheet.meta.title ?? "");
	element("version-preview-sheet-subtitle").textContent = String(worksheet.meta.subtitle ?? "");
	showSheetLook(versionDialog.querySelector(".sheet")!, worksheet.meta);
	versionEditor.commands.setContent(worksheet.content);
	shownVersion = markdown;
	versionDialog.returnValue = "";
	versionDialog.showModal();
}

/** Keeps only the unchanged words next to a change, so the change itself fits on the card. */
function shorten(text: string, index: number, count: number): string {
	const keep = 40;
	if (text.length <= keep) {
		return text;
	}
	if (index === 0) {
		return `…${text.slice(-keep)}`;
	}
	if (index === count - 1) {
		return `${text.slice(0, keep)}…`;
	}
	return `${text.slice(0, keep / 2)} … ${text.slice(-keep / 2)}`;
}

function slugify(name: string): string {
	return name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

/** Finds a path in the folder for a new or moved worksheet that does not overwrite another one. */
async function unusedFileName(folder: string, name: string): Promise<string> {
	const path = `${folder ? `${folder}/` : ""}${name || "untitled"}`;
	const files = await repository!.listWorksheets();
	let file = `${path}.md`;
	for (let number = 2; files.includes(file); number++) {
		file = `${path}-${number}.md`;
	}
	return file;
}

async function newWorksheet(folder: string) {
	if (!repository) {
		openSettings();
		return;
	}
	const name = await promptDialog(folder ? t("Name of the new worksheet in {folder}", { folder }) : t("Name of the new worksheet"), t("Create"));
	const slug = slugify(name ?? "");
	if (!name || !slug) {
		return;
	}
	hideLibrary();
	const file = `${folder ? `${folder}/` : ""}${slug}.md`;
	if ((await repository.listWorksheets()).includes(file)) {
		await open(file);
		return;
	}
	await queue(() => repository!.write(file, serializeWorksheet({
		meta: { title: name.trim(), ...detailsOfFolder(folder), ...localStorage.getItem(headerColorKey) ? { color: localStorage.getItem(headerColorKey) } : {}, ...localStorage.getItem(nameLineKey) ? { nameLine: true } : {}, ...localStorage.getItem(pointsTotalKey) ? { pointsTotal: true } : {} },
		content: { type: "doc", content: [{ type: "paragraph" }] },
	})));
	await open(file);
	await commitAndSync();
}

/** Git keeps no empty folders, so a new folder starts with an empty package file. */
async function newFolder(parent: string): Promise<string | undefined> {
	if (!repository) {
		openSettings();
		return undefined;
	}
	const name = normalizeFolder(await promptDialog(parent ? t("Name of the new folder in {folder}", { folder: parent }) : t("Name of the new folder"), t("Create")) ?? "");
	if (!name) {
		return undefined;
	}
	const folder = parent ? `${parent}/${name}` : name;
	const file = `${folder}/${packageFile}`;
	if (!(await repository.listPackageFolders()).includes(folder)) {
		await queue(() => repository!.write(file, ""));
		await queue(() => repository!.commit(`Create ${folder}`));
		void commitAndSync();
	}
	await showFiles();
	return folder;
}

/** Copies a worksheet with all its tasks and details next to the original, so a variant does not start from scratch. */
async function copyWorksheet(file: string) {
	if (file === currentFile && saveTimer !== undefined) {
		await save();
	}
	const original = parseWorksheet(await queue(() => repository!.read(file)));
	const title = String(original.meta.title ?? fileName(file));
	const name = await promptDialog(t("Name of the copy"), t("Copy"), t("{title} (copy)", { title }));
	const slug = slugify(name ?? "");
	if (!name || !slug) {
		return;
	}
	hideLibrary();
	const copy = await unusedFileName(folderOf(file), slug);
	await queue(() => repository!.write(copy, serializeWorksheet({ ...original, meta: { ...original.meta, title: name.trim() } })));
	await open(copy);
	await commitAndSync();
}

/** Renames the file along with the title, as new worksheets and copies are named after their title. */
async function renameWorksheet(file: string) {
	const isOpen = file === currentFile;
	if (isOpen && saveTimer !== undefined) {
		await save();
	}
	const worksheet = parseWorksheet(await queue(() => repository!.read(file)));
	const before = String(worksheet.meta.title ?? fileName(file));
	const name = (await promptDialog(t("New name of the worksheet"), t("Rename"), before))?.trim();
	const slug = slugify(name ?? "");
	if (!name || !slug || name === before) {
		return;
	}
	if (isOpen) {
		title.value = name;
		await save();
	} else {
		await queue(() => repository!.write(file, serializeWorksheet({ ...worksheet, meta: { ...worksheet.meta, title: name } })));
	}
	const to = slug === fileName(file) ? file : await unusedFileName(folderOf(file), slug);
	if (to !== file) {
		await queue(() => repository!.move(file, to));
		await renameInPackage(file, to);
		if (isOpen) {
			currentFile = to;
		}
	}
	await showFiles();
	if (isOpen) {
		await showHistory();
	}
	await commitAndSync();
}

async function deleteWorksheet(file: string) {
	const markdown = await queue(() => repository!.read(file));
	const { title } = entryOf(file, readMeta(markdown));
	if (!await confirmDialog(t("Delete {title}? You can restore it from the trash in the library.", { title }), t("Delete"))) {
		return;
	}
	const wasOpen = file === currentFile;
	if (wasOpen) {
		cancelSave();
	} else if (saveTimer !== undefined || commitTimer !== undefined) {
		await commitAndSync();
	}
	await queue(() => repository!.remove(file));
	await queue(() => repository!.commit(`Delete ${file}`));
	offerUndo({ file, markdown, wasOpen }, title);
	if (file === currentFile) {
		currentFile = undefined;
		const [next] = await repository!.listWorksheets();
		if (next) {
			await open(next, false);
		} else {
			load("");
			await showFiles();
			await showHistory();
		}
	} else {
		await showFiles();
	}
	await commitAndSync();
}

interface Deleted {
	file: string;
	markdown: string;
	wasOpen: boolean;
}

/** The worksheet deleted last, kept in memory while the toast offers to bring it back. */
let deleted: Deleted | undefined;
let undoTimer: number | undefined;
const undoToast = element("undo-toast");

function offerUndo(worksheet: Deleted, title: string) {
	deleted = worksheet;
	element("undo-text").textContent = t("{title} deleted", { title });
	undoToast.hidden = false;
	clearTimeout(undoTimer);
	undoTimer = window.setTimeout(hideUndo, 10000);
}

function hideUndo() {
	clearTimeout(undoTimer);
	deleted = undefined;
	undoToast.hidden = true;
}

async function undoDelete() {
	const worksheet = deleted;
	hideUndo();
	if (!worksheet || !repository) {
		return;
	}
	await restoreWorksheet(worksheet);
}

/** Writes the deleted worksheet back to its path as a new version, so it returns with its content and its folder. */
async function restoreWorksheet(worksheet: Deleted) {
	const file = await unusedFileName(folderOf(worksheet.file), fileName(worksheet.file));
	await queue(() => repository!.write(file, worksheet.markdown));
	await queue(() => repository!.commit(`Restore ${file}`));
	if (worksheet.wasOpen) {
		await open(file);
	} else {
		await showFiles();
	}
	await commitAndSync();
}

async function deletedWorksheets(): Promise<DeletedEntry[]> {
	return await Promise.all((await repository!.deletedWorksheets()).map(async ({ file, version, date }) =>
		({ ...entryOf(file, readMeta(await repository!.readVersion(version, file)), date), version })));
}

async function restoreFromTrash({ file, version }: DeletedEntry) {
	if (deleted?.file === file) {
		hideUndo();
	}
	await restoreWorksheet({ file, markdown: await repository!.readVersion(version, file), wasOpen: false });
}

/** `carry` brings the worksheets of the storage location before along, as they could not be uploaded there. */
async function connect(settings: Settings, carry = !!localStorage.getItem(carryKey)) {
	// Read before the sync below shows the files and with them the address.
	const shown = fileInAddress(location.pathname);
	document.body.dataset.opening = "";
	browserOnly = !settings.url;
	connection = settings;
	// Typing while the storage location opens would go into the copy it replaces, so the editor waits until it is open.
	editor.setEditable(false, false);
	syncProblem = undefined;
	carryToNext = false;
	setStatus(t("Opening the storage location…"), "busy");
	let syncLater = false;
	try {
		await busy;
		cancelSave();
		repository = undefined;
		currentFile = undefined;
		// The getting started worksheet stays behind unchanged, as a storage location with worksheets of its own does not need it.
		repository = await Repository.open(settings, (["de", "en"] as const).map(gettingStarted), carry);
		// The carried worksheets are in the new storage location now; after a failure the note stays, so the next opening brings them along.
		localStorage.removeItem(carryKey);
		element("settings-notice").hidden = true;
		if (!await repository.hasCommits() && (await repository.listWorksheets()).length === 0) {
			const { file, markdown } = gettingStarted(language);
			await queue(() => repository!.write(file, markdown));
			await queue(() => repository!.commit("Add the getting started worksheet"));
		}
		await queue(() => repository!.commit("Update worksheets"));
		let files = await repository.listWorksheets();
		// GitHub can take long to answer, so the copy in this browser shows first; only a worksheet in the address it lacks waits for the sync.
		syncLater = navigator.onLine && files.length > 0 && (!shown || files.includes(shown));
		const synced = !syncLater && navigator.onLine && await sync();
		if (synced) {
			files = await repository.listWorksheets();
		}
		if (shown && files.includes(shown)) {
			await open(shown, false);
			restorePosition(shown);
		} else if (files.length > 0) {
			await open(files[0], false);
		} else {
			await showFiles();
			if (synced) {
				setStatus(t("Connected. Start writing your first worksheet"), "synced");
			}
		}
		if (browserOnly) {
			setStatus(t(onlyInThisBrowser), "local");
		}
	} catch (error) {
		syncLater = false;
		setStatus(t("Could not open the storage location: {error}", { error: describe(error) }), "error");
	} finally {
		delete document.body.dataset.opening;
		// Editable only now that the worksheet of this storage location shows; a later failure such as a refused sync leaves the copy usable.
		editor.setEditable(!!repository, false);
	}
	if (syncLater) {
		await sync();
	}
}

const depthOf = ($pos: ResolvedPos, names: string[]) => [...Array($pos.depth + 1).keys()].findLast(depth => names.includes($pos.node(depth).type.name));

/** A block added from an empty paragraph takes its place, so no empty line is left above it. */
const isEmptyParagraph = ($from: ResolvedPos, depth: number) =>
	$from.depth === depth && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;

/**
 * Blocks a box can hold stay in the box the cursor is in, and in its column there, so text can be added before or after a table in the same border.
 * Blocks go into the column of the worksheet the cursor is in, except a page break, which would break no page there.
 */
const insertAfterCurrentBlock = (content: JSONContent) => {
	const { $from } = editor.state.selection;
	const box = boxBlocks.includes(content.type!) ? depthOf($from, ["box"]) : undefined;
	const inColumn = $from.depth >= 2 && $from.node(2).type.name === "column" && content.type !== "pageBreak";
	const depth = box !== undefined ? ($from.node(box + 1)?.type.name === "columns" ? box + 3 : box + 1) : inColumn ? 3 : 1;
	const position = isEmptyParagraph($from, depth)
		? { from: $from.before(depth), to: $from.after(depth) }
		: $from.depth >= depth ? $from.after(depth) : editor.state.selection.to;
	editor.chain().insertContentAt(position, content).focus().run();
};

/**
 * Choices and subtasks join the task the cursor is in, after a selected block instead of in its place. Outside of tasks they start a new task, typed into at its question.
 * A choice in styled text stays in it, without a task and so without a number.
 * A choice goes below the block of the subtask the cursor is in, and after the subtasks if the cursor is in its answers already.
 */
const insertTaskPart = (template: JSONContent) => {
	const { selection } = editor.state;
	const part = template.content![1];
	const $cursor = selection.$from;
	const subtask = depthOf($cursor, ["subtask"]);
	if (part.type === "choice" && subtask !== undefined && !(selection instanceof NodeSelection)) {
		const at = $cursor.node(subtask + 1).type.name === "choice" ? $cursor.after(subtask - 1) : $cursor.after(subtask + 1);
		editor.chain().insertContentAt(at, part).setTextSelection(at + 2).focus().run();
		return;
	}
	if (selection instanceof NodeSelection ? ["task", "column"].includes(selection.$from.parent.type.name) && editor.isActive("task") : editor.isActive("task")) {
		const chain = editor.chain().focus();
		const after = selection instanceof NodeSelection ? selection.to : selection.$from.parent.type.name === "taskTitle" ? selection.$from.after() : undefined;
		(after === undefined ? chain.insertContent(part) : chain.insertContentAt(after, part)).run();
		return;
	}
	if (boxBlocks.includes(part.type!) && editor.isActive("box")) {
		insertAfterCurrentBlock(part);
		return;
	}
	insertAfterCurrentBlock(template);
	const { $from } = editor.state.selection;
	editor.commands.setTextSelection($from.start(depthOf($from, ["task"])!) + 1);
};

/**
 * Writing space belongs to the task the cursor is in, right after the paragraph the cursor is in. The first paragraph of a task stays, as it holds the instruction.
 * A table, list, image or figure goes into the solution steps the cursor is in, as they hold such blocks too, and into the column the cursor is in.
 * In a subtask it goes below the block the cursor is in, so each part of a task gets its own.
 * The columns of a styled box take only what the box can hold, so other blocks go after the box.
 */
const insertInTaskOrAfter = (content: JSONContent) => {
	if (content.type === "figure" && insertIntoCell(content)) {
		return;
	}
	const { selection } = editor.state;
	const { $from } = selection;
	/** A selected block lies one level deeper than the position before it, as the paragraph a cursor is in does. */
	const blockDepth = selection instanceof NodeSelection ? $from.depth + 1 : $from.depth;
	for (let depth = blockDepth - 1; depth > 0; depth--) {
		const parent = $from.node(depth);
		const isColumn = parent.type.name === "column" && ($from.node(depth - 2).type.name !== "box" || boxBlocks.includes(content.type!));
		if (parent.type.name === "task" || isColumn || (["solution", "subtask"].includes(parent.type.name) && parent.canReplaceWith(parent.childCount, parent.childCount, editor.schema.nodes[content.type!]))) {
			const position = isEmptyParagraph($from, depth + 1) && (isColumn || $from.index(depth) > (parent.firstChild?.type.name === "taskTitle" ? 1 : 0))
				? { from: $from.before(depth + 1), to: $from.after(depth + 1) }
				: depth + 1 === blockDepth && selection instanceof NodeSelection ? selection.to : $from.after(depth + 1);
			editor.chain().insertContentAt(position, content).focus().run();
			return;
		}
	}
	insertAfterCurrentBlock(content);
};

const insertAndEnter = (template: JSONContent, offset = 1) => {
	insertInTaskOrAfter(template);
	const { $from } = editor.state.selection;
	editor.commands.setTextSelection($from.start(depthOf($from, [template.type!])!) + offset);
};

function cellDepthAtCursor(): number | undefined {
	return depthOf(editor.state.selection.$from, ["tableCell", "tableHeader"]);
}

/** A cell holds one figure below its text, so a figure chosen in a cell takes the place of the one it may have. */
function insertIntoCell(figure: JSONContent): boolean {
	const depth = cellDepthAtCursor();
	if (depth === undefined) {
		return false;
	}
	const { $from } = editor.state.selection;
	const at = $from.start(depth) + $from.node(depth).firstChild!.nodeSize;
	editor.chain().insertContentAt({ from: at, to: $from.end(depth) }, figure).setNodeSelection(at).focus().run();
	return true;
}

function caret(position: number): DOMRect {
	const { left, top, bottom } = editor.view.coordsAtPos(position);
	return new DOMRect(left, top, 0, bottom - top);
}

/** The blocks of the menu, which are added after the cursor on a click or dragged to their place. */
const blockTemplates: Record<string, JSONContent> = {
	heading: { type: "heading", attrs: { level: 2 } },
	text: { type: "paragraph" },
	task: { type: "task", content: [{ type: "paragraph" }] },
	choice: { type: "task", content: [{ type: "paragraph" }, { type: "choice", content: [{ type: "choiceItem" }] }] },
	subtasks: { type: "task", content: [{ type: "paragraph" }, { type: "subtasks", content: [{ type: "subtask", content: [{ type: "paragraph" }] }] }] },
	match: { type: "task", content: [{ type: "paragraph" }, { type: "match", content: [{ type: "matchPair", content: [{ type: "matchLeft" }, { type: "matchRight" }] }] }] },
	bullets: { type: "bulletList", content: [{ type: "bulletItem" }] },
	timeline: { type: "timeline", content: [{ type: "timelineEntry", content: [{ type: "timelineTime" }, { type: "timelineText" }] }] },
	note: { type: "note", content: [{ type: "paragraph" }] },
	solution: { type: "solution", content: [{ type: "paragraph" }] },
	hint: { type: "hint", content: [{ type: "paragraph" }] },
	/** The texts go onto the sheet, so they are in the language of the worksheet, read when the summary is added. */
	get score(): JSONContent {
		const to = sheetLanguage(meta.language);
		return {
			type: "score",
			content: [
				t("Points: {field} out of {total} (pass mark: {pass})", {}, to),
				t("{circle} passed {circle} not passed Date/initials: {fill}", {}, to),
			].map(line => ({
				type: "scoreLine",
				content: line.split(/(\{\w+\})/).filter(Boolean).map(part => part === "{circle}"
					? { type: "circle" }
					: /^\{\w+\}$/.test(part) ? { type: "scoreElement", attrs: { kind: part.slice(1, -1) } } : { type: "text", text: part }),
			})),
		};
	},
	/** Each self-check gets its own seed, so two of them do not shuffle alike. */
	get selfCheck(): JSONContent {
		return { type: "selfCheck", attrs: { seed: Math.floor(Math.random() * 1000000) } };
	},
	stampCard: { type: "stampCard" },
	lines: { type: "lines", attrs: { kind: "lines", rows: 3 } },
	/** Each new set gets its own numbers, also when it is dragged in. */
	get exercises(): JSONContent {
		return { type: "exercises", attrs: { seed: newSeed() } };
	},
	pagebreak: { type: "pageBreak" },
	table: {
		type: "table",
		content: ["tableHeader", "tableCell", "tableCell"].map(cell => ({ type: "tableRow", content: Array.from({ length: 3 }, () => ({ type: cell, content: [{ type: "paragraph" }] })) })),
	},
};

const commands: Record<string, () => void> = {
	undo: () => editor.chain().focus().undo().run(),
	redo: () => editor.chain().focus().redo().run(),
	heading: () => insertAfterCurrentBlock(blockTemplates.heading),
	text: () => insertAfterCurrentBlock(blockTemplates.text),
	bold: () => editor.chain().focus().toggleBold().run(),
	italic: () => editor.chain().focus().toggleItalic().run(),
	underline: () => editor.chain().focus().toggleUnderline().run(),
	highlight: () => editor.chain().focus().toggleMark("highlight").run(),
	task: () => insertAfterCurrentBlock(blockTemplates.task),
	choice: () => insertTaskPart(blockTemplates.choice),
	subtasks: () => insertTaskPart(blockTemplates.subtasks),
	match: () => insertTaskPart(blockTemplates.match),
	lines: () => insertInTaskOrAfter(blockTemplates.lines),
	exercises: () => insertInTaskOrAfter(blockTemplates.exercises),
	pagebreak: () => insertAfterCurrentBlock(blockTemplates.pagebreak),
	score: () => insertAfterCurrentBlock(blockTemplates.score),
	selfCheck: () => insertAfterCurrentBlock(blockTemplates.selfCheck),
	stampCard: () => insertAfterCurrentBlock(blockTemplates.stampCard),
	grades: () => insertAfterCurrentBlock({ type: "gradingScale" }),
	taskBank: async () => {
		const tasks: BankTask[] = (await readWorksheets(file => file !== currentFile)).flatMap(({ entry, markdown }) => tasksIn(entry, markdown));
		const task = await pickTask(tasks);
		if (task) {
			insertAfterCurrentBlock(task);
		}
	},
	qr: async () => {
		const url = await editValue(editor, caret(editor.state.selection.from), { ...qrOptions, value: "" });
		if (url) {
			insertInTaskOrAfter({ type: "qr", attrs: { url } });
		}
	},
	arithmetic: async () => {
		const value = await editValue(editor, caret(editor.state.selection.from), { ...arithmeticOptions, value: "" });
		if (value) {
			insertInTaskOrAfter({ type: "arithmetic", attrs: { source: arithmeticSource(value) } });
		}
	},
	/** In a table cell the image goes into the text, as a small picture beside a word. */
	image: () => {
		const existing = new Set<PmNode>();
		editor.state.doc.descendants(node => {
			existing.add(node);
		});
		const type = cellDepthAtCursor() === undefined && depthOf(editor.state.selection.$from, ["matchLeft", "matchRight"]) === undefined ? "image" : "cellImage";
		if (type === "image") {
			insertInTaskOrAfter({ type, attrs: { src: "", alt: "", width: 50 } });
		} else {
			editor.chain().focus().insertContent({ type, attrs: { height: 2 } }).run();
		}
		editor.state.doc.descendants((node, pos) => {
			if (node.type.name === type && !existing.has(node)) {
				void pickImage(node, (editor.view.nodeDOM(pos) as HTMLElement).getBoundingClientRect());
			}
		});
	},
	note: () => insertAndEnter(blockTemplates.note),
	solution: () => insertAndEnter(blockTemplates.solution),
	hint: () => insertAndEnter(blockTemplates.hint),
	bullets: () => insertAndEnter(blockTemplates.bullets),
	timeline: () => insertAndEnter(blockTemplates.timeline, 2),
	table: () => insertAndEnter(blockTemplates.table, 3),
	gap: async () => {
		const { from, to } = editor.state.selection;
		const gap = from === to ? await editValueAndWidth(editor, caret(from), { ...gapOptions, value: "", width: null, line: true }) : { value: editor.state.doc.textBetween(from, to), width: null, line: true };
		if (gap) {
			editor.chain().focus().insertContentAt({ from, to }, { type: "gap", attrs: { answer: gap.value, width: gap.width, line: gap.line } }).run();
		}
	},
	link: async () => {
		if (editor.isActive("link")) {
			editor.chain().focus().extendMarkRange("link").unsetLink().run();
			return;
		}
		const { from, to } = editor.state.selection;
		const href = await editValue(editor, caret(from), { ...linkOptions, value: "" });
		if (href) {
			const chain = editor.chain().focus();
			(from === to
				? chain.insertContentAt(from, { type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
				: chain.setTextSelection({ from, to }).setLink({ href })).run();
		}
	},
	circle: () => editor.chain().focus().insertContent({ type: "circle" }).run(),
	math: async () => {
		const { from, to } = editor.state.selection;
		const latex = await editValue(editor, caret(from), { ...formulaOptions, value: "" });
		if (latex) {
			editor.chain().focus().insertContentAt({ from, to }, { type: "math", attrs: { latex } }).run();
		}
	},
};

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-command]")) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => commands[button.dataset.command!]());
	const command = button.dataset.command!;
	if (command in blockTemplates) {
		enableDrag(button, editor, document.querySelector(".sheet")!, () => ({ node: editor.schema.nodeFromJSON(blockTemplates[command]), label: button.title }));
	}
}
/** Disabled where the schema does not allow the inline content, for example when a whole block is selected. */
const insertButtons = ["link", "math", "gap", "circle"].map(command => document.querySelector<HTMLButtonElement>(`.palette [data-command=${command}]`)!);
enableTextTools(editor, element("text-tools"));

const palette = document.querySelector<HTMLElement>(".palette")!;
const blockGroups = [...palette.querySelectorAll<HTMLElement>(".block-group")];
const blocksOf = (group: HTMLElement) => [...group.querySelectorAll<HTMLButtonElement>(".group-blocks button")];
const closedBlockGroupsKey = "blattbauer.closedBlockGroups";
const closedBlockGroups = new Set<string>(JSON.parse(localStorage.getItem(closedBlockGroupsKey) ?? "[]"));
const blockSearch = element<HTMLInputElement>("block-search");
const favoriteGroup = element("favorite-blocks");
/** While searching, the matching blocks show in closed groups too, and the favorites hide, so each match shows once. */
function showBlocks() {
	const query = blockSearch.value.trim().toLowerCase();
	for (const group of blockGroups) {
		const blocks = blocksOf(group);
		for (const button of blocks) {
			button.hidden = !`${button.textContent} ${button.title}`.toLowerCase().includes(query) || (query !== "" && group === favoriteGroup);
		}
		const open = !closedBlockGroups.has(group.dataset.group!);
		group.querySelector(".group-toggle")!.setAttribute("aria-expanded", String(open));
		group.querySelector<HTMLElement>(".group-blocks")!.hidden = !open && !query;
		group.hidden = blocks.every(button => button.hidden);
	}
}
for (const group of blockGroups) {
	group.querySelector(".count")!.textContent = String(blocksOf(group).length);
	group.querySelector(".group-toggle")!.addEventListener("click", () => {
		if (!closedBlockGroups.delete(group.dataset.group!)) {
			closedBlockGroups.add(group.dataset.group!);
		}
		localStorage.setItem(closedBlockGroupsKey, JSON.stringify([...closedBlockGroups]));
		showBlocks();
	});
}
blockSearch.addEventListener("input", showBlocks);
/** Enter keeps the search, as clearing it could hide the button a figure or maths menu opens at. */
blockSearch.addEventListener("keydown", event => {
	if (event.key === "Enter" && blockSearch.value.trim()) {
		event.preventDefault();
		const query = blockSearch.value.trim().toLowerCase();
		const matches = [...palette.querySelectorAll<HTMLButtonElement>(".group-blocks button:not([hidden])")];
		(matches.find(button => button.textContent!.toLowerCase().includes(query)) ?? matches[0])?.click();
	} else if (event.key === "Escape") {
		event.preventDefault();
		blockSearch.value = "";
		showBlocks();
	}
});

const favoriteBlocksKey = "blattbauer.favoriteBlocks";
const favoriteBlocks = new Set<string>(JSON.parse(localStorage.getItem(favoriteBlocksKey) ?? "[]"));
const paletteBlocks = blockGroups.filter(group => group !== favoriteGroup).flatMap(blocksOf);
const blockKey = (button: HTMLButtonElement) => button.dataset.command ?? button.getAttribute("popovertarget")!;
const isFavorite = (button: HTMLButtonElement) => favoriteBlocks.has(blockKey(button));
function toggleFavorite(button: HTMLButtonElement) {
	if (!favoriteBlocks.delete(blockKey(button))) {
		favoriteBlocks.add(blockKey(button));
	}
	localStorage.setItem(favoriteBlocksKey, JSON.stringify([...favoriteBlocks]));
	showFavorites();
}
/** The star sits inside the block's button, so it must keep the click from inserting the block or opening its menu. */
function addFavoriteToggle(button: HTMLButtonElement, source: HTMLButtonElement) {
	button.querySelector(".favorite-toggle")!.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		toggleFavorite(source);
	});
}
for (const button of paletteBlocks) {
	const star = button.appendChild(document.createElement("span"));
	star.className = "favorite-toggle";
	star.innerHTML = `<svg class="icon small"><use href="#i-star"/></svg>`;
	addFavoriteToggle(button, button);
}
/** The favorites are copies of their blocks in the order of the palette, which pass a click on to the block. */
function showFavorites() {
	for (const button of paletteBlocks) {
		button.classList.toggle("favorite", isFavorite(button));
		button.querySelector<HTMLElement>(".favorite-toggle")!.title = isFavorite(button) ? t("Remove from favorites") : t("Add to favorites");
	}
	const favorites = paletteBlocks.filter(isFavorite).map(source => {
		const button = source.cloneNode(true) as HTMLButtonElement;
		button.classList.remove("task-part");
		button.addEventListener("mousedown", event => event.preventDefault());
		addFavoriteToggle(button, source);
		const command = source.dataset.command;
		if (command) {
			button.addEventListener("click", () => source.click());
		}
		if (command && command in blockTemplates) {
			enableDrag(button, editor, document.querySelector(".sheet")!, () => ({ node: editor.schema.nodeFromJSON(blockTemplates[command]), label: button.title }));
		}
		return button;
	});
	favoriteGroup.querySelector(".group-blocks")!.replaceChildren(...favorites);
	favoriteGroup.querySelector(".count")!.textContent = String(favorites.length);
	showBlocks();
}
showFavorites();

/** The slash menu lists the favorites first, then the other blocks and the items for the text last, as it opens on an empty line. */
const slashMenuKey = enableSlashMenu(editor, () => [
	paletteBlocks.filter(isFavorite),
	...[...blockGroups.filter(group => group !== favoriteGroup && group.dataset.group !== "text").map(blocksOf), insertButtons].map(blocks => blocks.filter(button => !isFavorite(button))),
], source => {
	if (source.dataset.command) {
		commands[source.dataset.command]();
		return;
	}
	const menu = element(source.getAttribute("popovertarget")!);
	menuAnchor = caret(editor.state.selection.from);
	menu.showPopover();
	menu.querySelector("input")!.focus();
});

/** Applies a mark with one attribute, or removes it for the empty value that stands for the default. */
function setTextStyle(menu: string, mark: string, attribute: string) {
	for (const button of element(menu).querySelectorAll<HTMLButtonElement>("button")) {
		button.addEventListener("mousedown", event => event.preventDefault());
		button.addEventListener("click", () => {
			const value = button.dataset[attribute];
			const chain = editor.chain().focus();
			(value ? chain.setMark(mark, { [attribute]: value }) : chain.unsetMark(mark)).run();
			element(menu).hidePopover();
		});
	}
}
setTextStyle("size-menu", "textSize", "size");
setTextStyle("color-menu", "textColor", "color");
for (const button of document.querySelectorAll<HTMLButtonElement>(":is(.palette, .text-tools) [popovertarget]")) {
	button.addEventListener("mousedown", event => event.preventDefault());
}
const figureMenu = element("figure-menu");
const mathsMenu = element("maths-menu");
const templateMenus = [figureMenu, mathsMenu];
/** Where the figure or maths menu opens when it was chosen in the slash menu instead of with its palette button. */
let menuAnchor: DOMRect | undefined;
for (const menu of templateMenus) {
	menu.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState !== "open") {
			menuAnchor = undefined;
		}
	});
	/** Opened from the slash menu, Escape goes back to where the cursor was. */
	menu.addEventListener("keydown", event => {
		if (event.key === "Escape" && menuAnchor) {
			event.preventDefault();
			menu.hidePopover();
			editor.view.focus();
		}
	});
}
enableTemplateMenu(figureMenu, figureTemplates.map(({ source, ...template }) => ({ ...template, preview: renderFigure(parseFigure(source)), content: { type: "figure", attrs: { source } } })),
	"Search, e.g. angle, parabola, cube", insertInTaskOrAfter);
enableTemplateMenu(mathsMenu, mathsTemplates.map(({ kind, data, ...template }) => ({ ...template, preview: renderMaths(kind, data), content: { type: "maths", attrs: { kind, data } } })),
	"Search, e.g. fraction, clock, number wall", insertInTaskOrAfter);

const formatButtons = document.querySelectorAll<HTMLElement>("[data-format]");
function showTextStyle() {
	for (const button of formatButtons) {
		button.setAttribute("aria-pressed", String(editor.isActive(button.dataset.format!)));
	}
	const size = String(editor.getAttributes("textSize").size ?? "");
	element("size-value").textContent = t(size === "small" ? "Small" : size === "large" ? "Large" : "Normal");
	const color = String(editor.getAttributes("textColor").color ?? "");
	element("color-value").dataset.color = color;
	for (const [menu, attribute, value] of [["size-menu", "size", size], ["color-menu", "color", color]]) {
		for (const button of element(menu).querySelectorAll<HTMLElement>("button")) {
			button.setAttribute("aria-pressed", String(button.dataset[attribute] === value));
		}
	}
	const block = alignableAtCursor(editor);
	const align = block && isAlignable(block) ? alignOf(block) : undefined;
	for (const button of alignButtons) {
		button.disabled = !align;
		button.setAttribute("aria-pressed", String(button.dataset.textAlign === align));
	}
	const { $from, $to } = editor.state.selection;
	for (const button of insertButtons) {
		const command = button.dataset.command!;
		const [type, marks] = command === "link" ? [editor.schema.nodes.text, [editor.schema.marks.link.create()]] : [editor.schema.nodes[command], undefined];
		const disabled = !(command === "link" && editor.isActive("link"))
			&& !($from.sameParent($to) && $from.parent.canReplaceWith($from.index(), $to.index(), type, marks));
		for (const copy of palette.querySelectorAll<HTMLButtonElement>(`[data-command=${command}]`)) {
			copy.disabled = disabled;
		}
	}
}
const alignButtons = document.querySelectorAll<HTMLButtonElement>("[data-text-align]");
for (const button of alignButtons) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => {
		const block = alignableAtCursor(editor);
		if (block && isAlignable(block)) {
			alignBlock(editor, block, button.dataset.textAlign as "left" | "center" | "right");
		}
	});
}
editor.on("transaction", showTextStyle);
showTextStyle();

const showOpenPointsTotal = () => showPointsTotal(element("points-total"), totalPoints(editor.state.doc), meta);
editor.on("update", showOpenPointsTotal);
showOpenPointsTotal();

let selected: Block | undefined;
const styleMenu = element("style-menu");
function showBlockStyle() {
	const style: Partial<BlockStyle> = selected ? styleOf(selected) : {};
	for (const button of styleMenu.querySelectorAll<HTMLElement>("button")) {
		const [key, value] = Object.entries(button.dataset)[0] as [keyof BlockStyle, string];
		button.setAttribute("aria-pressed", String((style[key] ?? "") === value));
	}
}
/** Names what the delete button removes, as that may be only a part of the block its tools belong to. */
function deleteLabel(): string {
	switch (deletableAtCursor(editor)?.node.type.name) {
		case "task": return t("Delete task");
		case "subtasks": return t("Delete all subtasks");
		case "subtask": return t("Delete subtask");
		case "choiceItem": return t("Delete answer");
		default: return t("Delete this block");
	}
}
const difficultyMenu = element("difficulty-menu");
const subtaskColumnsMenu = element("subtask-columns-menu");
showBlockTools(editor, document.querySelector(".sheet")!, element("block-handle"), element("block-tools"), block => {
	selected = block;
	element("block-style").hidden = !block || !isStyleable(editor, block);
	element("style-icons").hidden = block?.node.type.name === "task";
	element("block-beside").hidden = !block || !canPutBesidePrevious(editor, block);
	element("block-title").hidden = block?.node.type.name !== "task" || hasTitle(block);
	element("block-points").hidden = block?.node.type.name !== "task";
	element("block-points").setAttribute("aria-pressed", String(!!block && hasPoints(block)));
	element("block-restart").hidden = block?.node.type.name !== "task";
	element("block-restart").setAttribute("aria-pressed", String(!!block?.node.attrs.restart));
	element("block-difficulty").hidden = block?.node.type.name !== "task";
	element("block-difficulty").setAttribute("aria-pressed", String(!!block?.node.attrs.difficulty));
	for (const button of difficultyMenu.querySelectorAll<HTMLElement>("button")) {
		button.setAttribute("aria-pressed", String(Number(button.dataset.difficulty) === (block?.node.attrs.difficulty ?? 0)));
	}
	element("block-image").hidden = block?.node.type.name !== "image";
	const subtasks = block && subtasksAt(editor);
	element("block-subtask-columns").hidden = !subtasks;
	element("block-subtask-columns").setAttribute("aria-pressed", String(!!subtasks?.node.attrs.columns));
	for (const button of subtaskColumnsMenu.querySelectorAll<HTMLElement>("button")) {
		button.setAttribute("aria-pressed", String(Number(button.dataset.columns) === (subtasks?.node.attrs.columns ?? 1)));
	}
	element("block-delete").title = deleteLabel();
	showBlockStyle();
});
for (const button of styleMenu.querySelectorAll<HTMLElement>("button")) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => {
		if (selected) {
			setBlockStyle(editor, selected, { ...styleOf(selected), ...Object.fromEntries(Object.entries(button.dataset).map(([key, value]) => [key, value || null])) });
		}
	});
}
for (const button of difficultyMenu.querySelectorAll<HTMLElement>("button")) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => {
		if (selected) {
			setTaskDifficulty(editor, selected, Number(button.dataset.difficulty));
		}
		difficultyMenu.hidePopover();
	});
}
for (const button of subtaskColumnsMenu.querySelectorAll<HTMLElement>("button")) {
	button.addEventListener("mousedown", event => event.preventDefault());
	button.addEventListener("click", () => {
		setSubtaskColumns(editor, Number(button.dataset.columns));
		subtaskColumnsMenu.hidePopover();
	});
}
/** ProseMirror cancels Escape, so the browser does not close the menus that leave the focus in the editor. */
editor.view.dom.addEventListener("keydown", event => {
	if (event.key === "Escape") {
		for (const menu of ["style-menu", "difficulty-menu", "subtask-columns-menu","size-menu", "color-menu", "table-rows-menu", "table-columns-menu", "table-menu"]) {
			element(menu).hidePopover();
		}
	}
});
for (const id of ["block-style", "block-title", "block-points", "block-difficulty", "block-restart", "block-subtask-columns", "block-image", "block-beside", "block-duplicate", "block-delete"]) {
	element(id).addEventListener("mousedown", event => event.preventDefault());
}
element("block-title").addEventListener("click", () => selected && addTaskTitle(editor, selected));
element("block-points").addEventListener("click", () => selected && toggleBlockPoints(editor, selected));
element("block-restart").addEventListener("click", () => selected && toggleTaskRestart(editor, selected));
element("block-image").addEventListener("click", () => selected && pickImage(selected.node, element("block-image").getBoundingClientRect()));
element("block-beside").addEventListener("click", () => selected && putBesidePrevious(editor, selected));
element("block-duplicate").addEventListener("click", () => selected && duplicateBlock(editor, selected));
element("block-delete").addEventListener("click", () => {
	const part = deletableAtCursor(editor);
	if (part) {
		deleteBlock(editor, part);
	}
});
showTableTools(editor, document.querySelector(".sheet")!, element("table-tools"));

const sheetHeader = element("sheet-header");
const headerTools = element("header-tools");
const headerColorMenu = element("header-color-menu");
/** The header is no block of the editor, so its tools show while the cursor is in its title or subheadline, beside it like the tools of a block. */
function showHeaderTools(focused: boolean) {
	headerTools.hidden = !focused;
	if (focused) {
		const rect = sheetHeader.getBoundingClientRect();
		const sheetRect = sheetHeader.closest(".sheet")!.getBoundingClientRect();
		headerTools.style.left = `${rect.right - sheetRect.left + 6}px`;
		headerTools.style.top = `${rect.top - sheetRect.top}px`;
	}
}
sheetHeader.addEventListener("focusin", () => showHeaderTools(true));
sheetHeader.addEventListener("focusout", event => showHeaderTools(sheetHeader.contains(event.relatedTarget as Node | null)));
window.addEventListener("resize", () => showHeaderTools(sheetHeader.contains(document.activeElement)));
/** A click beside the inputs selects the header too, as it does a block. */
sheetHeader.addEventListener("mousedown", event => {
	if (!(event.target instanceof HTMLInputElement)) {
		event.preventDefault();
		title.focus();
	}
});
/** Remembers the header for the next new worksheet, as a teacher mostly keeps one look. */
function setHeaderLook(key: "color" | "nameLine" | "pointsTotal", value: string | true | undefined) {
	if (value === undefined) {
		delete meta[key];
	} else {
		meta[key] = value;
	}
	localStorage.setItem({ color: headerColorKey, nameLine: nameLineKey, pointsTotal: pointsTotalKey }[key], value === undefined ? "" : String(value));
	showPrintDetails();
	changed();
}
for (const button of [element("header-color"), element("header-name-line"), element("header-points-total"), ...headerColorMenu.querySelectorAll<HTMLElement>("button")]) {
	button.addEventListener("mousedown", event => event.preventDefault());
}
for (const button of headerColorMenu.querySelectorAll<HTMLElement>("button")) {
	button.addEventListener("click", () => {
		setHeaderLook("color", button.dataset.headerColor || undefined);
		headerColorMenu.hidePopover();
	});
}
element("header-name-line").addEventListener("click", () => setHeaderLook("nameLine", meta.nameLine === true ? undefined : true));
element("header-points-total").addEventListener("click", () => setHeaderLook("pointsTotal", meta.pointsTotal === true ? undefined : true));

setImageSource(async path => repository && await queue(() => repository!.readBinary(path.slice(1))));
setStampCardSource(file => queue(async () => {
	const folder = folderOf(file);
	const read = (path: string) => repository?.read(path).catch(() => "") ?? Promise.resolve("");
	const pack = parsePackage(folder ? await read(`${folder}/${packageFile}`) : "");
	const others = (await repository?.listWorksheets() ?? []).filter(other => other !== file && folderOf(other) === folder);
	const sheets = await Promise.all(others.map(async other => {
		const markdown = await read(other);
		return { ...entryOf(other, readMeta(markdown)), markdown };
	}));
	return {
		color: pack.color,
		sheets: inPackageOrder(sheets, pack.order).map(sheet => ({
			title: sheet.title,
			difficulty: Number(sheet.difficulty) || 0,
			tasks: tasksIn(sheet, sheet.markdown).map(({ task }) => ({ title: firstLine(task) || t("Task"), difficulty: Number(task.attrs?.difficulty) || 0 })),
		})),
	};
}));
let replacing: PmNode | undefined;
const imageMenu = element("image-menu");
const imageSearch = element<HTMLInputElement>("image-search");
const imageGallery = element("image-gallery");
const imageUpload = element("image-upload");
let imageAnchor = new DOMRect();
interface GalleryImage {
	src: string;
	/** The first alternative text that a worksheet gives the image, as file names are often just numbers. */
	label: string;
	worksheets: string[];
	search: string;
}
let galleryImages: GalleryImage[] = [];
/** Reads every worksheet, so the images can be found by their alternative texts and by the titles of the worksheets that show them. */
function loadGallery(): Promise<GalleryImage[]> {
	return repository ? queue(async () => {
		const uses = new Map<string, { alts: string[]; worksheets: string[] }>();
		for (const { entry: { title }, markdown: source } of await readWorksheets()) {
			const shown = new Set<string>();
			for (const { src, alt } of imagesIn(source)) {
				const use = uses.get(src) ?? { alts: [], worksheets: [] };
				uses.set(src, use);
				if (alt && !use.alts.includes(alt)) {
					use.alts.push(alt);
				}
				if (!shown.has(src)) {
					shown.add(src);
					use.worksheets.push(title);
				}
			}
		}
		return (await repository!.listImages()).map(file => {
			const src = `/${file}`;
			const { alts, worksheets } = uses.get(src) ?? { alts: [], worksheets: [] };
			return { src, label: alts[0] ?? imageName(file), worksheets, search: [imageName(file), ...alts, ...worksheets].join("\n").toLowerCase() };
		});
	}) : Promise.resolve([]);
}
/** Reads an image only once its tile scrolls into view, as the repository may hold many large images. */
const thumbnails = new IntersectionObserver(entries => {
	for (const { target, isIntersecting } of entries) {
		if (isIntersecting) {
			thumbnails.unobserve(target);
			const img = target as HTMLImageElement;
			void imageUrl(img.dataset.src!).then(url => url && (img.src = url));
		}
	}
}, { root: imageGallery });
function galleryTile(image: GalleryImage, current: boolean): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "image-tile";
	button.classList.toggle("current", current);
	button.title = [image.label, ...image.worksheets].join("\n");
	button.setAttribute("aria-label", image.label);
	const img = button.appendChild(document.createElement("img"));
	img.alt = "";
	img.dataset.src = image.src;
	thumbnails.observe(img);
	if (current) {
		const caption = button.appendChild(document.createElement("span"));
		caption.className = "image-caption";
		caption.textContent = image.label;
	}
	if (image.worksheets.length > 1) {
		const uses = button.appendChild(document.createElement("span"));
		uses.className = "image-uses";
		uses.textContent = `${image.worksheets.length}×`;
	}
	button.addEventListener("click", () => {
		imageMenu.hidePopover();
		useImage(replacing, image.src);
	});
	return button;
}
/** Shows the images of this worksheet first, as those are the ones most likely needed again. */
function showGallery() {
	const query = imageSearch.value.trim().toLowerCase();
	const here = new Set<string>();
	editor.state.doc.descendants(node => {
		if (node.type.name === "image" && node.attrs.src) {
			here.add(node.attrs.src);
		}
	});
	const found = galleryImages.filter(image => image.search.includes(query));
	const sections: [string, GalleryImage[]][] = [[t("In this worksheet"), found.filter(image => here.has(image.src))], [t("More images"), found.filter(image => !here.has(image.src))]];
	thumbnails.disconnect();
	const drop = document.createElement("p");
	drop.className = "image-drop";
	drop.textContent = t("Drop an image here");
	imageGallery.replaceChildren(...sections.filter(([, images]) => images.length).flatMap(([heading, images]) => {
		const title = document.createElement("h3");
		title.textContent = heading;
		const grid = document.createElement("div");
		grid.className = "image-grid";
		grid.append(...images.map(image => galleryTile(image, image.src === replacing?.attrs.src)));
		return [title, grid];
	}), drop);
}
imageSearch.addEventListener("input", showGallery);
/** The tiles lie in rows of four, so the arrow keys move through the grid, and Enter in the search takes the first image found. */
imageMenu.addEventListener("keydown", event => {
	const tiles = [...imageGallery.querySelectorAll<HTMLButtonElement>(".image-tile")];
	const index = tiles.indexOf(document.activeElement as HTMLButtonElement);
	const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 } as Record<string, number>)[event.key];
	if (event.target === imageSearch && (event.key === "Enter" || event.key === "ArrowDown") && tiles.length) {
		event.preventDefault();
		if (event.key === "Enter") {
			tiles[0].click();
		} else {
			tiles[0].focus();
		}
	} else if (step && index >= 0) {
		event.preventDefault();
		if (index + step < 0) {
			imageSearch.focus();
		} else {
			tiles[Math.min(tiles.length - 1, index + step)].focus();
		}
	}
});
const hasImageFiles = (event: DragEvent) => [...event.dataTransfer?.items ?? []].some(item => item.kind === "file" && item.type.startsWith("image/"));
imageMenu.addEventListener("dragover", event => {
	if (hasImageFiles(event)) {
		event.preventDefault();
		imageMenu.classList.add("dropping");
	}
});
imageMenu.addEventListener("dragleave", event => {
	if (!imageMenu.contains(event.relatedTarget as Node)) {
		imageMenu.classList.remove("dropping");
	}
});
/** An image file dropped on the gallery is stored and used like an uploaded one. */
imageMenu.addEventListener("drop", async event => {
	imageMenu.classList.remove("dropping");
	const file = [...event.dataTransfer?.files ?? []].find(file => file.type.startsWith("image/"));
	if (!file) {
		return;
	}
	event.preventDefault();
	const image = replacing;
	imageMenu.hidePopover();
	const path = await storeImage(file);
	if (path) {
		useImage(image, path);
	}
});
imageUpload.addEventListener("click", () => {
	imageMenu.hidePopover();
	element("image-input").click();
});
/** Opens the gallery under the anchor, whose chosen or uploaded image replaces the given one. */
async function pickImage(image: PmNode, anchor: DOMRect) {
	replacing = image;
	imageAnchor = anchor;
	imageSearch.value = "";
	showGallery();
	imageMenu.showPopover();
	imageSearch.focus();
	galleryImages = await loadGallery();
	showGallery();
}
setImagePicker(pickImage);
/** Writes the image file into the repository and returns its path, or tells that images need a repository. */
async function storeImage(file: File): Promise<string | undefined> {
	if (!repository) {
		setStatus(t("Connect a storage location to add images"), "none");
		return undefined;
	}
	const { path, bytes } = await imagePath(file);
	await queue(() => repository!.write(path.slice(1), bytes));
	return path;
}
element<HTMLInputElement>("image-input").addEventListener("change", async event => {
	const input = event.target as HTMLInputElement;
	const file = input.files?.[0];
	const image = replacing;
	input.value = "";
	if (!file) {
		return;
	}
	const path = await storeImage(file);
	if (path) {
		useImage(image, path);
	}
});

/** Puts the image into the one it replaces, found again by its unchanged node as the document may have changed meanwhile, or adds it when that is gone. */
function useImage(image: PmNode | undefined, path: string) {
	let pos: number | undefined;
	editor.state.doc.descendants((node, at) => {
		pos ??= node === image ? at : undefined;
	});
	if (pos !== undefined) {
		const tr = editor.state.tr.setNodeAttribute(pos, "src", path);
		editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
	} else {
		insertInTaskOrAfter({ type: "image", attrs: { src: path, alt: "", width: 50 } });
	}
}

/** SVG code pasted on the sheet is stored as an image, which replaces a selected one. */
function pasteSvg(event: ClipboardEvent): boolean {
	const file = svgFile(event.clipboardData?.getData("text/plain") ?? "");
	if (!file) {
		return false;
	}
	const { selection } = editor.state;
	const image = selection instanceof NodeSelection && selection.node.type.name === "image" ? selection.node : undefined;
	void storeImage(file).then(path => path && useImage(image, path));
	return true;
}

/** Images go to the nearest place between blocks that can hold them, not to the text position that the drop cursor shows. */
function imageDropPoint(event: DragEvent): number | null {
	const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
	return at && dropPoint(editor.state.doc, at.pos, new Slice(Fragment.from(editor.schema.nodes.image.create()), 0, 0));
}

/** An image without its file, as the image button adds it, takes the first image dropped on it. */
function placeholderAt(event: DragEvent): number | undefined {
	const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
	const dom = at && at.inside >= 0 ? editor.view.nodeDOM(at.inside) : null;
	return dom instanceof HTMLElement && dom.matches(".image.missing") ? at!.inside : undefined;
}

/** Shows where dragged image files would land, a line or the placeholder under the pointer, in place of the drop cursor. */
function showImageDrop(event?: DragEvent): false {
	const indicator = document.querySelector<HTMLElement>(".drop-indicator")!;
	const hasImages = [...event?.dataTransfer?.items ?? []].some(item => item.kind === "file" && item.type.startsWith("image/"));
	const placeholder = event && hasImages ? placeholderAt(event) : undefined;
	document.querySelector(".image.drop-target")?.classList.remove("drop-target");
	if (placeholder !== undefined) {
		(editor.view.nodeDOM(placeholder) as HTMLElement).classList.add("drop-target");
	}
	const target = event && hasImages && placeholder === undefined ? imageDropPoint(event) : null;
	const $target = target === null ? undefined : editor.state.doc.resolve(target);
	const block = $target && ($target.nodeAfter ? editor.view.nodeDOM(target!) : $target.nodeBefore && editor.view.nodeDOM(target! - $target.nodeBefore.nodeSize));
	indicator.hidden = !(block instanceof HTMLElement);
	if (block instanceof HTMLElement) {
		const rect = block.getBoundingClientRect();
		const sheet = indicator.parentElement!.getBoundingClientRect();
		indicator.classList.remove("vertical");
		Object.assign(indicator.style, {
			left: `${rect.left - sheet.left}px`,
			top: `${($target!.nodeAfter ? rect.top - 6 : rect.bottom + 4) - sheet.top}px`,
			width: `${rect.width}px`,
			height: "",
		});
	}
	return false;
}

/** Image files dropped on the sheet are stored like a chosen one and go where the drop indicator showed. */
function dropImages(event: DragEvent): boolean {
	showImageDrop();
	const files = [...event.dataTransfer?.files ?? []].filter(file => file.type.startsWith("image/"));
	const placeholder = files.length ? placeholderAt(event) : undefined;
	let target = placeholder ?? (files.length ? imageDropPoint(event) : null);
	if (target === null) {
		return false;
	}
	/** The document may change during the upload, so the drop position follows it. */
	const follow = ({ transaction }: { transaction: Transaction }) => target = transaction.mapping.map(target!);
	editor.on("transaction", follow);
	void (async () => {
		const paths: string[] = [];
		for (const file of files) {
			const path = await storeImage(file);
			if (!path) {
				break;
			}
			paths.push(path);
		}
		editor.off("transaction", follow);
		if (!paths.length) {
			return;
		}
		const tr = editor.state.tr;
		let at = target!;
		if (placeholder !== undefined && tr.doc.nodeAt(at)?.type.name === "image") {
			tr.setNodeAttribute(at, "src", paths.shift());
			at += tr.doc.nodeAt(at)!.nodeSize;
		}
		const images = Fragment.from(paths.map(src => editor.schema.nodes.image.create({ src, alt: "", width: 50 })));
		tr.insert(at, images);
		editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, images.size ? at + images.size - images.lastChild!.nodeSize : target!)));
		editor.view.focus();
	})();
	return true;
}

onDetailChange(key => {
	if (key === "folder") {
		void moveTo(detailFolder());
	} else {
		applyDetail(meta, key);
		showPrintDetails();
		if (key === "language") {
			// The grading scale reads the sheet language from the page, so it needs a new state to show it.
			editor.view.dispatch(editor.state.tr);
		}
		changed();
	}
});
const detailsPanel = element("details-panel");
const detailsButton = element("details-button");
function toggleDetails(open: boolean) {
	detailsPanel.hidden = !open;
	detailsPanel.parentElement!.toggleAttribute("data-details", open);
	detailsButton.setAttribute("aria-pressed", String(open));
	localStorage.setItem("blattbauer.details", open ? "open" : "closed");
}
toggleDetails(localStorage.getItem("blattbauer.details") !== "closed");
detailsButton.addEventListener("click", () => toggleDetails(detailsButton.getAttribute("aria-pressed") !== "true"));
title.addEventListener("input", () => changed());
subject.addEventListener("input", () => changed());
subtitle.addEventListener("input", () => changed());
window.addEventListener("beforeprint", () => Object.assign(element("sheet-header").dataset, { title: title.value, subtitle: subtitle.value }));
for (const menu of document.querySelectorAll<HTMLElement>(".menu")) {
	menu.addEventListener("toggle", event => {
		if ((event as ToggleEvent).newState !== "open") {
			return;
		}
		// In a narrow window the menu's own button may sit in the closed "More" menu, so the menu opens under the button that is visible.
		// A visible anchor comes first, so the folder menu opens under the library row whose worksheet it moves.
		const anchor = templateMenus.includes(menu) && menuAnchor ? menuAnchor : menu === imageMenu ? imageAnchor : [...(menu.dataset.anchor && element(menu.dataset.anchor) ? [element(menu.dataset.anchor)] : []), ...document.querySelectorAll(`[popovertarget="${menu.id}"]`), element("more-button")]
			.find(button => button.getClientRects().length > 0)!.getBoundingClientRect();
		menu.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - menu.offsetHeight - 8))}px`;
		menu.style.left = `${Math.max(8, Math.min(anchor.left, document.documentElement.clientWidth - menu.offsetWidth - 8))}px`;
	});
}
const printMenu = element("print-menu");
const printVersion = (value?: string) => printMenu.querySelector<HTMLInputElement>(value ? `[name=print-version][value=${value}]` : "[name=print-version]:checked")!;
const printGroups = element<HTMLInputElement>("print-groups");
/** The "More" menu opens the print menu by clicking this button too. Groups differ only in their exercise sets, so they are offered only with one. */
element("print").addEventListener("click", () => {
	printMenu.querySelector<HTMLInputElement>("[name=print-difficulty][value='3']")!.checked = true;
	let rated = false;
	let exercises = false;
	editor.state.doc.descendants(node => {
		rated ||= node.type.name === "task" && node.attrs.difficulty > 0;
		exercises ||= node.type.name === "exercises";
	});
	element("print-difficulty").hidden = !rated;
	printGroups.parentElement!.hidden = !exercises;
	printGroups.checked &&= exercises;
});
/** The version chosen in the print menu, while that print runs; printing with the browser's own command takes the version last chosen there. */
let printing: string | undefined;
element("print-now").addEventListener("click", () => {
	printing = printVersion().value;
	printDifficulty(editor, Number(printMenu.querySelector<HTMLInputElement>("[name=print-difficulty]:checked")!.value));
	printMenu.hidePopover();
	window.print();
});
window.addEventListener("afterprint", () => {
	printing = undefined;
	printDifficulty(editor, 3);
	if (printingPackage) {
		printingPackage.editors.forEach(sheetEditor => sheetEditor.destroy());
		printingPackage = undefined;
		element("package-sheets").replaceChildren();
		document.body.classList.remove("printing-package");
	}
	document.querySelectorAll(".print-copy").forEach(copy => copy.remove());
	document.querySelectorAll(".hint-cards").forEach(cards => cards.remove());
	delete openSheet().dataset.mode;
	delete openSheet().dataset.group;
	document.body.dataset.mode = "solution";
});
const moreMenu = element("more-menu");
moreMenu.addEventListener("click", event => {
	const button = (event.target as HTMLElement).closest("button");
	if (button?.dataset.click) {
		element(button.dataset.click).click();
	}
	if (button && !button.hasAttribute("popovertarget")) {
		moreMenu.hidePopover();
	}
});
window.addEventListener("beforeprint", showPrintDetails);
/** Registered after the header is filled in, so the copy for "Both" carries the title. The mode moves from the body onto each sheet there, as `[data-mode]` rules match any ancestor. */
window.addEventListener("beforeprint", () => {
	const version = printingPackage ? undefined : printing ?? printVersion().value;
	const groups = printing && printGroups.checked ? ["A", "B"] : [""];
	if (version === "both" || groups.length > 1) {
		const sheet = openSheet();
		const modes = version === "both" ? ["worksheet", "solution"] : [version!];
		const to = sheetLanguage(meta.language);
		delete document.body.dataset.mode;
		sheet.dataset.mode = modes[0];
		if (groups.length > 1) {
			sheet.dataset.group = t("Group {group}", { group: "A" }, to);
		}
		/** The copies are made from the sheet as group A, then group B gets its own numbers. */
		const copies = groups.flatMap(group => modes.map(mode => {
			const copy = printCopy(sheet, mode);
			if (group === "B") {
				copy.dataset.group = t("Group {group}", { group }, to);
				showGroup(copy, group);
			}
			return copy;
		})).slice(1);
		sheet.after(...copies);
	} else if (version) {
		document.body.dataset.mode = version;
	}
	if (printingPackage) {
		delete document.body.dataset.mode;
		showFooter("");
	}
	const sheets = printingPackage?.sheets ?? [...document.querySelectorAll<HTMLElement>("main .sheet")];
	showHeaders(sheets, printingPackage?.footers);
	showHintCards(sheets);
});

/** The sheets of the package being printed, each with its own footer, and their editors, which go away after printing. */
let printingPackage: { sheets: HTMLElement[]; footers: string[]; editors: Editor[] } | undefined;

/** Prints a cover page with the title, the description and the contents of the package, then each worksheet on pages of its own. */
async function printPackage(folder: string, files: string[], version: string) {
	await saveIfPending();
	const pack = parsePackage(await queue(() => repository!.read(`${folder}/${packageFile}`)).catch(() => ""));
	const worksheets = await Promise.all(files.map(async file => parseWorksheet(await repository!.read(file))));
	const languages = new Set(worksheets.map(worksheet => worksheet.meta.language));
	const coverLanguage = pack.language || (languages.size === 1 ? [...languages][0] : undefined);
	const cover = document.createElement("section");
	cover.className = "package-cover";
	if (typeof coverLanguage === "string" && coverLanguage) {
		cover.lang = coverLanguage;
	}
	const header = document.createElement("header");
	header.className = "package-cover-header";
	if (pack.color) {
		header.dataset.color = pack.color;
	}
	const heading = document.createElement("h1");
	heading.textContent = pack.title || folder.slice(folder.lastIndexOf("/") + 1);
	header.append(heading);
	const description = document.createElement("p");
	description.className = "package-description";
	description.textContent = pack.description;
	const contentsHeading = document.createElement("h2");
	contentsHeading.textContent = t("Contents", {}, sheetLanguage(coverLanguage));
	const contents = document.createElement("ol");
	contents.className = "package-contents";
	contents.append(...worksheets.map((worksheet, index) => {
		const item = document.createElement("li");
		item.textContent = String(worksheet.meta.title ?? fileName(files[index]));
		return item;
	}));
	cover.append(header, ...pack.description ? [description] : [], contentsHeading, contents);
	const printed: NonNullable<typeof printingPackage> = { sheets: [], footers: [], editors: [] };
	worksheets.forEach((worksheet, index) => {
		for (const mode of version === "both" ? ["worksheet", "solution"] : [version]) {
			const { sheet, editor } = readOnlySheet(worksheet, files[index], mode);
			printed.editors.push(editor);
			printed.sheets.push(sheet);
			printed.footers.push(sheetFooter(pack.footer, index + 1, worksheets.length));
		}
	});
	const container = element("package-sheets");
	container.replaceChildren(cover, ...printed.sheets);
	await Promise.all([imagesLoaded(container, worksheets.map(worksheet => worksheet.content)), stampCardsLoaded(container), ...worksheets.map(worksheet => embedFont(sheetFont(worksheet.meta.font))), document.fonts?.ready]);
	printingPackage = printed;
	document.body.classList.add("printing-package");
	window.print();
}

function readOnlySheet(worksheet: ReturnType<typeof parseWorksheet>, file: string, mode: string): { sheet: HTMLElement; editor: Editor } {
	const sheet = document.createElement("article");
	sheet.className = "sheet";
	sheet.dataset.mode = mode;
	const header = document.createElement("header");
	header.className = "sheet-header";
	Object.assign(header.dataset, { title: String(worksheet.meta.title ?? fileName(file)), subtitle: String(worksheet.meta.subtitle ?? "") });
	const title = document.createElement("span");
	title.className = "sheet-title";
	title.textContent = header.dataset.title!;
	const subtitle = document.createElement("span");
	subtitle.className = "sheet-subtitle";
	subtitle.textContent = header.dataset.subtitle!;
	const label = document.createElement("span");
	label.className = "solution-label";
	label.textContent = t("Solution", {}, sheetLanguage(worksheet.meta.language));
	const total = document.createElement("p");
	total.className = "points-total";
	header.append(title, subtitle, total, label);
	const content = document.createElement("div");
	sheet.append(header, content);
	showSheetLook(sheet, worksheet.meta);
	const editor = new Editor({ element: content, extensions, editable: false, content: worksheet.content, onBeforeCreate: ({ editor }) => setStampCardFile(editor, file) });
	showPointsTotal(total, totalPoints(editor.state.doc), worksheet.meta);
	return { sheet, editor };
}

/** Shows the worksheet, or a version of it, as it looks on screen, scaled down by the library, and returns how to remove it again. */
async function previewWorksheet(file: string, box: HTMLElement, version?: string): Promise<() => void> {
	const markdown = await queue(() => version ? repository!.readVersion(version, file) : repository!.read(file));
	const { sheet, editor } = readOnlySheet(parseWorksheet(markdown), file, "worksheet");
	box.replaceChildren(sheet);
	return () => editor.destroy();
}

/** Waits for the images of the sheets, which their editors read from the repository, so none prints empty. */
async function imagesLoaded(root: HTMLElement, documents: JSONContent[]) {
	const sources: string[] = [];
	const visit = (node: JSONContent) => {
		if (node.type === "image" && typeof node.attrs?.src === "string" && node.attrs.src) {
			sources.push(node.attrs.src);
		}
		node.content?.forEach(visit);
	};
	documents.forEach(visit);
	await Promise.all(sources.map(imageUrl));
	await Promise.all([...root.querySelectorAll("img")].map(img => img.decode?.().catch(() => undefined)));
}
window.addEventListener("popstate", async () => {
	const file = fileInAddress(location.pathname);
	if (repository && file && file !== currentFile && (await repository.listWorksheets()).includes(file)) {
		await open(file, false);
	} else {
		showInAddress(currentFile);
	}
});
element("sync").addEventListener("click", () => {
	if (browserOnly || (syncProblem === "expired" && (!gitHubApp || !navigator.onLine))) {
		openSettings();
	} else if (syncProblem === "expired") {
		void startSignIn("again", connection?.stay !== false);
	} else if (syncProblem === "lost") {
		openSettings("lost");
	} else {
		void commitAndSync();
	}
});
element("start-new").addEventListener("click", () => void newWorksheet(""));
element("undo-button").addEventListener("click", () => void undoDelete());element("file-button").addEventListener("click", async () => {
	if (isLibraryOpen()) {
		hideLibrary();
	} else {
		const entries = await catalog();
		showLibrary(entries, currentFile, {
			open: file => void open(file),
			create: folder => void newWorksheet(folder),
			createFolder: newFolder,
			rename: file => void renameWorksheet(file),
			move: (file, folder) => void moveWorksheet(file, folder),
			copy: file => void copyWorksheet(file),
			delete: file => void deleteWorksheet(file),
			deleted: deletedWorksheets,
			restore: entry => void restoreFromTrash(entry),
			savePackage: (folder, pack) => void savePackage(folder, pack),
			print: (folder, files, version) => void printPackage(folder, files, version),
			preview: previewWorksheet,
		}, await packagesOf());
	}
});
for (const radio of settingsPanel.querySelectorAll<HTMLInputElement>("[name=interface-language]")) {
	radio.checked = radio.value === language;
	radio.addEventListener("change", async () => {
		setLanguage(radio.value as Language);
		await saveIfPending();
		location.reload();
	});
}
element("version").textContent = __VERSION__;

/**
 * The parts of the storage location section: the first visit, the trial, a copy closed until the teacher signs in again, the connection,
 * the storage locations to choose from after signing in with GitHub, the form for an access token, what to do when GitHub refuses access,
 * and only a note, in the tab GitHub's install page came back to.
 */
type Panel = "start" | "browser-only" | "locked" | "connected" | "choose" | "token" | "lost" | "done";
let shownPanel: Panel = "start";

function defaultPanel(): Panel {
	if (installedTab) {
		return "done";
	}
	const settings = readSettings();
	if (signedIn()) {
		return "choose";
	}
	if (!settings) {
		return "start";
	}
	if (!settings.url) {
		return "browser-only";
	}
	return isLocked(settings) && !connection ? "locked" : "connected";
}

function showPanel(panel: Panel) {
	shownPanel = panel;
	const settings = connection?.url ? connection : readSettings();
	const starting = panel === "start" || panel === "browser-only" || panel === "locked";
	const lockedToken = panel === "locked" && !!settings && !viaApp(settings);
	const signIn = starting && !!gitHubApp && !lockedToken;
	element("first-start").hidden = panel !== "start";
	element("browser-only").hidden = panel !== "browser-only";
	element("locked").hidden = panel !== "locked";
	element("sign-in-choice").hidden = !signIn;
	element("sign-in-unavailable").hidden = !starting || !!gitHubApp || !appUnreachable;
	element("sign-in-unavailable").textContent = unavailableText();
	element("try-choice").hidden = panel !== "start";
	element("start-links").hidden = !starting;
	element("use-token").hidden = panel === "locked" && !lockedToken;
	element("use-token").classList.toggle("link-button", signIn);
	element("use-token").textContent = lockedToken ? t("Enter your access token again") : t("Connect with an access token");
	element("delete-browser-copy").hidden = panel !== "browser-only";
	element("not-you").hidden = panel !== "locked";
	element("connection").hidden = panel !== "connected";
	element("access-lost").hidden = panel !== "lost";
	settingsForm.hidden = panel !== "token";
	repositoryForm.hidden = panel !== "choose";
	element("sign-in-error").textContent = "";
	element("sign-in-label").textContent = panel === "locked" ? t("Sign in with GitHub again") : t("Sign in with GitHub");
	element<HTMLInputElement>("stay-signed-in").checked = settings?.stay ?? false;
	if (panel === "locked" && settings) {
		element("locked-url").textContent = repositoryName(settings.url);
		element("locked-author").textContent = t("{name} was signed in here.", { name: settings.name });
	}
	if (panel === "connected" && settings) {
		const link = element<HTMLAnchorElement>("connection-url");
		link.href = settings.url;
		link.textContent = repositoryName(settings.url);
		element("connection-author").textContent = settings.name;
		element("connection-account").textContent = viaApp(settings) && settings.login
			? t("Signed in as {login}", { login: settings.login })
			: viaApp(settings) ? t("Signed in with GitHub") : t("Connected with an access token");
		element<HTMLInputElement>("stay-connected").checked = settings.stay !== false;
		showStayHint();
	}
	if (panel === "lost" && settings) {
		element("access-lost-text").textContent = t("Blattbauer may no longer save into {repository}. Maybe its access was removed on GitHub, or the storage location was renamed or deleted.", { repository: repositoryName(settings.url) });
		element<HTMLAnchorElement>("access-again").href = gitHubApp ? `https://github.com/apps/${gitHubApp.slug}/installations/new` : settings.url;
		element("choose-other").hidden = !gitHubApp;
	}
	if (panel === "token") {
		const connected = !!settings?.url;
		for (const key of ["url", "token", "name", "email"] as const) {
			// The token of a GitHub sign-in is no access token to change here.
			(settingsForm.elements.namedItem(key) as HTMLInputElement).value = connected && !(key === "token" && viaApp(settings)) ? settings[key] : "";
		}
		element("use-sign-in").hidden = !gitHubApp;
		showConnectionStep(connected ? undefined : 0);
	}
}

const repositoryName = (url: string) => url.replace("https://github.com/", "");

/** Why signing in with GitHub is not offered right now, where the server could not be asked for the app. */
const unavailableText = () => navigator.onLine
	? t("Signing in with GitHub is not available right now. Blattbauer tries again when you open the settings.")
	: t("Signing in with GitHub needs the internet. Blattbauer tries again once you are online.");

function showStayHint() {
	element("stay-hint").textContent = element<HTMLInputElement>("stay-connected").checked ? t("until you sign out") : t("until you close the browser");
}

const connectionSteps = [...settingsForm.querySelectorAll<HTMLFieldSetElement>(".connection-step")];
/** The step of a new connection, or undefined while changing an existing one, which shows all fields at once. */
let connectionStep: number | undefined;

function showConnectionStep(step: number | undefined) {
	connectionStep = step;
	connectionSteps.forEach((fieldset, index) => {
		fieldset.hidden = step !== undefined && index !== step;
		// Disabled fields are not validated, so the empty fields of later steps do not keep the form from going on.
		fieldset.disabled = step !== undefined && index > step;
	});
	const number = element("connection-step-number");
	number.hidden = step === undefined;
	number.textContent = t("Step {step} of {steps}", { step: (step ?? 0) + 1, steps: connectionSteps.length });
	element("connection-back").hidden = !step;
	element("connection-submit").textContent = step === undefined || step === connectionSteps.length - 1 ? t("Connect") : t("Next");
	element("settings-error").textContent = "";
	updateTokenSteps();
}

/** Puts the focus where the teacher goes on: the sign-in, the access token, the chosen storage location, or the language of an existing connection. */
function focusPanel() {
	if (shownPanel === "token") {
		const empty = settingsForm.querySelector<HTMLInputElement>(".connection-step:not([hidden]) input:placeholder-shown, .connection-step:not([hidden]) input[name=token]");
		(connectionStep === undefined && empty?.value === "" ? empty : settingsForm.querySelector<HTMLInputElement>(".connection-step:not([hidden]) input"))!.focus();
	} else if (shownPanel === "choose") {
		(repositoryForm.querySelector<HTMLInputElement>("input:checked") ?? repositoryForm.querySelector<HTMLElement>("input, a.button"))?.focus();
	} else if (!element("sign-in-choice").hidden) {
		element("sign-in-github").focus();
	} else if (!element("start-links").hidden && !element("use-token").hidden) {
		element("use-token").focus();
	} else if (shownPanel === "lost") {
		element("access-again").focus();
	} else {
		settingsPanel.querySelector<HTMLInputElement>("[name=interface-language]:checked")!.focus();
	}
}

/** Prepares the token page on GitHub for the storage location, so only choosing the repository is left to do there. */
function updateTokenSteps() {
	const [, owner, repository] = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)/.exec((settingsForm.elements.namedItem("url") as HTMLInputElement).value) ?? [];
	const parameters = new URLSearchParams({
		// GitHub refuses a second token with the same name, so the date keeps a renewed token apart from the old one.
		name: `Blattbauer ${new Date().toISOString().slice(0, 10)}`,
		// An expired token would stop syncing without warning. An organization can still limit the lifetime on GitHub's page.
		expires_in: "none",
		contents: "write",
	});
	if (owner) {
		parameters.set("target_name", owner);
	}
	element<HTMLAnchorElement>("token-link").href = `https://github.com/settings/personal-access-tokens/new?${parameters}`;
	element("token-repository").textContent = repository
		? t("Under “Repository access”, choose “Only select repositories” and select {repository}.", { repository })
		: t("Under “Repository access”, choose “Only select repositories” and select your storage location.");
}

function openSettings(panel: Panel = defaultPanel()) {
	// Where signing in is offered, the server may be reachable again.
	if (appUnreachable && ["start", "browser-only", "locked"].includes(panel)) {
		void askForApp();
	}
	showPanel(panel);
	settingsPanel.showPopover();
	focusPanel();
	if (panel === "choose" && signedIn() && element("repository-list").childElementCount > 0) {
		void listRepositories(true);
	}
}

/** Shows a note above the storage location, such as after signing out, which can point to signing out on github.com too. */
function showNotice(text: string, logout = false) {
	element("notice-text").textContent = text;
	element("notice-logout").hidden = !logout;
	element("settings-notice").hidden = false;
}

element("open-settings").addEventListener("click", () => openSettings());
(settingsForm.elements.namedItem("url") as HTMLInputElement).addEventListener("input", updateTokenSteps);
element("connection-back").addEventListener("click", () => {
	showConnectionStep(connectionStep! - 1);
	focusPanel();
});
for (const id of ["connection-cancel", "repository-cancel", "access-lost-cancel"]) {
	element(id).addEventListener("click", () => {
		forgetSignIn();
		carryToNext = false;
		showPanel(defaultPanel());
		if (shownPanel === "connected") {
			element("edit-connection").focus();
		} else {
			focusPanel();
		}
	});
}
element("use-token").addEventListener("click", () => {
	showPanel("token");
	focusPanel();
});

/**
 * Goes to GitHub to sign in. Saves first, as the page is left.
 * "Stay signed in" travels along, so the tokens are kept lastingly only when the teacher asked for it.
 */
async function startSignIn(purpose: Purpose, stay: boolean) {
	await saveIfPending();
	rememberReturn();
	leavingPage = true;
	location.assign(await signInUrl(gitHubApp!, stay, purpose));
}

/** Set while the page goes to GitHub or starts again, so closing the settings on the way does not forget the sign-in the teacher is choosing with. */
let leavingPage = false;

// A sign-in left waiting would open the list again on every visit, with tokens that may have been renewed meanwhile.
settingsPanel.addEventListener("toggle", event => {
	// A dialog asking something closes the settings too, without the teacher leaving the sign-in.
	if ((event as ToggleEvent).newState === "closed" && !leavingPage && signedIn() && !document.querySelector("dialog[open]")) {
		forgetSignIn();
		carryToNext = false;
	}
});

element("sign-in-github").addEventListener("click", () =>
	void startSignIn(shownPanel === "locked" ? "again" : "connect", element<HTMLInputElement>("stay-signed-in").checked));
element("use-sign-in").addEventListener("click", () => {
	const settings = readSettings();
	// An access token from before "stay signed in" stayed signed in, so the sign-in replacing it does too.
	void startSignIn(settings?.url ? "choose" : "connect", settings?.url ? settings.stay !== false : false);
});
element("other-account").addEventListener("click", () => {
	const signIn = signedIn()!;
	void startSignIn(signIn.purpose === "connect" ? "connect" : "choose", signIn.stay);
});

/** Changing the connection uses the current sign-in, renewed if needed, so the teacher does not have to go to GitHub again. */
element("edit-connection").addEventListener("click", async () => {
	const askForToken = () => {
		showPanel("token");
		focusPanel();
	};
	const askToSignInAgain = () => {
		showPanel("locked");
		element("sign-in-error").textContent = t("Your sign-in has ended. Sign in with GitHub again.");
		focusPanel();
	};
	if (!connection || !viaApp(connection)) {
		askForToken();
		return;
	}
	if (!gitHubApp) {
		if (appUnreachable) {
			showNotice(unavailableText());
		} else {
			askForToken();
		}
		return;
	}
	if (syncProblem === "expired") {
		askToSignInAgain();
		return;
	}
	// The worksheets cannot be uploaded to a storage location GitHub refuses, so they come along to another one.
	await chooseWithCurrentSignIn(() => syncProblem === "lost", askToSignInAgain);
});

/**
 * Renews the sign-in of the connection and lists the repositories to choose from.
 * @param carry Read once renewed: whether the worksheets come along to the chosen repository.
 * @param refused Handles a sign-in GitHub ended; without it, that shows as a notice like any other failure.
 */
async function chooseWithCurrentSignIn(carry: () => boolean, refused?: () => void) {
	try {
		await renewToken(connection!);
	} catch (failure) {
		if (refused && failure instanceof SignInRefused) {
			refused();
		} else {
			showNotice(describeOrOffline(failure));
		}
		return;
	}
	carryToNext = carry();
	keepSignIn({ ...tokensOf(connection!), stay: connection!.stay !== false, purpose: "choose", kept: true });
	showPanel("choose");
	await listRepositories();
}

element("stay-connected").addEventListener("change", () => {
	const stay = element<HTMLInputElement>("stay-connected").checked;
	const settings = { ...readSettings()!, ...connection && tokensOf(connection), stay };
	if (connection) {
		connection.stay = stay;
	}
	storeSettings(settings);
	showStayHint();
});

/** The account the storage locations were listed for, whose login a new connection keeps. */
let signedInAccount: Account | undefined;
/** Whether the worksheets of this browser come along to the storage location chosen next, as they cannot be uploaded to the one before. */
let carryToNext = false;

/**
 * Lists the storage locations the app may save into, or the two steps to get one, with the name and email of the GitHub account unless a connection already has its own.
 * Listing again, after installing the app, keeps the choice and what the teacher typed.
 */
async function listRepositories(again = false) {
	const signIn = signedIn()!;
	const token = signIn.kept && connection ? connection.token : signIn.token;
	const settings = readSettings();
	const current = settings?.url || undefined;
	const list = element("repository-list");
	const error = element("repository-error");
	const chosen = list.querySelector<HTMLInputElement>("input:checked")?.value;
	const name = repositoryForm.elements.namedItem("name") as HTMLInputElement;
	const email = repositoryForm.elements.namedItem("email") as HTMLInputElement;
	if (!again) {
		list.replaceChildren();
		element("repository-choice").hidden = true;
		element("repository-setup").hidden = true;
		element("repository-submit").hidden = true;
		error.textContent = t("Looking for your storage locations…");
	}
	try {
		const [user, urls] = await Promise.all([account(token), repositories(token)]);
		signedInAccount = user;
		element("signed-in-as").textContent = t("Signed in as {login}", { login: user.login });
		if (!again) {
			name.value = current ? settings!.name : user.name;
			email.value = current ? settings!.email : user.email;
			element<HTMLDetailsElement>("author").open = !!current;
		}
		showAuthor();
		list.replaceChildren(...urls.map(url => {
			const label = document.createElement("label");
			const radio = Object.assign(document.createElement("input"), { type: "radio", name: "url", value: url, required: true });
			radio.checked = url === (chosen ?? current) || urls.length === 1;
			label.append(radio, repositoryName(url));
			if (url === current) {
				const mark = label.appendChild(document.createElement("small"));
				mark.textContent = t("current");
			}
			return label;
		}));
		element("repository-choice").hidden = !urls.length;
		element("repository-setup").hidden = !!urls.length;
		for (const id of ["install-link", "setup-access"]) {
			element<HTMLAnchorElement>(id).href = installUrl(gitHubApp!, user);
		}
		const submit = element<HTMLButtonElement>("repository-submit");
		submit.hidden = !urls.length;
		submit.textContent = current ? t("Save") : t("Connect");
		element("repository-use-token").hidden = !current;
		element("repository-try").hidden = !!urls.length || !!settings;
		error.textContent = "";
		showSwitchNote();
		if (!again) {
			focusPanel();
		}
	} catch (failure) {
		error.textContent = describe(failure);
	}
}

function showAuthor() {
	element("author-summary").textContent = t("Name and email in every version: {name}", { name: (repositoryForm.elements.namedItem("name") as HTMLInputElement).value });
}

/** Switching to another storage location replaces the copy in this browser, so the teacher learns that the changes are uploaded first, or come along. */
function showSwitchNote() {
	const current = connection?.url || readSettings()?.url;
	const chosen = element("repository-list").querySelector<HTMLInputElement>("input:checked")?.value;
	const note = element("switch-note");
	note.hidden = !current || !chosen || chosen === current;
	note.textContent = carryToNext
		? t("The worksheets from this browser come along.")
		: repository
			? t("Blattbauer first uploads your changes to {repository}.", { repository: repositoryName(current ?? "") })
			: t("Changes in this browser that are not on GitHub yet come along.");
}

element("repository-list").addEventListener("change", showSwitchNote);
(repositoryForm.elements.namedItem("name") as HTMLInputElement).addEventListener("input", showAuthor);
// A field in the closed details would keep the form from being sent without the teacher seeing why.
repositoryForm.addEventListener("invalid", () => element<HTMLDetailsElement>("author").open = true, true);
element("refresh-list").addEventListener("click", () => void listRepositories(true));
element("repository-use-token").addEventListener("click", () => {
	forgetSignIn();
	showPanel("token");
	focusPanel();
});
element("repository-try").addEventListener("click", () => {
	forgetSignIn();
	tryFirst();
});

// GitHub's pages to create a storage location and to give access open in a tab of their own, so the list is read again on returning to this one,
// and a storage location GitHub refused is tried again.
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState !== "visible") {
		return;
	}
	if (shownPanel === "choose" && !repositoryForm.hidden && signedIn()) {
		void listRepositories(true);
	}
	if (syncProblem === "lost") {
		void commitAndSync();
	}
});

/**
 * After signing in with GitHub: straight back to the worksheets when the sign-in was renewed and the storage location can still be reached,
 * straight into the only storage location on a first connection, or else the list.
 * A different account than the one this browser's copy belongs to may only continue once that copy is deleted.
 */
async function afterSignIn() {
	const signIn = signedIn()!;
	const settings = readSettings();
	let user: Account;
	let urls: string[];
	try {
		[user, urls] = await Promise.all([account(signIn.token), repositories(signIn.token)]);
	} catch {
		openSettings("choose");
		await listRepositories();
		return;
	}
	// A sign-in from before the login was kept counts as the same account where it can still reach the storage location.
	const someoneElse = !!settings?.url && viaApp(settings) && (settings.login ? settings.login !== user.login : !urls.includes(settings.url));
	if (someoneElse) {
		const uploaded = await Repository.isCopyUploaded();
		const message = t("This browser holds the worksheets of {name} from {repository}. Blattbauer deletes them, so you can continue with your own account.", { name: settings!.name, repository: repositoryName(settings!.url) })
			+ (uploaded ? "" : ` ${t("Changes that are not on GitHub yet are lost.")}`);
		if (!await confirmDialog(message, t("Delete and continue"))) {
			forgetSignIn();
			openSettings();
			return;
		}
		if (settings!.token) {
			await revoke(settings!.token);
		}
		await forgetBrowserCopy();
		// Starting again clears the other teacher's worksheets from the screen; the sign-in goes on there.
		keepSignIn({ ...signIn, purpose: "connect" });
		await restart();
		return;
	}
	if (signIn.purpose === "again" && settings?.url && urls.includes(settings.url)) {
		const renewed: Settings = { ...settings, ...tokensOf(signIn), stay: signIn.stay, login: user.login, via: "app" };
		forgetSignIn();
		storeSettings(renewed);
		tellOtherTabs({ type: "tokens", url: renewed.url, tokens: tokensOf(renewed) });
		if (connection && repository) {
			Object.assign(connection, renewed);
			syncProblem = undefined;
			void commitAndSync();
		} else {
			void connect(renewed);
		}
		return;
	}
	if (signIn.purpose === "again" && settings?.url) {
		carryToNext = true;
		showNotice(t("Blattbauer may no longer save into {repository}. Choose a storage location; the worksheets from this browser come along.", { repository: repositoryName(settings.url) }));
	}
	if (signIn.purpose === "connect" && !settings?.url && urls.length === 1) {
		openSettings("choose");
		element("repository-choice").hidden = true;
		element("repository-setup").hidden = true;
		element("repository-submit").hidden = true;
		element("signed-in-as").textContent = t("Signed in as {login}", { login: user.login });
		signedInAccount = user;
		const only: Settings = { url: urls[0], name: user.name, email: user.email, ...tokensOf(signIn), stay: signIn.stay, login: user.login, via: "app" };
		if (await connectWith(only, repositoryForm, element("repository-error"))) {
			forgetSignIn();
			return;
		}
		const failure = element("repository-error").textContent;
		await listRepositories();
		element("repository-error").textContent = failure;
		return;
	}
	openSettings("choose");
	await listRepositories();
}

element("choose-other").addEventListener("click", async () => {
	await chooseWithCurrentSignIn(() => true);
});

/** Leaves the page in a fresh state, which a deleted copy or a sign-out needs, with a note to show there, once queued writes are done. */
async function restart(notice?: string, logout = false) {
	cancelSave();
	leavingPage = true;
	await busy;
	if (notice) {
		sessionStorage.setItem(noticeKey, JSON.stringify({ text: notice, logout }));
	}
	location.replace("/");
}

const noticeKey = "blattbauer.notice";

/**
 * Forgets the connection and marks this browser's copy to be deleted when the page starts again, before anything opens it,
 * as the open file system would wait for its own readers, or save its cached files back after the deletion. Callers start the page again.
 * Tells the other tabs, which must stop writing into the copy.
 */
async function forgetBrowserCopy() {
	cancelSave();
	clearTimeout(commitTimer);
	await busy;
	localStorage.setItem(forgetKey, "1");
	repository = undefined;
	connection = undefined;
	forgetSettings();
	tellOtherTabs({ type: "changed" });
}

const forgetKey = "blattbauer.forget";
const carryKey = "blattbauer.carry";

/**
 * Signing out uploads first, ends the token at GitHub and deletes the copy in this browser, for shared computers.
 * Where the changes cannot be uploaded, it only forgets the sign-in and keeps the copy closed until the teacher signs in again, so nothing is lost.
 */
element("sign-out").addEventListener("click", async () => {
	const settings = connection ?? readSettings()!;
	const app = viaApp(settings);
	const canUpload = !!repository && navigator.onLine && !syncProblem;
	await saveIfPending();
	// Where nothing waits for GitHub, the copy can be deleted even without uploading.
	const uploadedAlready = !canUpload && (repository ? await queue(() => repository!.isUploaded()) : await Repository.isCopyUploaded());
	const message = !canUpload && !uploadedAlready
		? t("Blattbauer cannot upload your changes right now. It therefore only forgets your sign-in and keeps the worksheets in this browser until you sign in again.")
		: app
			? t("Blattbauer first uploads your changes. Your worksheets stay on GitHub; Blattbauer deletes the copy in this browser and ends its access here.")
			: t("Blattbauer first uploads your changes. Your worksheets stay on GitHub; Blattbauer deletes the copy in this browser. The access token stays valid on GitHub; delete it there if you no longer need it.");
	if (!await confirmDialog(message, t("Sign out"))) {
		return;
	}
	editor.setEditable(false, false);
	let uploaded = uploadedAlready;
	if (canUpload) {
		await commitAndSync();
		uploaded = await queue(() => repository!.isUploaded());
	}
	// Under the lock of the renewal, so a renewal in another tab can neither bring the sign-in back nor leave its newer token unrevoked.
	const forgetSignInHere = async () => {
		const tokens = new Set([settings.token, readSettings()?.token].filter(Boolean));
		// Inside the lock, so a renewal waiting in another tab finds no sign-in left to renew.
		storeSettings({ ...settings, token: "", refreshToken: undefined, expiresAt: undefined, via: app ? "app" : undefined });
		if (app) {
			await Promise.all([...tokens].map(token => revoke(token!)));
		}
	};
	await (navigator.locks ? navigator.locks.request("blattbauer.token", forgetSignInHere) : forgetSignInHere());
	if (uploaded) {
		await forgetBrowserCopy();
		await restart(t("Signed out. The copy in this browser is deleted. If others use this computer, sign out on github.com too."), app);
		return;
	}
	tellOtherTabs({ type: "changed" });
	await restart(t("Signed out. Your changes that are not on GitHub yet stay in this browser until you sign in again."));
});

element("delete-browser-copy").addEventListener("click", async () => {
	if (await confirmDialog(t("Delete the worksheets in this browser? They are saved nowhere else and are gone afterwards."), t("Delete"))) {
		await forgetBrowserCopy();
		await restart();
	}
});

element("not-you").addEventListener("click", async () => {
	const settings = readSettings()!;
	const uploaded = await Repository.isCopyUploaded();
	const message = t("Delete this browser's data? It holds the copy of {repository}.", { repository: repositoryName(settings.url) })
		+ (uploaded ? "" : ` ${t("Changes that are not on GitHub yet are lost.")}`);
	if (await confirmDialog(message, t("Delete"))) {
		await forgetBrowserCopy();
		await restart();
	}
});

function tryFirst() {
	const settings: Settings = { url: "", token: "", name: "Blattbauer", email: "" };
	storeSettings(settings);
	settingsPanel.hidePopover();
	void connect(settings);
}

element("try-first").addEventListener("click", tryFirst);
element("show-licenses").addEventListener("click", () => void showLicenses());
element("licenses-close").addEventListener("click", () => element<HTMLDialogElement>("licenses").close());
/** Showing the modal closed the menu, so closing it goes back there. */
element("licenses").addEventListener("close", () => {
	openSettings();
	element("show-licenses").focus();
});
element("history-menu").addEventListener("toggle", hidePreview);
element("history-menu").addEventListener("beforetoggle", event => {
	historyOpen = (event as ToggleEvent).newState === "open";
	void showHistory();
});
element("version-preview-close").addEventListener("click", () => versionDialog.close());
element("version-preview-restore").addEventListener("click", async () => {
	versionDialog.close("restore");
	load(shownVersion!);
	await save();
});
/** Showing the modal closed the history, so closing the preview without restoring goes back there to look at another version. */
versionDialog.addEventListener("close", () => {
	if (versionDialog.returnValue !== "restore") {
		element("history-menu").showPopover();
	}
});
element("history-button").addEventListener("click", event => {
	if (!repository) {
		event.preventDefault();
		openSettings();
	}
});
settingsForm.addEventListener("submit", async event => {
	event.preventDefault();
	if (connectionStep !== undefined && connectionStep < connectionSteps.length - 1) {
		showConnectionStep(connectionStep + 1);
		focusPanel();
		return;
	}
	const entered = Object.fromEntries(new FormData(settingsForm)) as unknown as Settings;
	const stored = readSettings();
	// Changing the name of a GitHub sign-in keeps its refresh token, which a new token makes useless.
	const kept = stored?.token === entered.token ? stored : { stay: stored?.stay };
	await connectWith({ ...kept, ...entered }, settingsForm, element("settings-error"));
});
repositoryForm.addEventListener("submit", async event => {
	event.preventDefault();
	const { url, name, email } = Object.fromEntries(new FormData(repositoryForm)) as Record<string, string>;
	const signIn = signedIn()!;
	// Changing the connection uses its own tokens, which may have been renewed since the list was shown.
	const tokens = signIn.kept && connection ? tokensOf(connection) : tokensOf(signIn);
	const settings: Settings = { url, name, email, ...tokens, stay: signIn.stay, login: signedInAccount?.login, via: "app" };
	const before = connection && viaApp(connection) ? connection.token : undefined;
	if (await connectWith(settings, repositoryForm, element("repository-error"), signIn.kept)) {
		forgetSignIn();
		// Signing in with another account replaced the sign-in before, which then ends at GitHub too.
		if (before && before !== settings.token) {
			void revoke(before);
		}
	}
});

/**
 * Checks the settings with GitHub before keeping them, so wrong ones fail before anything is stored. Returns whether they were kept.
 * Switching to another storage location replaces the copy in this browser, so its changes are uploaded first, or come along where they cannot be.
 */
async function connectWith(settings: Settings, form: HTMLFormElement, error: HTMLElement, kept = false): Promise<boolean> {
	error.textContent = t("Checking the connection…");
	form.inert = true;
	const stored = readSettings();
	const previous = connection?.url || stored?.url || undefined;
	// Someone else signing in with access to the same storage location takes it over only once the copy left here is deleted.
	const someoneElse = !repository && !!stored?.login && !!settings.login && stored.login !== settings.login;
	const switching = !!previous && (previous !== settings.url || someoneElse);
	let carry = switching && carryToNext;
	try {
		await Repository.check(settings);
		if (switching && !carry && repository) {
			error.textContent = t("Uploading your changes…");
			// Typing after the upload would go into the copy that is replaced next.
			editor.setEditable(false, false);
			await commitAndSync();
			if (syncProblem === "lost") {
				// GitHub refuses the storage location before, so the worksheets come along instead.
				carry = true;
			} else if (!await queue(() => repository!.isUploaded())) {
				editor.setEditable(true, false);
				error.textContent = t("Your changes are not on GitHub yet. Change the storage location once Blattbauer could upload them.");
				return false;
			}
		} else if (switching && !carry && !await Repository.isCopyUploaded()) {
			// A closed copy cannot be uploaded without its sign-in. Its worksheets come along only where they are the teacher's own,
			// proven by the same GitHub account or by the new access token also reaching the storage location before; else they may only be deleted.
			// Only GitHub's refusal proves the copy someone else's; without network the check fails above instead.
			const own = stored?.login && settings.login
				? stored.login === settings.login
				: await Repository.check({ ...stored!, token: settings.token }).then(() => true, (failure: Error) => /HTTP Error: 40[134]/.test(failure.message) ? false : Promise.reject(failure));
			if (own) {
				carry = true;
			} else {
				const message = `${t("This browser holds the worksheets of {name} from {repository}. Blattbauer deletes them, so you can continue with your own account.", { name: stored!.name, repository: repositoryName(previous) })} ${t("Changes that are not on GitHub yet are lost.")}`;
				if (!await confirmDialog(message, t("Delete and continue"))) {
					error.textContent = "";
					return false;
				}
				// Deleted when the page starts again, before anything opens it; the new connection opens then.
				localStorage.setItem(forgetKey, "1");
				storeSettings(settings);
				tellOtherTabs({ type: "changed" });
				await restart();
				return true;
			}
		}
	} catch (failure) {
		editor.setEditable(!!repository, false);
		error.textContent = describeOrOffline(failure);
		return false;
	} finally {
		form.inert = false;
	}
	error.textContent = "";
	await saveIfPending();
	// The upload above may have renewed the tokens of the connection, which GitHub then ended for the copy taken when the list was shown.
	if (kept && connection) {
		Object.assign(settings, tokensOf(connection));
	}
	const sameSignIn = !!stored?.session && stored.url === settings.url && (kept || settings.refreshToken === stored.refreshToken);
	if (sameSignIn) {
		// The other tabs keep the tokens of this sign-in in their sessions under its mark.
		settings.session = stored!.session;
	} else if (!switching && stored?.token && settings.token !== stored.token) {
		// A new sign-in for the same storage location ends the one before, which the other tabs must not keep using.
		tellOtherTabs({ type: "changed" });
	}
	if (carry) {
		// Noted, so the worksheets still come along when the page closes before the new storage location opens.
		localStorage.setItem(carryKey, "1");
	}
	storeSettings(settings);
	settingsPanel.hidePopover();
	if (switching || browserOnly) {
		// The copy is replaced next: the other tabs stop writing, and every file system saves what it still holds in memory, within half a second, before the replacement.
		editor.setEditable(false, false);
		clearTimeout(commitTimer);
		tellOtherTabs({ type: "changed" });
		await busy;
		await new Promise(resolve => setTimeout(resolve, 600));
	}
	void connect(settings, carry);
	return true;
}
window.addEventListener("online", () => void commitAndSync());

/** Asks the server for the GitHub App, again once the browser is online where it could not be reached. */
async function askForApp() {
	try {
		gitHubApp = await loadApp();
		appUnreachable = false;
	} catch {
		appUnreachable = true;
	}
	if (["start", "browser-only", "locked"].includes(shownPanel)) {
		showPanel(shownPanel);
	}
}

window.addEventListener("online", () => {
	if (appUnreachable) {
		void askForApp();
	}
});
const saveForm = element<HTMLFormElement>("save-version");
const saveName = saveForm.elements.namedItem("name") as HTMLInputElement;
/** Tracked here, because pressing Ctrl+S again in the open form saves it. */
let saveOpen = false;

async function openSaveVersion(file: string) {
	saveName.value = "";
	const since = element("save-since");
	since.hidden = true;
	saveOpen = true;
	saveForm.showPopover();
	saveName.focus();
	const last = (await queue(() => repository!.history(file))).find(version => version.named);
	if (last && saveOpen) {
		const { added, removed } = compareVersions(await queue(() => repository!.readVersion(last.oid, file)), currentMarkdown());
		const counts = document.createElement("span");
		counts.className = "history-count";
		counts.append(...countOf(added, removed));
		since.replaceChildren(t("Since “{name}”", { name: last.message }), counts);
		since.hidden = false;
	}
}

function closeSaveVersion() {
	saveOpen = false;
	saveForm.hidePopover();
}

function saveVersion() {
	closeSaveVersion();
	void commitAndSync(saveName.value.trim());
}

saveForm.addEventListener("submit", event => {
	event.preventDefault();
	saveVersion();
});
saveForm.addEventListener("toggle", event => saveOpen = (event as ToggleEvent).newState === "open");
element("save-cancel").addEventListener("click", closeSaveVersion);
element("save-named").addEventListener("click", () => currentFile && void openSaveVersion(currentFile));
window.addEventListener("keydown", event => {
	if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
		event.preventDefault();
		if (saveOpen) {
			saveVersion();
		} else if (repository && currentFile) {
			void openSaveVersion(currentFile);
		} else {
			void commitAndSync();
		}
	}
});
window.addEventListener("pagehide", rememberPosition);
window.addEventListener("beforeunload", event => {
	if (saveTimer !== undefined) {
		void save();
		event.preventDefault();
	}
});

/**
 * Another tab replaced or deleted this browser's copy, or ended its sign-in, so this one stops writing into it, forgets its tokens and asks to reload.
 * Without forgetting them, this tab would hand the ended sign-in back to the tab that signed out.
 */
function showReplacedInOtherTab() {
	cancelSave();
	clearTimeout(commitTimer);
	repository = undefined;
	connection = undefined;
	forgetSessionTokens();
	forgetSignIn();
	const dialog = element<HTMLDialogElement>("other-tab");
	if (!dialog.open) {
		dialog.showModal();
	}
}

onOtherTab(message => {
	if (message.type === "ask" && connection?.url === message.url && connection.token && stillSignedIn(message.url)) {
		tellOtherTabs({ type: "tokens", url: connection.url, tokens: tokensOf(connection) });
	} else if (message.type === "tokens" && connection?.url === message.url && (message.tokens.expiresAt ?? 0) > (connection.expiresAt ?? 0) && stillSignedIn(message.url)) {
		// Only newer ones, as a tab answering another's question may still have tokens GitHub ended with a renewal.
		Object.assign(connection, message.tokens);
		storeTokens(message.url, message.tokens);
		if (syncProblem === "expired") {
			// Signed in again in another tab.
			syncProblem = undefined;
			void commitAndSync();
		}
	} else if (message.type === "changed") {
		showReplacedInOtherTab();
	}
});
element("other-tab-reload").addEventListener("click", () => location.reload());

/** Whether the stored connection still has a sign-in for `url`, which a sign-out in a tab whose message this one missed ended. */
function stillSignedIn(url: string) {
	const stored = readSettings();
	return stored?.url === url && !!stored.token;
}

// A tab coming back from the browser's page cache missed what other tabs did meanwhile.
window.addEventListener("pageshow", event => {
	if (event.persisted && connection?.url && !stillSignedIn(connection.url)) {
		showReplacedInOtherTab();
	}
});
element("other-tab").addEventListener("cancel", event => event.preventDefault());

// Before connecting, which opens the worksheet in the address the teacher left for GitHub.
const gitHubAnswer = comeBack();
const notice = JSON.parse(sessionStorage.getItem(noticeKey) ?? "null") as { text: string; logout: boolean } | null;
sessionStorage.removeItem(noticeKey);
/** The tab GitHub's install page opened in comes back here; the tab the teacher came from goes on, so this one never connects. */
const installedTab = !!gitHubAnswer?.has("installation_id") && !gitHubAnswer.has("state");
if (!installedTab && !readSettings()) {
	setStatus(t("Connect a storage location to start"), "none");
	openSettings();
}
void start();

async function start() {
	if (localStorage.getItem(forgetKey)) {
		const forget = async () => {
			// Another tab starting at the same time may have deleted the copy already, and opened a new one since.
			if (!localStorage.getItem(forgetKey)) {
				return;
			}
			// The other tabs stopped writing when told; their file systems save their last changes up to half a second later.
			await new Promise(resolve => setTimeout(resolve, 600));
			await Repository.forget();
			localStorage.removeItem(forgetKey);
		};
		await (navigator.locks ? navigator.locks.request("blattbauer.forget", forget) : forget());
	}
	if (installedTab) {
		setStatus(t("Done on GitHub"), "none");
		showNotice(t("Done on GitHub. You can close this tab and continue in the Blattbauer tab you came from."));
		openSettings("done");
		return;
	}
	let settings = readSettings();
	if (settings && isLocked(settings)) {
		// Without "stay signed in", another open tab still has the tokens of this browser session.
		const tokens = await askOtherTabs(settings.url);
		if (tokens?.token) {
			settings = { ...settings, ...tokens };
			storeSettings(settings);
		}
	}
	if (settings && !isLocked(settings)) {
		const opening = connect(settings);
		// Signing in may replace or delete this copy, which must not happen while it is still being opened.
		if (gitHubAnswer?.has("state") || signedIn()) {
			await opening;
		}
	} else if (settings) {
		setStatus(t("Not signed in"), "none");
		// Typing would go nowhere while the copy is closed.
		editor.setEditable(false, false);
	}
	await askForApp();
	if (notice) {
		showNotice(notice.text, notice.logout);
	}
	if (gitHubAnswer?.has("state")) {
		try {
			await finishSignIn(gitHubAnswer);
		} catch (failure) {
			openSettings();
			element("sign-in-error").textContent = (failure as Error).message;
			return;
		}
	}
	if (signedIn()) {
		await afterSignIn();
	} else if (!settings || isLocked(settings) || notice) {
		// Shown before the app was known, so the sign-in is added now.
		openSettings();
	}
}
