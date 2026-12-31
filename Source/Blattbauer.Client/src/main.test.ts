// @vitest-environment jsdom
import "fake-indexeddb/auto";
import type { Editor, JSONContent } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseWorksheet, serializeWorksheet } from "./format/markdown";
import { gettingStarted } from "./getting-started";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, element, fire, loadPage, press, until as waitUntil } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
jsdom.reconfigure({ url: `${server.origin}/` });
loadPage();
addMissingBrowserApis();
const repository = "worksheets";
const url = server.createRepository(repository);
// A repository with a commit starts without the getting started worksheet, so the tests begin with an empty library.
server.commit(repository, "README.md", "Worksheets\n");
localStorage.setItem("blattbauer.settings", JSON.stringify({ url, token, name: "Teacher", email: "teacher@example.com" }));
await import("./main");
// The history lists its versions only while it shows.
element("history-menu").dispatchEvent(Object.assign(new Event("beforetoggle"), { newState: "open" }));
const openingAtStart = "opening" in document.body.dataset;
afterAll(async () => {
	// Opening a storage location goes on after its worksheet shows and would otherwise end after jsdom is gone.
	await until(() => !("opening" in document.body.dataset), "the storage location");
	await server.stop();
});

const status = () => element("status").textContent;
const versionDialog = () => element<HTMLDialogElement>("version-preview");
const form = element<HTMLFormElement>("details");
const details = {
	get folder() {
		return form.elements.namedItem("folder") as HTMLInputElement;
	},
	get grade() {
		return form.elements.namedItem("grade") as HTMLSelectElement;
	},
	get description() {
		return form.elements.namedItem("description") as HTMLTextAreaElement;
	},
	querySelector: <T extends Element>(selector: string) => form.querySelector<T>(selector),
};

const until = (condition: () => boolean | undefined, what: string) => waitUntil(condition, what, status);

/** Once there is a worksheet, Ctrl+S asks for a name, and pressing it again saves. */
async function saveAndSync(name = "") {
	// A sync still running from before would end the wait before this one has pulled anything, so the wait is for a sync that starts from here on.
	const shown: string[] = [];
	const observer = new MutationObserver(() => shown.push(status()!));
	observer.observe(element("status"), { childList: true, characterData: true, subtree: true });
	const shortcut = press(document.body, "s", { ctrlKey: true });
	expect(shortcut.defaultPrevented).toBe(true);
	const form = element("save-version");
	if ("popoverOpen" in form.dataset) {
		const nameInput = form.querySelector("input")!;
		type(nameInput, name);
		press(nameInput, "s", { ctrlKey: true });
	}
	await until(() => shown.includes("Updating…") && shown.lastIndexOf("Saved on GitHub") > shown.indexOf("Updating…"), "the sync");
	observer.disconnect();
}

async function openLibrary() {
	if (!element("library").hidden) {
		element("library-close").click();
	}
	element("file-button").click();
	await until(() => !element("library").hidden && document.querySelectorAll("#library-list .entry").length > 0, "the library");
	element("library-reset").click();
}

/** Opens the library and chooses an action in the menu of a worksheet, or of the open one without a title. */
async function chooseInMenu(title: string | undefined, action: string) {
	await openLibrary();
	document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
	const entry = [...document.querySelectorAll("#library-list li")]
		.find(item => title === undefined ? item.querySelector(".active") : item.querySelector("strong")?.textContent === title)!;
	entry.querySelector<HTMLButtonElement>(".entry-more")!.click();
	element("library-entry-menu").querySelector<HTMLButtonElement>(`[data-action=${action}]`)!.click();
}

function type(input: HTMLElement, text: string) {
	if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
		throw new Error("Only text fields can be typed into.");
	}
	input.value = text;
	fire(input, "input");
}

/** Answers the dialog of the page with a name, true for its action or false for Cancel, and returns its question and the suggested name. */
async function answer(reply: string | boolean): Promise<{ question: string; suggested?: string }> {
	await until(() => document.querySelector("dialog.ask-dialog[open]") !== null, "the dialog");
	const dialog = document.querySelector<HTMLDialogElement>("dialog.ask-dialog")!;
	const input = dialog.querySelector("input");
	const asked = { question: dialog.querySelector("p, label")!.firstChild!.textContent!, suggested: input?.value };
	if (typeof reply === "string") {
		type(input!, reply);
	}
	dialog.querySelector<HTMLButtonElement>(reply === false ? "button:not(.primary)" : "button.primary")!.click();
	return asked;
}

beforeAll(async () => {
	await until(() => status()?.startsWith("Connected"), "the connection");
});

describe("first worksheet", () => {
	it("marks the page as opening until the storage location is open, so a reload shows no empty sheet in the meantime", () => {
		expect(openingAtStart).toBe(true);
		expect("opening" in document.body.dataset).toBe(false);
	});

	it("invites to start writing in an empty repository", () => {
		expect(status()).toBe("Connected. Start writing your first worksheet");
		expect(element("file-name").textContent).toBe("No worksheet");
		expect(document.title).toBe("Blattbauer");
	});

	it("saves what is written before a worksheet was created, named after its title", async () => {
		type(element("title"), "Adding fractions");
		await until(() => status() === "Saved in this browser", "the save");

		expect(element("file-name").textContent).toBe("Adding fractions");

		await saveAndSync();

		expect(server.branches(repository)).toEqual(["main"]);
		expect(server.show(repository, "adding-fractions.md")).toBe("---\ntitle: Adding fractions\n---\n\n\n");
	});

	it("writes the details into the front matter", async () => {
		details.grade.value = "6";
		fire(details.grade, "change");
		details.querySelector<HTMLInputElement>("input[name=difficulty][value='2']")!.click();
		const topic = element<HTMLInputElement>("topic-input");
		topic.value = "Fractions";
		press(topic, "Enter");
		type(details.description, "Before the test.");
		await saveAndSync();

		expect(server.show(repository, "adding-fractions.md")).toBe(
			"---\ntitle: Adding fractions\ngrade: 6\ndifficulty: 2\ntopics:\n  - Fractions\ndescription: Before the test.\n---\n\n\n");
	});

	it("counts the changes of each version and shows the first of them on hover", async () => {
		const counts = () => [...document.querySelectorAll("#history .history-count")].map(count => count.textContent);
		await until(() => counts().join() === "+5,+1", "the counts");
		const preview = element("history-preview");

		expect(document.querySelector("#history .history-toggle")!.getAttribute("aria-expanded")).toBe("true");

		document.querySelector("#history .history-auto")!.dispatchEvent(new MouseEvent("mouseenter"));
		await until(() => !preview.hidden, "the preview");

		expect([...preview.querySelectorAll("p")].map(line => line.textContent)).toEqual(["grade: 6", "difficulty: 2", "topics:", "Fractions", "+1 more"]);
		expect(preview.querySelectorAll("ins")).toHaveLength(4);
		expect(preview.lastElementChild!.textContent).toBe("Click to see this version");

		document.querySelector("#history .history-auto")!.dispatchEvent(new MouseEvent("mouseleave"));

		expect(preview.hidden).toBe(true);
	});

	it("names the version with Ctrl+S and folds the automatic saves before it under it", async () => {
		await saveAndSync("Ready for the test");
		await until(() => document.querySelector("#history .history-named") !== null, "the named version");
		const named = document.querySelector<HTMLElement>("#history .history-named")!;
		const toggle = document.querySelector<HTMLElement>("#history .history-toggle")!;

		expect(named.querySelector("span")!.textContent).toBe("Ready for the test");
		expect(toggle.textContent).toBe("2 automatic saves");
		expect(toggle.getAttribute("aria-expanded")).toBe("false");

		toggle.click();

		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		await until(() => named.querySelector(".history-count")!.textContent === "+6", "the count since the start");

		named.dispatchEvent(new MouseEvent("mouseenter"));
		const preview = element("history-preview");
		await until(() => !preview.hidden, "the preview");

		expect(preview.querySelector("strong")!.textContent).toBe("Ready for the test");
		expect(preview.querySelector("small")!.textContent).toBe("Since the start");
		named.dispatchEvent(new MouseEvent("mouseleave"));
	});

	it("opens the form for a named version from the history without the shortcut", () => {
		const button = element("save-named");
		expect(button.hidden).toBe(false);

		button.click();

		expect("popoverOpen" in element("save-version").dataset).toBe(true);
		element("save-cancel").click();
		expect("popoverOpen" in element("save-version").dataset).toBe(false);
	});

	it("moves the worksheet into the folder typed in the details", async () => {
		details.folder.value = "Mathematics / Grade 7";
		fire(details.folder, "change");
		await until(() => server.show(repository, "Mathematics/Grade 7/adding-fractions.md")?.includes("subject:"), "the move");

		expect(server.show(repository, "adding-fractions.md")).toBeUndefined();
		expect(details.folder.value).toBe("Mathematics/Grade 7");
		expect(location.pathname).toBe("/library/Mathematics/Grade%207/adding-fractions");
	});

	it("fills an empty subject from the folder but keeps the grade the teacher set", () => {
		expect(element<HTMLInputElement>("subject").value).toBe("Mathematics");
		expect(details.grade.value).toBe("6");
		expect(server.show(repository, "Mathematics/Grade 7/adding-fractions.md")).toContain("grade: 6\n");
		expect(server.show(repository, "Mathematics/Grade 7/adding-fractions.md")).toContain("subject: Mathematics\n");
	});

	it("keeps the history in place while it reads it again after a save", async () => {
		const list = element("history");
		const sizes: number[] = [];
		const observer = new MutationObserver(() => sizes.push(list.childElementCount));
		observer.observe(list, { childList: true });
		type(details.description, " Again.");
		await saveAndSync();
		await until(() => sizes.length > 1, "the history shown again");
		observer.disconnect();

		expect(sizes.filter(size => size === 0)).toEqual([]);
	});
});

describe("library", () => {
	it("finds worksheets from another device after a sync and opens them", async () => {
		server.commit(repository, "Physics/forces.md", "---\ntitle: Forces\ngrade: 8\nnameLine: true\n---\n\nPush and pull.\n");
		await saveAndSync();
		element("file-button").click();
		await until(() => document.querySelectorAll("#library-list .entry").length === 2, "the library");

		const filter = [...document.querySelectorAll("#library-grade-menu label")].find(label => label.querySelector("span")!.textContent === "8")!;
		filter.querySelector("input")!.click();
		expect([...document.querySelectorAll("#library-list strong")].map(title => title.textContent)).toEqual(["Forces"]);

		document.querySelector<HTMLButtonElement>("#library-list .entry")!.click();
		await until(() => element("file-name").textContent === "Forces", "opening the worksheet");

		expect(element("library").hidden).toBe(true);
		expect(document.title, "the tab and the browser history name the open worksheet").toBe("Forces – Blattbauer");
		expect(element("file-folder").textContent).toBe("Physics");
		expect(element<HTMLInputElement>("title").value).toBe("Forces");
		expect(details.folder.value).toBe("Physics");
		expect(details.grade.value).toBe("8");
		expect(document.querySelector(".ProseMirror")!.textContent).toBe("Push and pull.");
		expect(location.pathname).toBe("/library/Physics/forces");
	});

	it("goes back to the worksheet open before with the browser's back button and forward again", async () => {
		history.back();
		await until(() => element("file-name").textContent !== "Forces", "going back");

		expect(location.pathname).toBe("/library/Mathematics/Grade%207/adding-fractions");
		expect(details.folder.value).toBe("Mathematics/Grade 7");

		history.forward();
		await until(() => element("file-name").textContent === "Forces", "going forward");

		expect(location.pathname).toBe("/library/Physics/forces");
	});

	it("creates a new worksheet in the folder selected in the library", async () => {
		await openLibrary();
		[...document.querySelectorAll<HTMLButtonElement>("#library-folders button")].find(button => button.firstChild?.textContent === "Physics")!.click();
		element("library-new").click();
		const { question } = await answer("Levers");
		await until(() => server.show(repository, "Physics/levers.md") !== undefined, "the new worksheet");

		expect(question).toBe("Name of the new worksheet in Physics");
		expect(element("file-name").textContent).toBe("Levers");
		expect(element("new-file")).toBeNull();
		expect(server.show(repository, "Physics/levers.md")).not.toContain(":::task");
		expect(server.show(repository, "Physics/levers.md")).toMatch(/^---\ntitle: Levers\nsubject: Physics\n/);
		expect(server.show(repository, "Physics/levers.md")).not.toContain("grade:");
		expect((document.querySelector("main .ProseMirror") as HTMLElement & { editor: Editor }).editor.getJSON().content).toEqual([{ type: "paragraph" }]);
	});

	it("creates a folder without worksheets in the selected folder, kept by an empty package file", async () => {
		await openLibrary();
		const folderButtons = () => [...document.querySelectorAll<HTMLButtonElement>("#library-folders button")];
		folderButtons().find(button => button.firstChild?.textContent === "Physics")!.click();
		document.querySelector<HTMLButtonElement>(".library-new-folder")!.click();
		const { question } = await answer("Optics");
		await until(() => server.show(repository, "Physics/Optics/_package.md") === "", "the new folder");

		expect(question).toBe("Name of the new folder in Physics");
		expect(server.show(repository, "Physics/Optics/_package.md")).toBe("");
		expect(document.querySelector("#library-folders .active")!.textContent).toBe("Optics0");
		expect(element("library-new").title).toBe("Create a worksheet in Physics/Optics");
		element("library-close").click();
		element("file-button").click();
		await until(() => folderButtons().some(button => button.textContent === "Optics0"), "the folder after reopening");
		folderButtons()[0].click();
	});

	it("keeps the title and the order of a folder in its package file, which is no worksheet", async () => {
		await openLibrary();
		[...document.querySelectorAll<HTMLButtonElement>("#library-folders button")].find(button => button.firstChild?.textContent === "Physics")!.click();
		const packageTitle = element<HTMLInputElement>("package-title");
		packageTitle.value = "Mechanics";
		fire(packageTitle, "change");
		const row = (title: string) => [...document.querySelectorAll("#library-list li")].find(item => item.querySelector("strong")?.textContent === title)!;
		row("Levers").dispatchEvent(new Event("dragstart"));
		row("Forces").dispatchEvent(new MouseEvent("dragover", { clientY: 0, cancelable: true }));
		row("Forces").dispatchEvent(new Event("drop", { cancelable: true }));
		await until(() => server.show(repository, "Physics/_package.md")?.includes("order"), "the package");

		expect(server.show(repository, "Physics/_package.md")).toBe("---\ntitle: Mechanics\norder:\n  - levers.md\n  - forces.md\n---\n");
		await openLibrary();
		expect([...document.querySelectorAll("#library-list strong")].map(title => title.textContent)).toEqual(["Levers", "Forces"]);
		expect(packageTitle.value).toBe("Mechanics");
	});

	it("previews the worksheets of a package with their content", async () => {
		const previews = () => [...document.querySelectorAll(".entry-preview")].map(box => [box.querySelector(".sheet-title")?.textContent, box.querySelector(".sheet")?.getAttribute("data-mode"), box.querySelector(".ProseMirror")?.textContent, box.querySelector(".sheet-header .name-line")?.textContent]);
		await until(() => previews().every(([title]) => title), "the previews");

		expect(previews()).toEqual([["Levers", "worksheet", "", undefined], ["Forces", "worksheet", "Push and pull.", "Name:"]]);
	});

	it("prints a package with a cover page and each worksheet and its solution on pages of their own", async () => {
		const footer = element<HTMLInputElement>("package-footer");
		footer.value = "Blatt {worksheet} von {worksheets}";
		fire(footer, "change");
		element("package-print-menu").querySelector<HTMLInputElement>("[name=package-version][value=both]")!.click();
		const language = element<HTMLSelectElement>("package-language");
		language.value = "de";
		fire(language, "change");
		element("library-package").querySelector<HTMLInputElement>("[name=package-color][value=blue]")!.click();
		let during: { cover?: string; look?: (string | undefined)[]; sheets?: (string | undefined)[][]; rules?: string; body?: boolean } = {};
		const print = vi.spyOn(window, "print").mockImplementation(() => {
			window.dispatchEvent(new Event("beforeprint"));
			const sheets = [...element("package-sheets").querySelectorAll<HTMLElement>(".sheet")];
			during = {
				cover: element("package-sheets").querySelector(".package-cover")!.textContent!,
				look: [element("package-sheets").querySelector<HTMLElement>(".package-cover")!.lang, element("package-sheets").querySelector<HTMLElement>(".package-cover-header")!.dataset.color],
				sheets: sheets.map(sheet => [sheet.querySelector<HTMLElement>(".sheet-header")!.dataset.title, sheet.dataset.mode, sheet.dataset.page, sheet.querySelector(".ProseMirror")?.textContent]),
				rules: [...document.head.querySelectorAll("style")].map(style => style.textContent).join(""),
				body: document.body.classList.contains("printing-package"),
			};
			window.dispatchEvent(new Event("afterprint"));
		});
		element("package-print-now").click();
		await until(() => print.mock.calls.length > 0, "the printout");
		print.mockRestore();

		expect(during.cover).toBe("MechanicsInhaltLeversForces");
		expect(during.look).toEqual(["de", "blue"]);
		expect(during.sheets).toEqual([
			["Levers", "worksheet", "sheet-1", ""],
			["Levers", "solution", "sheet-2", ""],
			["Forces", "worksheet", "sheet-3", "Push and pull."],
			["Forces", "solution", "sheet-4", "Push and pull."],
		]);
		expect(during.rules).toContain("@bottom-center { content: \"Blatt 1 von 2\";");
		expect(during.rules).toContain("@bottom-center { content: \"Blatt 2 von 2\";");
		expect(during.rules!.split("\n").filter(rule => rule.startsWith("@page sheet-")).map(rule => rule.includes(encodeURIComponent(">Name:<")))).toEqual([false, false, true, false]);
		expect(during.body).toBe(true);
		expect([element("package-sheets").children.length, document.body.classList.contains("printing-package")]).toEqual([0, false]);
		await until(() => server.show(repository, "Physics/_package.md")?.includes("footer"), "the footer");
	});
});

describe("copying", () => {
	async function copy(title: string | undefined, name: string | false): Promise<string | undefined> {
		await chooseInMenu(title, "copy");
		const { suggested } = await answer(name);
		return await new Promise(resolve => setTimeout(() => resolve(suggested), 100));
	}

	it("copies a worksheet with its tasks and details under a new name and opens the copy", async () => {
		const suggested = await copy("Forces", "Forces for grade 7");
		await until(() => server.show(repository, "Physics/forces-for-grade-7.md") !== undefined, "the copy");

		expect(suggested).toBe("Forces (copy)");
		expect(server.show(repository, "Physics/forces-for-grade-7.md")).toBe("---\ntitle: Forces for grade 7\ngrade: 8\nnameLine: true\n---\n\nPush and pull.\n");
		expect(server.show(repository, "Physics/forces.md")).toBe("---\ntitle: Forces\ngrade: 8\nnameLine: true\n---\n\nPush and pull.\n");
		expect(element("file-name").textContent).toBe("Forces for grade 7");
		expect(document.querySelector(".ProseMirror")!.textContent).toBe("Push and pull.");
		expect(location.pathname).toBe("/library/Physics/forces-for-grade-7");
	});

	it("does not overwrite a worksheet that already has the name of the copy", async () => {
		await copy("Forces", "Forces");
		await until(() => server.show(repository, "Physics/forces-2.md") !== undefined, "the copy");

		expect(server.show(repository, "Physics/forces.md")).toBe("---\ntitle: Forces\ngrade: 8\nnameLine: true\n---\n\nPush and pull.\n");
	});

	it("includes changes to the open worksheet that were not saved yet", async () => {
		expect(element("file-name").textContent).toBe("Forces");
		type(element("subject"), "Physics");
		const suggested = await copy(undefined, "Revised copy");
		await until(() => server.show(repository, "Physics/revised-copy.md") !== undefined, "the copy");

		expect(suggested).toBe("Forces (copy)");
		expect(server.show(repository, "Physics/revised-copy.md")).toBe("---\ntitle: Revised copy\ngrade: 8\nnameLine: true\nsubject: Physics\n---\n\nPush and pull.\n");
	});

	it("copies nothing when the name is cancelled", async () => {
		await openLibrary();
		const before = document.querySelectorAll("#library-list .entry").length;
		await copy("Levers", false);
		await openLibrary();

		expect(document.querySelectorAll("#library-list .entry")).toHaveLength(before);
	});
});

describe("renaming and moving", () => {
	const titles = () => [...document.querySelectorAll("#library-list strong")].map(title => title.textContent);

	it("renames the title and the file of a worksheet that is not open and keeps the library open", async () => {
		expect(element("file-name").textContent).toBe("Revised copy");
		await chooseInMenu("Forces for grade 7", "rename");
		const { question, suggested } = await answer("Forces in grade 7");
		await until(() => server.show(repository, "Physics/forces-in-grade-7.md") !== undefined, "the rename");

		expect(question).toBe("New name of the worksheet");
		expect(suggested).toBe("Forces for grade 7");
		expect(server.show(repository, "Physics/forces-in-grade-7.md")).toBe("---\ntitle: Forces in grade 7\ngrade: 8\nnameLine: true\n---\n\nPush and pull.\n");
		expect(server.show(repository, "Physics/forces-for-grade-7.md")).toBeUndefined();
		expect(element("library").hidden).toBe(false);
		await until(() => titles().includes("Forces in grade 7"), "the renamed entry");
		expect(element("file-name").textContent).toBe("Revised copy");
	});

	it("moves a worksheet that is not open into the folder chosen in the folder menu", async () => {
		await chooseInMenu("Forces in grade 7", "move");
		type(element("folder-search"), "grade 7");
		element("folder-menu").querySelector<HTMLButtonElement>("[data-folder='Mathematics/Grade 7']")!.click();
		await until(() => server.show(repository, "Mathematics/Grade 7/forces-in-grade-7.md") !== undefined, "the move");

		expect(server.show(repository, "Physics/forces-in-grade-7.md")).toBeUndefined();
		expect(element("file-name").textContent).toBe("Revised copy");
		expect(details.folder.value).toBe("Physics");
	});

	it("renames the open worksheet in the header, the title field and the address", async () => {
		const openEntry = async (title: string) => {
			await openLibrary();
			document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
			[...document.querySelectorAll<HTMLButtonElement>("#library-list .entry")].find(button => button.querySelector("strong")!.textContent === title)!.click();
			await until(() => element("file-name").textContent === title, `opening ${title}`);
		};
		await openEntry("Forces in grade 7");
		await chooseInMenu(undefined, "rename");
		await answer("Forces seven");
		await until(() => server.show(repository, "Mathematics/Grade 7/forces-seven.md") !== undefined, "the rename");

		expect(server.show(repository, "Mathematics/Grade 7/forces-seven.md")).toContain("title: Forces seven\n");
		expect(server.show(repository, "Mathematics/Grade 7/forces-in-grade-7.md")).toBeUndefined();
		expect(element<HTMLInputElement>("title").value).toBe("Forces seven");
		expect(element("file-name").textContent).toBe("Forces seven");
		expect(location.pathname).toBe("/library/Mathematics/Grade%207/forces-seven");

		await openEntry("Revised copy");
	});
});

describe("deleting", () => {
	async function remove(title: string, confirmed: boolean): Promise<string | undefined> {
		await chooseInMenu(title, "delete");
		const { question } = await answer(confirmed);
		return await new Promise(resolve => setTimeout(() => resolve(question), 100));
	}
	const titles = () => [...document.querySelectorAll("#library-list strong")].map(title => title.textContent);

	it("keeps the worksheet when the deletion is not confirmed", async () => {
		const question = await remove("Levers", false);

		expect(question).toBe("Delete Levers? You can restore it from the trash in the library.");
		expect(server.show(repository, "Physics/levers.md")).toBeDefined();
		expect(titles()).toContain("Levers");
	});

	it("brings a deleted worksheet back to its folder with its content on Undo", async () => {
		const content = server.show(repository, "Physics/levers.md");
		await remove("Levers", true);
		await until(() => server.show(repository, "Physics/levers.md") === undefined, "the deletion");

		expect(element("undo-toast").hidden).toBe(false);
		expect(element("undo-text").textContent).toBe("Levers deleted");

		element("undo-button").click();
		await until(() => server.show(repository, "Physics/levers.md") !== undefined, "the restored worksheet");

		expect(server.show(repository, "Physics/levers.md")).toBe(content);
		expect(element("undo-toast").hidden).toBe(true);
		await until(() => titles().includes("Levers"), "the restored entry");
		expect(element("file-name").textContent).toBe("Revised copy");
	});

	it("opens the deleted worksheet again on Undo when it was open", async () => {
		await remove("Revised copy", true);
		await until(() => server.show(repository, "Physics/revised-copy.md") === undefined, "the deletion");
		await until(() => element("file-name").textContent !== "Revised copy", "opening another worksheet");

		element("undo-button").click();
		await until(() => element("file-name").textContent === "Revised copy", "the restored worksheet");
		await until(() => server.show(repository, "Physics/revised-copy.md") !== undefined, "the restored file");

		expect(location.pathname).toBe("/library/Physics/revised-copy");
		await until(() => document.querySelectorAll("#history .history-count ins, #history .history-count del").length > 0, "the counted history");
	});

	it("keeps the history of the worksheet brought back by Undo when the history of the one opened meanwhile arrives late", async () => {
		const { Repository } = await import("./git/repository");
		const history = Repository.prototype.history;
		let release!: () => void;
		const held = new Promise<void>(resolve => release = resolve);
		let late: { repository: import("./git/repository").Repository; versions: unknown[] } | undefined;
		const spy = vi.spyOn(Repository.prototype, "history").mockImplementation(async function (this: import("./git/repository").Repository, file: string) {
			const versions = await history.call(this, file);
			if (file !== "Physics/revised-copy.md" && !late) {
				late = { repository: this, versions };
				await held;
			}
			return versions;
		});
		const entries = () => document.querySelectorAll("#history .history-auto, #history .history-named").length;
		await remove("Revised copy", true);
		await until(() => late !== undefined, "the history of the worksheet opened instead");
		element("undo-button").click();
		await until(() => element("file-name").textContent === "Revised copy", "the restored worksheet");
		await until(() => status() === "Saved on GitHub", "the sync");
		const restored = await history.call(late!.repository, "Physics/revised-copy.md");
		await until(() => entries() === restored.length, "the history of Revised copy");

		release();
		await new Promise(resolve => setTimeout(resolve));
		spy.mockRestore();

		expect(restored.length).not.toBe(late!.versions.length);
		expect(entries()).toBe(restored.length);
	});

	it("deletes a worksheet after asking and keeps the library and the open worksheet", async () => {
		expect(element("file-name").textContent).toBe("Revised copy");
		await remove("Levers", true);
		await until(() => server.show(repository, "Physics/levers.md") === undefined, "the deletion");

		expect(element("library").hidden).toBe(false);
		expect(titles()).not.toContain("Levers");
		expect(element("file-name").textContent).toBe("Revised copy");
	});

	it("lists a deleted worksheet in the trash, where it can only be restored to its folder", async () => {
		const trashTitles = () => [...document.querySelectorAll("#library-list strong")].map(title => title.textContent);
		element("library-trash").click();
		await until(() => trashTitles().includes("Levers"), "the trash");

		const row = [...document.querySelectorAll("#library-list li")].find(item => item.querySelector("strong")?.textContent === "Levers")!;
		expect(row.querySelector(".entry-description")!.textContent).toBe("Physics");
		row.querySelector<HTMLButtonElement>(".entry-restore")!.click();
		await until(() => server.show(repository, "Physics/levers.md") !== undefined, "the restored worksheet");
		await until(() => !trashTitles().includes("Levers"), "the trash without it");

		expect(server.show(repository, "Physics/levers.md")).toContain("title: Levers\n");
		expect(element("file-name").textContent).toBe("Revised copy");
		document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
		expect(trashTitles()).toContain("Levers");
	});

	it("opens another worksheet when the open one is deleted, without saving it again", async () => {
		type(element("subject"), "Changed before deleting");
		await remove("Revised copy", true);
		await until(() => server.show(repository, "Physics/revised-copy.md") === undefined, "the deletion");
		await until(() => element("file-name").textContent !== "Revised copy", "opening another worksheet");

		expect(titles()).not.toContain("Revised copy");
		expect(location.pathname).toMatch(/^\/library\/(?!Physics\/revised-copy$)/);
		expect(server.show(repository, "Physics/revised-copy.md")).toBeUndefined();

		[...document.querySelectorAll<HTMLButtonElement>("#library-list li > button:first-child")].find(button => button.querySelector("strong")!.textContent === "Forces")!.click();
		await until(() => element("file-name").textContent === "Forces", "the next tests' worksheet");
		await openLibrary();
		document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
	});
});

describe("about and settings menu", () => {
	const menu = element("settings");
	const isOpen = () => "popoverOpen" in menu.dataset;
	const form = menu.querySelector("form")!;
	const connect = form.querySelector<HTMLButtonElement>("button.primary")!;
	const error = element("settings-error");

	function submit(changes: Record<string, string>) {
		element("open-settings").click();
		element("edit-connection").click();
		for (const [name, value] of Object.entries(changes)) {
			(form.elements.namedItem(name) as HTMLInputElement).value = value;
		}
		form.requestSubmit(connect);
	}

	it("opens from the logo and from the More menu with the version, the language and the connection", () => {
		element("more-menu").querySelector<HTMLButtonElement>("[data-click=open-settings]")!.click();

		expect(isOpen()).toBe(true);
		expect(element("version").textContent).toMatch(/^\d{4}-\d\d-\d\d · [0-9a-f]+$/);
		expect(document.activeElement).toBe(menu.querySelector("[name=interface-language][value=en]"));
		expect((document.activeElement as HTMLInputElement).checked).toBe(true);
		expect(element("connection").hidden).toBe(false);
		expect(form.hidden).toBe(true);
		expect(element("connection").querySelector("[aria-label=GitHub]")).not.toBeNull();
		expect(element<HTMLAnchorElement>("connection-url").href).toBe(url);
		expect(element("connection-url").textContent).toBe(`test/${repository}`);
		expect(element("connection-author").textContent).toBe("Teacher");
		expect(element("connection-account").textContent).toBe("Connected with an access token");
		expect(element<HTMLInputElement>("stay-connected").checked, "connections from before “stay signed in” stay signed in").toBe(true);
		menu.hidePopover();
	});

	it("changes the connection in place and goes back to it on cancel", () => {
		element("open-settings").click();
		element("edit-connection").click();

		expect(element("connection").hidden).toBe(true);
		expect(form.hidden).toBe(false);
		expect(document.activeElement).toBe(form.elements.namedItem("url"));
		expect((form.elements.namedItem("url") as HTMLInputElement).value).toBe(url);
		element("connection-cancel").click();
		expect(form.hidden).toBe(true);
		expect(document.activeElement).toBe(element("edit-connection"));
		expect(isOpen()).toBe(true);
		menu.hidePopover();
	});

	it("shows the licenses of the bundled libraries grouped by license in a dialog and goes back to the menu when it closes", async () => {
		const licenses = element<HTMLDialogElement>("licenses");
		const list = element("licenses-list");
		const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify([
			{ name: "isomorphic-git", version: "1.45.1", identifier: "MIT", text: "The MIT License" },
			{ name: "unlicensed", version: "1.0.0" },
			{ name: "katex", version: "0.19.1", identifier: "MIT", text: "The MIT License (KaTeX)" },
		])));
		element("open-settings").click();
		menu.hidePopover();
		element("show-licenses").click();
		await until(() => list.childElementCount > 0, "the licenses");

		expect(fetched).toHaveBeenCalledWith("/licenses.json");
		fetched.mockRestore();
		expect(licenses.open).toBe(true);
		expect([...list.children].map(group => group.querySelector("summary")!.textContent)).toEqual(["MIT 2 libraries", "Unknown license 1 library"]);
		expect([...list.querySelectorAll(".license-group > :not(summary)")].map(library => library.textContent)).toEqual(["isomorphic-git 1.45.1The MIT License", "katex 0.19.1The MIT License (KaTeX)", "unlicensed 1.0.0"]);
		element("licenses-close").click();
		licenses.dispatchEvent(new Event("close"));
		expect(isOpen()).toBe(true);
		expect(document.activeElement).toBe(element("show-licenses"));
		menu.hidePopover();
	});

	it("keeps the menu open and the settings unchanged when the token is wrong", async () => {
		submit({ token: "wrong" });
		await until(() => error.textContent?.startsWith("GitHub refused access"), "the check");

		expect(isOpen()).toBe(true);
		expect(JSON.parse(localStorage.getItem("blattbauer.settings")!).token).toBe(token);
	});

	it("explains an address without a repository", async () => {
		submit({ token, url: "https://github.com/test/missing" });
		await until(() => error.textContent?.startsWith("GitHub knows no storage location"), "the check");

		expect(isOpen()).toBe(true);
	});

	it("stores the settings and connects once the check passes", async () => {
		const other = server.createRepository("other");
		server.commit("other", "README.md", "Worksheets\n");
		submit({ token, url: other });
		await until(() => status() === "Connected. Start writing your first worksheet", "the new connection");

		expect(isOpen()).toBe(false);
		expect(JSON.parse(localStorage.getItem("blattbauer.settings")!).url).toBe(other);
		expect(element("start").hidden).toBe(false);
		expect(element("start-new").textContent).toBe("Create first worksheet");
	});
});

describe("text format", () => {
	const editor = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
	const pressed = (selector: string) => document.querySelector(selector)!.getAttribute("aria-pressed");
	const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();

	it("styles the selected text and writes the styles into the worksheet", async () => {
		type(element("title"), "Styles");
		editor.commands.setContent("<p>Fractions are important.</p>");
		editor.commands.setTextSelection({ from: 15, to: 24 });

		click("[data-command=underline]");
		click("#color-menu [data-color=red]");
		click("#size-menu [data-size=large]");

		expect(pressed("[data-format=underline]")).toBe("true");
		expect(element("color-value").dataset.color).toBe("red");
		expect(element("size-value").textContent).toBe("Large");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();
		expect(server.show("other", "Physics/styles.md")).toMatch(/\n---\n\nFractions are :color\[:large\[:u\[important\]\]\]\{c=red\}\.\n$/);
	});

	it("shows the plain style again where the cursor is in unstyled text", () => {
		editor.commands.setTextSelection(3);

		expect(pressed("[data-format=underline]")).toBe("false");
		expect(element("color-value").dataset.color).toBe("");
		expect(element("size-value").textContent).toBe("Normal");
	});

	it("removes a style with the default choice and toggles highlight", () => {
		editor.commands.setTextSelection({ from: 15, to: 24 });
		click("#color-menu [data-color='']");
		click("#size-menu [data-size='']");
		click("[data-command=highlight]");

		expect(editor.getJSON().content![0].content![1].marks).toEqual([{ type: "underline" }, { type: "highlight" }]);
		click("[data-command=highlight]");
		expect(editor.getJSON().content![0].content![1].marks).toEqual([{ type: "underline" }]);
	});

	it("sets text in a heading back to black, as headings take the header color", () => {
		editor.commands.setContent("<h2>Fractions</h2>");
		editor.commands.setTextSelection({ from: 1, to: 10 });

		click("#color-menu [data-color=black]");

		expect(element("color-value").dataset.color).toBe("black");
		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("## :color[Fractions]{c=black}\n");
	});

	it("links the selected text or adds the address as a link, and removes a link again", async () => {
		editor.commands.setContent("<p>Watch the video.</p>");
		editor.commands.setTextSelection({ from: 11, to: 16 });
		click("[data-command=link]");
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		input.value = "https://example.org/video";
		press(input, "Enter");
		await until(() => editor.isActive("link"), "the link");
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		click("[data-command=link]");
		const second = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		second.value = "https://example.org/more";
		press(second, "Enter");
		await until(() => editor.getText().includes("more"), "the address");
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });

		expect(markdown()).toBe("Watch the [video](https://example.org/video).<https://example.org/more>\n");
		expect(document.querySelector(".ProseMirror a")!.getAttribute("href")).toBe("https://example.org/video");
		editor.commands.setTextSelection(13);
		expect(pressed("[data-command=link]")).toBe("true");
		click("[data-command=link]");
		expect(markdown()).toBe("Watch the video.<https://example.org/more>\n");
	});

	it("adds a gap with a formula and a fixed width from the popover", async () => {
		editor.commands.setContent({ type: "paragraph", content: [{ type: "text", text: "Sum: " }] });
		editor.commands.setTextSelection(6);
		click("[data-command=gap]");
		const [answer, width] = [...document.querySelectorAll(".value-popover")].at(-1)!.querySelectorAll("input");
		answer.value = "$\\frac{5}{6}$";
		width.value = "3";
		press(answer, "Enter");
		await until(() => editor.getJSON().content![0].content!.length > 1, "the gap");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Sum: [[$\\frac{5}{6}$]]{width=3}\n");
		expect(document.querySelector(".ProseMirror .gap .katex")).not.toBeNull();
	});

	it("adds a gap without an answer as a line where the cursor is, also in a table cell", async () => {
		const addBlankGap = async (count: number) => {
			click("[data-command=gap]");
			press([...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-2)!, "Enter");
			await until(() => document.querySelectorAll(".ProseMirror .gap.blank").length === count, "the gap");
		};
		editor.commands.setContent({ type: "paragraph", content: [{ type: "text", text: "Name: " }] });
		editor.commands.setTextSelection(7);
		await addBlankGap(1);
		click("[data-command=table]");
		await addBlankGap(2);

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			"Name: :line[]\n\n| :line[] |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
	});

	it("disables inserting into the text while a whole block is selected", () => {
		const insertButtons = ["link", "math", "gap", "circle"].map(command => document.querySelector<HTMLButtonElement>(`.palette [data-command=${command}]`)!);
		editor.commands.setContent("<p>Name:</p>");
		editor.commands.setNodeSelection(0);

		expect(insertButtons.map(button => button.disabled)).toEqual([true, true, true, true]);
		editor.commands.setTextSelection(3);
		expect(insertButtons.map(button => button.disabled)).toEqual([false, false, false, false]);
	});

	it("shows the text tools at a text selection and hides them when it collapses, a block is selected or the editor loses the focus", () => {
		const tools = element("text-tools");
		editor.commands.setContent("<p>Fractions are important.</p>");
		expect(tools.hidden).toBe(true);

		editor.commands.setTextSelection({ from: 1, to: 10 });
		expect(tools.hidden).toBe(false);
		editor.commands.setTextSelection(5);
		expect(tools.hidden).toBe(true);
		editor.commands.setNodeSelection(0);
		expect(tools.hidden).toBe(true);
		editor.commands.setTextSelection({ from: 1, to: 10 });
		editor.view.dom.dispatchEvent(new FocusEvent("blur"));
		expect(tools.hidden).toBe(true);
	});

	it("puts the text tools above the selection, or below it where the toolbar would cover them", () => {
		const tools = element("text-tools");
		Object.defineProperties(tools, { offsetWidth: { value: 300, configurable: true }, offsetHeight: { value: 30, configurable: true } });
		const coords = vi.spyOn(editor.view, "coordsAtPos");
		editor.commands.setContent("<p>Fractions are important.</p>");
		for (const [top, expected] of [[200, "164px"], [20, "46px"]] as const) {
			coords.mockReturnValue({ left: 250, right: 250, top, bottom: top + 20 });
			editor.commands.setTextSelection({ from: 1, to: 10 });

			expect([tools.style.left, tools.style.top]).toEqual(["250px", expected]);
			editor.commands.setTextSelection(1);
		}
		coords.mockRestore();
		Reflect.deleteProperty(tools, "offsetWidth");
		Reflect.deleteProperty(tools, "offsetHeight");
	});

	it("makes the selected text bold with the button in the text tools", () => {
		editor.commands.setContent("<p>Fractions are important.</p>");
		editor.commands.setTextSelection({ from: 15, to: 24 });
		click(".text-tools [data-command=bold]");

		expect(editor.getJSON().content![0].content![1]).toEqual({ type: "text", text: "important", marks: [{ type: "bold" }] });
		expect(pressed(".text-tools [data-format=bold]")).toBe("true");
	});
});

describe("side panel", () => {
	const editor = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
	const group = (name: string) => document.querySelector<HTMLElement>(`.block-group[data-group=${name}]`)!;
	const search = element<HTMLInputElement>("block-search");
	const shown = () => [...document.querySelectorAll<HTMLElement>(".block-group:not([hidden]) .group-blocks:not([hidden]) button:not([hidden])")].map(button => button.textContent);

	it("groups the blocks with their number and opens and closes a group, remembering it", () => {
		const toggle = group("grading").querySelector<HTMLButtonElement>(".group-toggle")!;
		expect([...document.querySelectorAll(".block-group .count")].map(count => count.textContent)).toEqual(["0", "4", "10", "4", "2", "9"]);

		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		expect(group("grading").querySelector<HTMLElement>(".group-blocks")!.hidden).toBe(true);
		expect(JSON.parse(localStorage.getItem("blattbauer.closedBlockGroups")!)).toEqual(["grading"]);
		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		expect(group("grading").querySelector<HTMLElement>(".group-blocks")!.hidden).toBe(false);
		expect(JSON.parse(localStorage.getItem("blattbauer.closedBlockGroups")!)).toEqual([]);
	});

	it("filters the blocks by their label and title, also in closed groups, and clears the search with Escape", () => {
		group("grading").querySelector<HTMLButtonElement>(".group-toggle")!.click();
		type(search, "points");
		expect(shown()).toEqual(["Point summary", "Grading scale"]);
		expect([group("tasks").hidden, group("grading").hidden]).toEqual([true, false]);

		press(search, "Escape");
		expect(search.value).toBe("");
		expect(shown()).not.toContain("Point summary");
		expect(shown()).toHaveLength(27);
		group("grading").querySelector<HTMLButtonElement>(".group-toggle")!.click();
	});

	it("inserts a formula at the cursor with the button in the side panel", async () => {
		editor.commands.setContent("<p>Half is </p>");
		editor.commands.setTextSelection(9);
		document.querySelector<HTMLButtonElement>(".palette [data-command=math]")!.click();
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		input.value = "\\frac{1}{2}";
		press(input, "Enter");
		await until(() => editor.getJSON().content![0].content!.length > 1, "the formula");

		expect(editor.getJSON().content![0].content![1]).toEqual({ type: "math", attrs: { latex: "\\frac{1}{2}" } });
	});

	it("inserts the first block whose label matches with Enter, before blocks that match only by their title", () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		type(search, "tab");
		const enter = press(search, "Enter");

		expect(enter.defaultPrevented).toBe(true);
		expect(editor.getJSON().content!.map(block => block.type).slice(0, 2)).toEqual(["paragraph", "table"]);
		press(search, "Escape");
	});

	it("marks a block as favorite with its star, inserts it from the favorites and shows it only once while searching", () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		group("layout").querySelector<HTMLElement>("[data-command=table] .favorite-toggle")!.click();

		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["paragraph", "paragraph"]);
		expect([group("favorites").hidden, group("favorites").querySelector(".count")!.textContent]).toEqual([false, "1"]);
		expect(JSON.parse(localStorage.getItem("blattbauer.favoriteBlocks")!)).toEqual(["table"]);
		group("favorites").querySelector<HTMLButtonElement>("[data-command=table]")!.click();
		expect(editor.getJSON().content!.map(block => block.type).slice(0, 2)).toEqual(["paragraph", "table"]);

		type(search, "tab");
		expect(shown().filter(label => label === "Table")).toHaveLength(1);
		press(search, "Escape");

		group("favorites").querySelector<HTMLElement>("[data-command=table] .favorite-toggle")!.click();
		expect(group("favorites").hidden).toBe(true);
		expect(JSON.parse(localStorage.getItem("blattbauer.favoriteBlocks")!)).toEqual([]);
	});
});

describe("blocks menu", () => {
	const editor = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
	const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();

	it("adds writing space into the task the cursor is in and outside of tasks after the current block", () => {
		editor.commands.setContent([
			{ type: "task", attrs: { points: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Explain." }] }, { type: "paragraph" }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		editor.commands.setTextSelection(4);
		click("[data-command=lines]");
		editor.commands.setTextSelection(editor.state.doc.content.size - 2);
		click("[data-command=lines]");

		const [task, , lines] = editor.getJSON().content!;
		expect(task.content!.map(block => block.type)).toEqual(["paragraph", "lines", "paragraph"]);
		expect(lines).toEqual({ type: "lines", attrs: { kind: "lines", rows: 3 } });
	});

	it("puts a block in place of the empty paragraph the cursor is in instead of leaving an empty line", () => {
		editor.commands.setContent("<p></p>");
		click("[data-command=task]");
		editor.commands.insertContent("Explain.");
		click("[data-command=subtasks]");
		editor.commands.insertContent("First");
		press(editor.view.dom, "Enter");
		press(editor.view.dom, "Enter");
		click("[data-command=lines]");

		const [task, last] = editor.getJSON().content!;
		expect(task.content!.map(block => block.type)).toEqual(["paragraph", "subtasks", "lines"]);
		expect(last).toEqual({ type: "paragraph" });
		expect(editor.getJSON().content).toHaveLength(2);
	});

	it("puts a heading in place of the empty paragraph after a page break", () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "pageBreak" }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		click("[data-command=heading]");

		expect(editor.getJSON().content!.map(block => block.type).slice(0, 3)).toEqual(["paragraph", "pageBreak", "heading"]);
	});

	it("adds text, tables, images and writing space into the box the cursor is in, and other blocks after it", () => {
		editor.commands.setContent([
			{ type: "box", attrs: { border: "line" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Fill in." }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		editor.commands.setTextSelection(3);
		click("[data-command=table]");
		click("[data-command=task]");

		const [box, ...rest] = editor.getJSON().content!;
		expect(box.content!.map(block => block.type)).toEqual(["paragraph", "table"]);
		expect(rest.map(block => block.type)).toEqual(["task", "paragraph"]);
	});

	it("adds blocks into the column of a box the cursor is in, and blocks the box cannot hold after the box", () => {
		const column = (text: string) => ({ type: "column", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
		editor.commands.setContent([
			{ type: "box", attrs: { border: "line" }, content: [{ type: "columns", content: [column("Left."), column("Right.")] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		for (const command of ["text", "lines", "bullets"]) {
			editor.commands.setTextSelection(5);
			click(`[data-command=${command}]`);
		}

		const [box, ...rest] = editor.getJSON().content!;
		expect(box.content!.flatMap((columns: JSONContent) => columns.content!.map(column => column.content!.map(block => block.type)))).toEqual([["paragraph", "lines", "paragraph"], ["paragraph"]]);
		expect(rest.map(block => block.type)).toEqual(["bulletList", "paragraph"]);
	});

	it("adds a multiple choice into the box the cursor is in, without a task, and starts typing at its first answer", () => {
		editor.commands.setContent([
			{ type: "box", attrs: { border: "line" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Tick." }] }] },
		]);
		editor.commands.setTextSelection(3);
		click("[data-command=choice]");
		editor.commands.insertContent("15 cm");

		const [box, ...rest] = editor.getJSON().content!;
		expect(box.content!.map(block => block.type)).toEqual(["paragraph", "choice"]);
		expect(box.content![1]).toMatchObject({ content: [{ content: [{ type: "text", text: "15 cm" }] }] });
		expect(rest.map(block => block.type)).not.toContain("task");
	});

	it("puts a QR code in place of the empty paragraph the cursor is in", async () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		click("[data-command=qr]");
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		input.value = "https://example.org/video";
		press(input, "Enter");
		await until(() => editor.getJSON().content!.some(block => block.type === "qr"), "the QR code");

		expect(editor.getJSON().content!.map(block => block.type).slice(0, 2)).toEqual(["paragraph", "qr"]);
	});

	it("adds written calculations typed in one line, separated by semicolons", async () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }]);
		click("[data-command=arithmetic]");
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		input.value = "347 + 285;  936 : 4 ;";
		press(input, "Enter");
		await until(() => editor.getJSON().content!.length > 1, "the calculations");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Before.\n\n:::arithmetic\n347 + 285\n936 : 4\n:::\n");
		expect(document.querySelectorAll(".ProseMirror .arithmetic svg")).toHaveLength(2);
	});

	it("adds exercise sets into the task the cursor is in, each with numbers of its own", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Calculate." }] }] }]);
		editor.commands.setTextSelection(4);
		click("[data-command=exercises]");
		click("[data-command=exercises]");

		const sets = serializeWorksheet({ meta: {}, content: editor.getJSON() }).match(/::exercises\{kind=add max=100 count=12 columns=3 seed=\d+\}/g)!;
		expect(sets).toHaveLength(2);
		expect(sets[0]).not.toBe(sets[1]);
	});

	it("opens the blocks at the cursor when a slash starts an empty paragraph and filters them by the text after it", () => {
		const menu = document.querySelector<HTMLElement>(".slash-menu")!;
		const shown = () => [...menu.querySelectorAll<HTMLButtonElement>("button:not([hidden])")].map(button => button.textContent);
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.insertContent("/");

		expect("popoverOpen" in menu.dataset).toBe(true);
		expect(shown()).toEqual(["Task", "Multiple choice", "Subtasks", "Matching", "Solution steps", "Hint", "Self-check", "Stamp card", "Writing space", "From library…",
			"Figure", "Written calculation", "Primary maths", "Exercise set",
			"Point summary", "Grading scale",
			"Heading", "Info text", "Bullet list", "Timeline", "Sticky note", "Table", "Image", "QR code", "Page break",
			"Link", "Formula", "Gap", "Answer circle"]);
		press(editor.view.dom, "ArrowDown");
		press(editor.view.dom, "ArrowDown");
		press(editor.view.dom, "ArrowUp");
		expect(menu.querySelector("[aria-selected=true]")!.textContent).toBe("Multiple choice");

		editor.commands.insertContent("tab");
		expect(shown()).toEqual(["Table"]);
	});

	it("lists the favorite blocks first and not again in their own group", () => {
		const menu = document.querySelector<HTMLElement>(".slash-menu")!;
		const shown = () => [...menu.querySelectorAll<HTMLButtonElement>("button:not([hidden])")].map(button => button.textContent);
		const star = (command: string) => document.querySelector<HTMLElement>(`.block-group:not([data-group=favorites]) [data-command=${command}] .favorite-toggle`)!.click();
		star("table");
		star("gap");
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.insertContent("/");

		expect(shown().slice(0, 3)).toEqual(["Gap", "Table", "Task"]);
		expect(shown().filter(label => label === "Table" || label === "Gap")).toHaveLength(2);
		press(editor.view.dom, "Escape");
		star("table");
		star("gap");
	});

	it("inserts the chosen block with Enter in place of the slash and its filter", () => {
		const menu = document.querySelector<HTMLElement>(".slash-menu")!;
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.insertContent("/");
		editor.commands.insertContent("tab");
		const enter = press(editor.view.dom, "Enter");

		expect(enter.defaultPrevented).toBe(true);
		expect("popoverOpen" in menu.dataset).toBe(false);
		expect(editor.getJSON().content!.map(block => block.type).slice(0, 2)).toEqual(["paragraph", "table"]);
		expect(editor.state.doc.textContent).toBe("Before.");
	});

	it("puts the blocks with their left edge at the cursor, below it or above it when there is no room below", () => {
		const menu = document.querySelector<HTMLElement>(".slash-menu")!;
		Object.defineProperties(menu, { offsetWidth: { value: 200, configurable: true }, offsetHeight: { value: 300, configurable: true } });
		const coords = vi.spyOn(editor.view, "coordsAtPos");
		for (const [top, expected] of [[100, "126px"], [600, "294px"]] as const) {
			coords.mockReturnValue({ left: 300, right: 300, top, bottom: top + 20 });
			editor.commands.setContent([{ type: "paragraph" }]);
			editor.commands.setTextSelection(1);
			editor.commands.insertContent("/");

			expect([menu.style.left, menu.style.top]).toEqual(["300px", expected]);
			press(editor.view.dom, "Escape");
		}
		coords.mockRestore();
		Reflect.deleteProperty(menu, "offsetWidth");
		Reflect.deleteProperty(menu, "offsetHeight");
	});

	it("closes the blocks with Escape and keeps the typed text", () => {
		const menu = document.querySelector<HTMLElement>(".slash-menu")!;
		editor.commands.setContent([{ type: "paragraph" }]);
		editor.commands.setTextSelection(1);
		editor.commands.insertContent("/");
		editor.commands.insertContent("ta");
		expect("popoverOpen" in menu.dataset).toBe(true);
		press(editor.view.dom, "Escape");

		expect("popoverOpen" in menu.dataset).toBe(false);
		expect(editor.getJSON().content).toEqual([{ type: "paragraph", content: [{ type: "text", text: "/ta" }] }]);
		editor.commands.insertContent("b");
		expect("popoverOpen" in menu.dataset).toBe(false);
	});

	it("opens the figure templates at the cursor when Figure is chosen in the slash menu", () => {
		const figureMenu = document.getElementById("figure-menu")!;
		const coords = vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({ left: 300, right: 300, top: 100, bottom: 120 });
		editor.commands.setContent([{ type: "paragraph" }]);
		editor.commands.setTextSelection(1);
		editor.commands.insertContent("/");
		editor.commands.insertContent("fig");
		press(editor.view.dom, "Enter");
		figureMenu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
		coords.mockRestore();

		expect("popoverOpen" in figureMenu.dataset).toBe(true);
		expect(figureMenu.style.top).toBe("126px");
		expect(editor.getJSON().content).toEqual([{ type: "paragraph" }]);
		addTriangle();
		expect("popoverOpen" in figureMenu.dataset).toBe(false);
		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["figure", "paragraph"]);
	});

	it("moves the focus into the search of the figure templates opened from the slash menu and goes back to the cursor with Escape", () => {
		const figureMenu = document.getElementById("figure-menu")!;
		const search = figureMenu.querySelector("input")!;
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.insertContent("/");
		editor.commands.insertContent("fig");
		press(editor.view.dom, "Enter");

		expect(document.activeElement).toBe(search);
		press(search, "ArrowDown");
		const first = figureMenu.querySelector(".template")!;
		expect(document.activeElement).toBe(first);
		const escape = press(first, "Escape");

		expect(escape.defaultPrevented).toBe(true);
		expect("popoverOpen" in figureMenu.dataset).toBe(false);
		expect(document.activeElement).toBe(editor.view.dom);
		expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
	});

	it("opens the primary maths formats from the slash menu and puts the chosen one into the task the cursor is in", () => {
		const mathsMenu = document.getElementById("maths-menu")!;
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Complete the wall." }] }, { type: "paragraph" }] }]);
		editor.commands.setTextSelection(22);
		editor.commands.insertContent("/");
		editor.commands.insertContent("maths");
		press(editor.view.dom, "Enter");

		expect("popoverOpen" in mathsMenu.dataset).toBe(true);
		expect(document.activeElement).toBe(mathsMenu.querySelector("input"));
		expect([...mathsMenu.querySelectorAll(".template-list > *")].map(item => item.lastChild!.textContent)).toEqual(["Numbers", "Hundred square", "Place-value table", "Calculating", "Number wall", "Arithmetic chain",
			"Arithmetic triangle", "Magic square", "Fractions", "Fraction bar", "Fraction circle", "Time", "Clock face"]);
		[...mathsMenu.querySelectorAll<HTMLButtonElement>("button")].find(button => button.lastChild!.textContent === "Number wall")!.click();

		expect("popoverOpen" in mathsMenu.dataset).toBe(false);
		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nComplete the wall.\n\n::numberwall{base=\"4 7 2\" hide=\"3 4 5\"}\n:::\n");
	});

	it("puts a primary maths format chosen in a subtask below the text of that subtask", () => {
		const mathsMenu = document.getElementById("maths-menu")!;
		editor.commands.setContent(parseWorksheet(":::task\nRead the clocks.\n\n1. Morning\n2. Evening\n:::\n").content);
		editor.commands.setTextSelection(29);
		[...mathsMenu.querySelectorAll<HTMLButtonElement>("button")].find(button => button.lastChild!.textContent === "Clock face")!.click();

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nRead the clocks.\n\n1. Morning\n\n   ::clock{time=3:45}\n2. Evening\n:::\n");
	});

	it("inserts a gap from the slash menu into the paragraph in place of the slash and its filter", async () => {
		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }]);
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.insertContent("/");
		editor.commands.insertContent("gap");
		press(editor.view.dom, "Enter");
		const answer = [...document.querySelectorAll(".value-popover")].at(-1)!.querySelector("input")!;
		answer.value = "five";
		press(answer, "Enter");
		await until(() => editor.getJSON().content![1].content !== undefined, "the gap");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Before.\n\n[[five]]\n");
	});

	it("hints at the slash menu on an empty sheet and in the empty top-level paragraph with the cursor", () => {
		const hints = () => [...document.querySelectorAll<HTMLElement>(".ProseMirror .empty-line-hint")];
		editor.commands.setContent([{ type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		expect(hints().map(hint => hint.dataset.hint)).toEqual(["Type here or press / for a task, table, figure …"]);

		editor.commands.setContent([{ type: "paragraph", content: [{ type: "text", text: "Before." }] }, { type: "paragraph" }, { type: "task", content: [{ type: "paragraph" }] }]);
		editor.commands.setTextSelection(1);
		expect(hints()).toEqual([]);
		editor.commands.setTextSelection(10);
		expect(hints().map(hint => hint.tagName)).toEqual(["P"]);
		editor.commands.setTextSelection(13);
		expect(hints()).toEqual([]);
	});

	it("puts a figure from a template into the task the cursor is in and draws it", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Name the triangle." }] }] }]);
		editor.commands.setTextSelection(3);
		[...document.querySelectorAll<HTMLButtonElement>("#figure-menu button")].find(button => button.lastChild!.textContent === "Right triangle")!.click();

		const [task] = editor.getJSON().content!;
		expect(task.content!.map(block => block.type)).toEqual(["paragraph", "figure"]);
		expect(task.content![1]).toMatchObject({ attrs: { source: expect.stringContaining("right-angle A") } });
		expect(document.querySelector(".ProseMirror .figure svg .figure-arc")).not.toBeNull();
	});

	const addTriangle = () => [...document.querySelectorAll<HTMLButtonElement>("#figure-menu button")].find(button => button.lastChild!.textContent === "Triangle")!.click();
	const image = { type: "image", attrs: { src: "/images/a.png", alt: "", width: 50 } };

	it("puts a figure after an image selected in a task, inside the task", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Look." }] }, image] }]);
		editor.commands.setNodeSelection(8);
		addTriangle();

		expect(editor.getJSON().content![0].content!.map(block => block.type)).toEqual(["paragraph", "image", "figure"]);
	});

	const column = { type: "column", content: [image] };
	const columnBlocks = (columns: JSONContent) => columns.content!.map(column => column.content!.map(block => block.type));

	it("puts a figure below a block selected in a column, in the same column", () => {
		editor.commands.setContent([{ type: "columns", content: [column, column] }, { type: "paragraph", content: [{ type: "text", text: "After." }] }]);
		editor.commands.setNodeSelection(2);
		addTriangle();

		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["columns", "paragraph"]);
		expect(columnBlocks(editor.getJSON().content![0])).toEqual([["image", "figure"], ["image"]]);
	});

	it("puts a figure below a block selected in a column of a task, in the same column", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Look." }] }, { type: "columns", content: [column, column] }] }]);
		editor.commands.setNodeSelection(10);
		addTriangle();

		expect(editor.getJSON().content![0].content!.map(block => block.type)).toEqual(["paragraph", "columns"]);
		expect(columnBlocks(editor.getJSON().content![0].content![1])).toEqual([["image", "figure"], ["image"]]);
	});

	it("puts writing space in place of an empty paragraph in a column", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Look." }] }, { type: "columns", content: [column, { type: "column", content: [{ type: "paragraph" }] }] }] }]);
		editor.commands.setTextSelection(14);
		click("[data-command=lines]");

		expect(columnBlocks(editor.getJSON().content![0].content![1])).toEqual([["image"], ["lines"]]);
	});

	const enlargeFigure = () => {
		document.querySelector<HTMLButtonElement>(".ProseMirror .figure .figure-enlarge")!.click();
		return document.querySelector<HTMLDialogElement>("dialog.figure-dialog[open]")!;
	};

	it("lists the parts of a selected figure in a large dialog, changes them there and puts the figure back on the sheet when done", () => {
		const details = document.getElementById("details-panel")!;
		editor.commands.setContent([{ type: "figure", attrs: { source: "S = (0, 0) hidden\nray S 0°\nray S 65°\nangle S 0° 65° \"?\"" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);

		expect(details.querySelector(".figure-pane")).toBeNull();
		const dialog = enlargeFigure();
		expect(dialog.querySelector(".figure-tools .figure-tool")).not.toBeNull();
		expect([...dialog.querySelectorAll(".figure-part")].map(part => part.textContent)).toEqual(["Point S(0 | 0)", "Ray from S0°", "Ray from S65°", "Angle at S? → 65°"]);

		dialog.querySelectorAll<HTMLButtonElement>(".figure-part")[3].click();
		const size = [...dialog.querySelectorAll<HTMLLabelElement>(".figure-inspector .segmented label")].find(label => label.textContent === "Size")!;
		size.querySelector("input")!.click();

		expect(editor.getJSON().content![0]).toMatchObject({ attrs: { source: "S = (0, 0) hidden\nray S 0°\nray S 65°\nangle S 0° 65°" } });

		dialog.querySelector<HTMLButtonElement>(".figure-done")!.click();

		expect(dialog.isConnected).toBe(false);
		const figure = document.querySelector(".ProseMirror .figure")!;
		expect(figure.querySelector(".figure-tools")).not.toBeNull();
		expect(figure.querySelector(".figure-canvas svg")).not.toBeNull();
	});

	it("colours and fills a selected shape of a figure in the large dialog", () => {
		editor.commands.setContent([{ type: "figure", attrs: { source: "A = (0, 0)\nB = (2, 0)\nC = (1, 2)\ntriangle A B C\nsegment A B" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const details = enlargeFigure();
		const source = () => editor.getJSON().content![0].attrs!.source;
		const pick = (name: string, title: string) => [...details.querySelectorAll<HTMLLabelElement>(`.figure-inspector input[name=${name}]`)]
			.map(input => input.closest("label")!).find(label => label.title === title || label.textContent === title)!.querySelector("input")!.click();

		details.querySelectorAll<HTMLButtonElement>(".figure-part")[3].click();
		pick("figure-fill", "Green");
		pick("figure-color", "Red");
		expect(source()).toBe("A = (0, 0)\nB = (2, 0)\nC = (1, 2)\ntriangle A B C fill=green color=red\nsegment A B");
		pick("figure-fill", "None");
		expect(source()).toBe("A = (0, 0)\nB = (2, 0)\nC = (1, 2)\ntriangle A B C color=red\nsegment A B");

		details.querySelectorAll<HTMLButtonElement>(".figure-part")[4].click();
		expect(details.querySelector(".figure-inspector input[name=figure-color]")).not.toBeNull();
		expect(details.querySelector(".figure-inspector input[name=figure-fill]")).toBeNull();
		details.querySelector<HTMLButtonElement>(".figure-done")!.click();
	});

	it("removes the dots at the ends of a segment and the start of a ray in the large dialog, and brings them back", () => {
		editor.commands.setContent([{ type: "figure", attrs: { source: "A = (0, 0)\nB = (2, 0)\nsegment A B\nray A 90°" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const details = enlargeFigure();
		const shapes = () => (editor.getJSON().content![0].attrs!.source as string).split("\n").slice(2);
		const ends = () => [...details.querySelectorAll<HTMLInputElement>(".figure-inspector input[name=figure-ends]")];
		const start = () => [...details.querySelectorAll<HTMLLabelElement>(".figure-inspector .figure-check")].find(label => label.textContent === "No dot at the start")!.querySelector("input")!;

		details.querySelectorAll<HTMLButtonElement>(".figure-part")[2].click();
		expect(ends().map(input => input.closest("label")!).map(label => label.title || label.textContent)).toEqual(["None", "Dots", "Strokes", "Arrow", "Two arrows", "Arrows inward"]);
		expect(ends().findIndex(input => input.checked), "dots are what a segment without ends has").toBe(1);
		ends()[0].click();
		expect(shapes()).toEqual(["segment A B ends=none", "ray A 90°"]);
		ends()[1].click();
		expect(shapes()).toEqual(["segment A B", "ray A 90°"]);

		details.querySelectorAll<HTMLButtonElement>(".figure-part")[3].click();
		start().click();
		expect(shapes()).toEqual(["segment A B", "ray A 90° ends=none"]);
		expect(start().checked).toBe(true);
		start().click();
		expect(shapes()).toEqual(["segment A B", "ray A 90°"]);
		details.querySelector<HTMLButtonElement>(".figure-done")!.click();
	});

	it("sizes a figure in steps of 10 % with the size in its toolbar or by dragging its lower edge", () => {
		editor.commands.setContent([{ type: "figure", attrs: { source: "A = (0, 0)\nB = (4, 3)\nsegment A B" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const figure = document.querySelector<HTMLElement>(".ProseMirror .figure")!;
		const source = () => editor.getJSON().content![0].attrs!.source;
		const size = figure.querySelector<HTMLInputElement>(".figure-tools .figure-size input")!;

		size.value = "77";
		size.dispatchEvent(new Event("change"));
		expect(source()).toBe("size 80%\nA = (0, 0)\nB = (4, 3)\nsegment A B");

		const svg = figure.querySelector(".figure-canvas svg")!;
		svg.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
		figure.querySelector(".figure-canvas .image-resize")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientY: 100 }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientY: 150 }));
		window.dispatchEvent(new MouseEvent("pointerup"));
		expect(source()).toBe("size 120%\nA = (0, 0)\nB = (4, 3)\nsegment A B");
		expect(size.value).toBe("120");

		size.value = "100";
		size.dispatchEvent(new Event("change"));
		expect(source()).toBe("A = (0, 0)\nB = (4, 3)\nsegment A B");
	});

	it("keeps asking for a free text in a figure after the button is released, until Done", async () => {
		editor.commands.setContent([{ type: "figure", attrs: { source: "A = (0, 0)" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const figure = document.querySelector<HTMLElement>(".ProseMirror .figure")!;
		figure.querySelector<HTMLButtonElement>(".figure-tool[title='Free text']")!.click();
		const identity = { inverse: () => identity, a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
		Object.defineProperty(SVGElement.prototype, "getScreenCTM", { value: () => identity, configurable: true });
		vi.stubGlobal("DOMPoint", class { constructor(public x: number, public y: number) {} matrixTransform() { return this; } });
		const popovers = () => document.querySelectorAll(".value-popover").length;
		const before = popovers();
		try {
			figure.querySelector(".figure-canvas svg")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 1, clientY: -2 }));
			expect(popovers()).toBe(before);
			window.dispatchEvent(new MouseEvent("pointerup"));
			expect(popovers()).toBe(before);
			window.dispatchEvent(new MouseEvent("click"));
		} finally {
			delete (SVGElement.prototype as Partial<{ getScreenCTM: unknown }>).getScreenCTM;
			vi.unstubAllGlobals();
		}
		const popover = [...document.querySelectorAll<HTMLFormElement>(".value-popover")].at(-1)!;
		expect(popovers()).toBe(before + 1);
		popover.querySelector("input")!.value = "Park";
		popover.querySelector("button")!.click();
		await until(() => editor.getJSON().content![0].attrs!.source !== "A = (0, 0)", "the text");

		expect(editor.getJSON().content![0].attrs!.source).toBe("A = (0, 0)\ntext (1, 2) \"Park\"");
	});

	it("moves the label of a segment by dragging it, and places it automatically again from the inspector", () => {
		editor.commands.setContent([{ type: "figure", attrs: { source: "A = (0, 0)\nB = (4, 0)\nsegment A B \"4 cm\"" } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const source = () => editor.getJSON().content![0].attrs!.source;
		document.querySelector<HTMLButtonElement>(".ProseMirror .figure .figure-tool[title='Select and move']")!.click();
		const identity = { inverse: () => identity, a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
		Object.defineProperty(SVGElement.prototype, "getScreenCTM", { value: () => identity, configurable: true });
		vi.stubGlobal("DOMPoint", class { constructor(public x: number, public y: number) {} matrixTransform() { return this; } });
		try {
			const label = document.querySelector<SVGTextElement>(".ProseMirror .figure text[data-movable]")!;
			const [x, y] = [Number(label.getAttribute("x")), Number(label.getAttribute("y"))];
			label.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
			window.dispatchEvent(new MouseEvent("pointermove", { clientX: x + 1, clientY: y - 2 }));
			window.dispatchEvent(new MouseEvent("pointerup"));		} finally {
			delete (SVGElement.prototype as Partial<{ getScreenCTM: unknown }>).getScreenCTM;
			vi.unstubAllGlobals();
		}

		expect(source()).toMatch(/^A = \(0, 0\)\nB = \(4, 0\)\nsegment A B "4 cm" label-offset=1,\d+(\.\d)?$/);

		const dialog = enlargeFigure();
		dialog.querySelectorAll<HTMLButtonElement>(".figure-part")[2].click();
		[...dialog.querySelectorAll<HTMLButtonElement>(".figure-inspector button")].find(button => button.textContent === "Place the label automatically")!.click();

		expect(source()).toBe("A = (0, 0)\nB = (4, 0)\nsegment A B \"4 cm\"");
		dialog.querySelector<HTMLButtonElement>(".figure-done")!.click();
	});

	it.each(["ray A 30°", "line A 30°", "ray A B", "line A B"])("names %s from the inspector", written => {
		editor.commands.setContent([{ type: "figure", attrs: { source: `A = (0, 0)\nB = (4, 0)\n${written} color=red` } }, { type: "paragraph" }]);
		editor.commands.setNodeSelection(0);
		const dialog = enlargeFigure();
		dialog.querySelectorAll<HTMLButtonElement>(".figure-part")[2].click();
		const input = [...dialog.querySelectorAll<HTMLLabelElement>(".figure-inspector label")].find(label => label.textContent === "Label")!.querySelector("input")!;
		input.value = "g";
		input.dispatchEvent(new Event("change"));

		expect(editor.getJSON().content![0].attrs!.source).toBe(`A = (0, 0)\nB = (4, 0)\n${written} "g" color=red`);
		dialog.querySelector<HTMLButtonElement>(".figure-done")!.click();
	});

	it("adds a multiple choice after a selected image and starts typing at its question", () => {
		editor.commands.setContent([{ type: "image", attrs: { src: "/images/a.png", alt: "", width: 50 } }]);
		editor.commands.setNodeSelection(0);
		click("[data-command=choice]");
		editor.commands.insertContent("Which is right?");

		const [image, task] = editor.getJSON().content!;
		expect(image.type).toBe("image");
		expect(task.content![0]).toEqual({ type: "paragraph", content: [{ type: "text", text: "Which is right?" }] });
	});

	it("adds a multiple choice after an image selected in a task instead of replacing it", () => {
		editor.commands.setContent([{ type: "task", content: [
			{ type: "paragraph", content: [{ type: "text", text: "Look." }] },
			{ type: "image", attrs: { src: "/images/a.png", alt: "", width: 50 } },
		] }]);
		editor.commands.setNodeSelection(8);
		click("[data-command=choice]");

		expect(editor.getJSON().content![0].content!.map(block => block.type)).toEqual(["paragraph", "image", "choice"]);
	});

	it("adds a page break after the block the cursor is in, also from inside a task", () => {
		editor.commands.setContent([
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Check." }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Next page." }] },
		]);
		editor.commands.setTextSelection(3);
		click("[data-command=pagebreak]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nCheck.\n:::\n\n::pagebreak\n\nNext page.\n");
		expect(document.querySelector(".page-break")!.getAttribute("data-label")).toBe("Page break");
	});

	it("asks for the link of a QR code and adds it after the current block", async () => {
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=qr]");
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		input.value = "https://example.org/video";
		press(input, "Enter");
		await until(() => editor.getJSON().content!.length > 1, "the QR code");

		expect(editor.getJSON().content![1]).toEqual({ type: "qr", attrs: { url: "https://example.org/video", size: "medium", caption: "", link: false, placement: "below" } });
	});

	it("stores a chosen image in the repository and syncs it with the worksheet", async () => {
		editor.commands.setContent("<p>Look at the picture.</p>");
		const input = element<HTMLInputElement>("image-input");
		Object.defineProperty(input, "files", { configurable: true, value: [new File(["picture bytes"], "Lever.png", { type: "image/png" })] });
		fire(input, "change");
		await until(() => editor.getJSON().content!.some(block => block.type === "image"), "the image");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		const src = String(editor.getJSON().content![1].attrs!.src);
		expect(src).toMatch(/^\/images\/lever-[0-9a-f]{8}\.png$/);
		expect(server.show("other", src.slice(1))).toBe("picture bytes");
		expect(server.show("other", "Physics/styles.md")).toContain(`Look at the picture.\n\n![](${src}){width=50}\n`);
	});

	it("replaces an image selected in a task from the block tools and keeps its size and alignment", async () => {
		editor.commands.setContent([{ type: "task", content: [
			{ type: "paragraph", content: [{ type: "text", text: "Look." }] },
			{ type: "image", attrs: { src: "/images/a.png", alt: "Lever", width: 30, align: "center" } },
		] }]);
		editor.commands.setNodeSelection(0);
		expect(element("block-image").hidden).toBe(true);
		editor.commands.setNodeSelection(8);
		expect(element("block-image").hidden).toBe(false);
		click("#block-image");
		const input = element<HTMLInputElement>("image-input");
		Object.defineProperty(input, "files", { configurable: true, value: [new File(["new bytes"], "Pulley.png", { type: "image/png" })] });
		fire(input, "change");
		await until(() => editor.state.doc.nodeAt(8)!.attrs.src !== "/images/a.png", "the new image");

		expect(editor.getJSON().content![0].content!.map(block => block.type)).toEqual(["paragraph", "image"]);
		const { attrs } = editor.state.doc.nodeAt(8)!;
		expect(attrs).toMatchObject({ alt: "Lever", width: 30, align: "center" });
		expect(attrs.src).toMatch(/^\/images\/pulley-[0-9a-f]{8}\.png$/);
		expect(editor.state.selection.toJSON()).toEqual({ type: "node", anchor: 8 });
	});

	it("puts a removed image back into the repository when a version with it is restored", async () => {
		editor.commands.setContent("<p>With a crane.</p>");
		const input = element<HTMLInputElement>("image-input");
		Object.defineProperty(input, "files", { configurable: true, value: [new File(["crane bytes"], "Crane.png", { type: "image/png" })] });
		fire(input, "change");
		await until(() => editor.getJSON().content!.some(block => block.type === "image"), "the image");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();
		const src = String(editor.getJSON().content![1].attrs!.src);
		const versions = () => document.querySelectorAll<HTMLButtonElement>("#history .history-auto, #history .history-named");
		await until(() => versions().length > 0, "the history");
		const withImage = versions().length;

		editor.commands.setContent("<p>Without a crane.</p>");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();
		await until(() => versions().length > withImage, "the version without the image");
		expect(server.show("other", src.slice(1))).toBeUndefined();

		versions()[1].click();
		await until(() => versionDialog().open, "the preview");
		element("version-preview-restore").click();
		await until(() => editor.getJSON().content!.some(block => block.type === "image"), "the restored image");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(server.show("other", src.slice(1))).toBe("crane bytes");
	});

	describe("preview of a version", () => {
		const versions = () => document.querySelectorAll<HTMLButtonElement>("#history .history-auto, #history .history-named");
		const previewEditor = () => (element("version-preview-editor").querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;

		beforeAll(async () => {
			const count = versions().length;
			editor.commands.setContent("<p>The newest text.</p>");
			await until(() => status() === "Saved in this browser", "the save");
			await saveAndSync();
			await until(() => versions().length > count, "the newest version");
		});

		it("shows the old version as a read-only sheet when its entry is clicked, without restoring it", async () => {
			const confirm = vi.spyOn(window, "confirm");
			versions()[1].click();
			await until(() => versionDialog().open, "the preview");

			expect(previewEditor().getText()).toContain("With a crane.");
			expect(previewEditor().isEditable).toBe(false);
			expect(element("version-preview-title").textContent).toBe("Automatic save");
			expect(element("version-preview-sheet-title").textContent).toBe(element<HTMLInputElement>("title").value);
			expect(editor.getText()).toBe("The newest text.");
			expect(status()).toBe("Saved on GitHub");
			expect(confirm).not.toHaveBeenCalled();
			confirm.mockRestore();
		});

		it("keeps the worksheet when the preview is closed", () => {
			element("version-preview-close").click();

			expect(versionDialog().open).toBe(false);
			expect(editor.getText()).toBe("The newest text.");
			expect(status()).toBe("Saved on GitHub");
		});

		it("restores the version with the button in the preview", async () => {
			versions()[1].click();
			await until(() => versionDialog().open, "the preview");
			element("version-preview-restore").click();

			expect(versionDialog().open).toBe(false);
			await until(() => editor.getText().includes("With a crane."), "the restored version");
			await until(() => status() === "Saved in this browser", "the save of the restored version");
		});

		it("shows an image removed since from the history without putting it back into the repository", async () => {
			await saveAndSync();
			const file = `${decodeURIComponent(location.pathname.slice("/library/".length))}.md`;
			const current = server.show("other", file)!;
			server.commit("other", "images/ladder.png", "ladder bytes");
			server.commit("other", file, `${current}\nWith a ladder.\n\n![Ladder](/images/ladder.png)\n`);
			server.commit("other", file, current);
			await saveAndSync();
			editor.commands.setContent("<p>After the ladder.</p>");
			await until(() => status() === "Saved in this browser", "the save");
			await saveAndSync();
			expect(server.show("other", "images/ladder.png")).toBeUndefined();
			await until(() => versions().length > 2, "the history");

			versions()[2].click();
			await until(() => versionDialog().open, "the preview");
			expect(previewEditor().getText()).toContain("With a ladder.");
			const image = element("version-preview-editor").querySelector<HTMLImageElement>("img[alt=Ladder]")!;
			await until(() => image.src.startsWith("blob:"), "the image from the history");
			element("version-preview-close").click();
			editor.commands.setContent("<p>After looking at the ladder.</p>");
			await until(() => status() === "Saved in this browser", "the save");
			await saveAndSync();

			expect(server.show("other", file)).toContain("After looking at the ladder.");
			expect(server.show("other", "images/ladder.png")).toBeUndefined();
		}, 30000);
	});

	it("adds a placeholder with the image button whose button chooses the image", async () => {
		editor.commands.setContent([{ type: "image", attrs: { src: "/images/a.png", alt: "", width: 30 } }]);
		editor.commands.setNodeSelection(0);
		click("#block-image");
		const input = element<HTMLInputElement>("image-input");
		Object.defineProperty(input, "files", { configurable: true, value: [] });
		fire(input, "change");
		click("[data-command=image]");
		const images = () => editor.getJSON().content!.filter(block => block.type === "image");

		expect(images().map(block => block.attrs!.src)).toEqual(["/images/a.png", ""]);
		const placeholder = document.querySelectorAll<HTMLElement>(".ProseMirror figure.image")[1];
		await until(() => placeholder.classList.contains("missing"), "the placeholder");
		expect(placeholder.querySelector(".image-missing")!.textContent).toBe("Drop an image hereChoose image");

		placeholder.querySelector<HTMLButtonElement>(".image-choose")!.click();
		Object.defineProperty(input, "files", { configurable: true, value: [new File(["new bytes"], "Pulley.png", { type: "image/png" })] });
		fire(input, "change");
		await until(() => images()[1].attrs!.src !== "", "the chosen image");

		expect(images().map(block => block.attrs!.src)).toEqual(["/images/a.png", expect.stringMatching(/^\/images\/pulley-/)]);
	});

	describe("gallery", () => {
		const menu = () => element("image-menu");
		const tiles = () => [...menu().querySelectorAll<HTMLButtonElement>(".image-tile")];
		const labels = (within: ParentNode = menu()) => [...within.querySelectorAll(".image-tile")].map(tile => tile.getAttribute("aria-label"));
		const images = () => {
			const found: { pos: number; src: string }[] = [];
			editor.state.doc.descendants((node, pos) => {
				if (node.type.name === "image") {
					found.push({ pos, src: node.attrs.src });
				}
			});
			return found;
		};
		async function upload(name: string) {
			const count = images().length;
			const input = element<HTMLInputElement>("image-input");
			Object.defineProperty(input, "files", { configurable: true, value: [new File([`${name} bytes`], name, { type: "image/png" })] });
			fire(input, "change");
			await until(() => images().length > count, `the image ${name}`);
		}
		function search(query: string) {
			const input = element<HTMLInputElement>("image-search");
			input.value = query;
			fire(input, "input");
			return labels();
		}

		it("reuses an image, found by its name, alternative text or worksheet, instead of storing it again", async () => {
			server.commit("other", "images/shared-1a2b3c4d.png", "shared bytes");
			server.commit("other", "Physics/levers.md", "---\ntitle: Simple machines\n---\n\n![A lever](/images/shared-1a2b3c4d.png)\n");
			server.commit("other", "Physics/pulleys.md", "---\ntitle: Pulleys\n---\n\n![](/images/shared-1a2b3c4d.png){width=50}\n");
			await saveAndSync();
			editor.commands.setContent("<p>Look.</p>");
			await upload("Seesaw.png");
			const [seesaw] = images();

			click("[data-command=image]");
			await until(() => labels().includes("A lever"), "the gallery");

			expect(menu().matches("[data-popover-open]")).toBe(true);
			expect([...menu().querySelectorAll("h3")].map(heading => heading.textContent)).toEqual(["In this worksheet", "More images"]);
			expect(labels(menu().querySelector(".image-grid")!)).toEqual(["seesaw"]);
			const shared = tiles().find(tile => tile.getAttribute("aria-label") === "A lever")!;
			expect(shared.querySelector(".image-uses")!.textContent).toBe("2×");
			expect(shared.title).toBe("A lever\nSimple machines\nPulleys");
			expect(search("pulleys")).toEqual(["A lever"]);
			expect(search("SHARED")).toEqual(["A lever"]);
			expect(search("a lever")).toEqual(["A lever"]);
			expect(search("seesaw")).toEqual(["seesaw"]);
			await until(() => tiles()[0].querySelector("img")!.src.startsWith("blob:"), "the thumbnail");
			tiles()[0].click();

			expect(menu().matches("[data-popover-open]")).toBe(false);
			expect(images().map(image => image.src)).toEqual([seesaw.src, seesaw.src]);
		});

		it("marks the image it replaces and moves through the images with the keyboard", async () => {
			editor.commands.setContent("<p>Look.</p>");
			await upload("Anvil.png");
			await upload("Bucket.png");
			const anvil = images().find(image => image.src.includes("anvil"))!;
			editor.commands.setNodeSelection(anvil.pos);
			click("#block-image");
			await until(() => labels().includes("bucket"), "the gallery");

			const current = menu().querySelector(".image-tile.current")!;
			expect(current.getAttribute("aria-label")).toBe("anvil");
			expect(current.querySelector(".image-caption")!.textContent).toBe("anvil");
			const input = element<HTMLInputElement>("image-search");
			press(input, "ArrowDown");
			expect(document.activeElement).toBe(tiles()[0]);
			press(tiles()[0], "ArrowRight");
			expect(document.activeElement).toBe(tiles()[1]);
			press(tiles()[1], "ArrowUp");
			expect(document.activeElement).toBe(input);
			search("bucket");
			press(input, "Enter");

			expect(menu().matches("[data-popover-open]")).toBe(false);
			expect(editor.state.doc.nodeAt(anvil.pos)!.attrs.src).toMatch(/^\/images\/bucket-/);
		});

		it("stores an image file dropped on it and puts it into the placeholder", async () => {
			editor.commands.setContent("<p>Look.</p>");
			click("[data-command=image]");
			const files = [new File(["drum bytes"], "Drum.png", { type: "image/png" })];
			const dataTransfer = { files, items: files.map(file => ({ kind: "file", type: file.type })) };
			const over = Object.assign(new Event("dragover", { bubbles: true, cancelable: true }), { dataTransfer });
			menu().dispatchEvent(over);

			expect(over.defaultPrevented).toBe(true);
			expect(menu().classList.contains("dropping")).toBe(true);
			const drop = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer });
			menu().dispatchEvent(drop);
			expect(drop.defaultPrevented).toBe(true);
			expect(menu().classList.contains("dropping")).toBe(false);
			expect(menu().matches("[data-popover-open]")).toBe(false);
			await until(() => images()[0]?.src !== "", "the dropped image");
			expect(images().map(image => image.src)).toEqual([expect.stringMatching(/^\/images\/drum-[0-9a-f]{8}\.png$/)]);
		});
	});

	/** Drags or drops the files at the given document position, as jsdom lays nothing out to find it from the pointer nor to place the drop cursor in. */
	function drag(type: "dragover" | "drop", files: File[], pos: number, inside = -1) {
		Object.defineProperty(editor.view.dom, "offsetParent", { configurable: true, value: document.body });
		const posAtCoords = editor.view.posAtCoords;
		editor.view.posAtCoords = () => ({ pos, inside, affinity: 0 });
		const items = files.map(file => ({ kind: "file", type: file.type }));
		const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { files, items, types: ["Files"], getData: () => "" } });
		editor.view.dom.dispatchEvent(event);
		editor.view.posAtCoords = posAtCoords;
		return event;
	}
	const drop = (files: File[], pos: number) => drag("drop", files, pos);

	it("shows where dragged image files would land", () => {
		editor.commands.setContent("<p>Before.</p>");
		const indicator = document.querySelector<HTMLElement>(".drop-indicator")!;

		drag("dragover", [new File(["notes"], "notes.txt", { type: "text/plain" })], 3);
		expect(indicator.hidden).toBe(true);
		drag("dragover", [new File(["picture"], "Lever.png", { type: "image/png" })], 3);
		expect(indicator.hidden).toBe(false);
		editor.view.dom.dispatchEvent(Object.assign(new Event("dragleave", { bubbles: true }), { relatedTarget: null }));
		expect(indicator.hidden).toBe(true);
	});

	it("stores image files dropped into a task and adds them there at the drop position", async () => {
		editor.commands.setContent([
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Look." }] }, { type: "paragraph", content: [{ type: "text", text: "Answer." }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "After." }] },
		]);
		const event = drop([
			new File(["lever bytes"], "Lever.png", { type: "image/png" }),
			new File(["notes"], "notes.txt", { type: "text/plain" }),
			new File(["pulley bytes"], "Pulley.jpg", { type: "image/jpeg" }),
		], 6);
		const task = () => editor.state.doc.child(0).content.content;
		await until(() => task().some(block => block.type.name === "image"), "the dropped images");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(event.defaultPrevented).toBe(true);
		expect(task().map(block => block.type.name)).toEqual(["paragraph", "image", "image", "paragraph"]);
		const [lever, pulley] = task().slice(1, 3).map(block => String(block.attrs.src));
		expect(lever).toMatch(/^\/images\/lever-[0-9a-f]{8}\.png$/);
		expect(pulley).toMatch(/^\/images\/pulley-[0-9a-f]{8}\.jpg$/);
		expect(server.show("other", lever.slice(1))).toBe("lever bytes");
		expect(server.show("other", pulley.slice(1))).toBe("pulley bytes");
		expect(editor.state.selection.toJSON()).toEqual({ type: "node", anchor: editor.state.doc.child(0).child(0).nodeSize + 2 });
	});

	it("fills a placeholder with the first image dropped on it and adds the others after it", async () => {
		editor.commands.setContent([{ type: "paragraph" }, { type: "image", attrs: { src: "", alt: "", width: 30 } }]);
		const placeholder = document.querySelector<HTMLElement>(".ProseMirror figure.image")!;
		await until(() => placeholder.classList.contains("missing"), "the placeholder");
		const pos = editor.state.doc.child(0).nodeSize;
		const files = [new File(["lever bytes"], "Lever.png", { type: "image/png" }), new File(["pulley bytes"], "Pulley.png", { type: "image/png" })];

		drag("dragover", files, pos, pos);
		expect(placeholder.classList.contains("drop-target")).toBe(true);
		expect(document.querySelector<HTMLElement>(".drop-indicator")!.hidden).toBe(true);
		editor.view.dom.dispatchEvent(Object.assign(new Event("dragleave", { bubbles: true }), { relatedTarget: null }));
		expect(placeholder.classList.contains("drop-target")).toBe(false);
		drag("drop", files, pos, pos);
		const images = () => editor.getJSON().content!.filter(block => block.type === "image");
		await until(() => images().length > 1, "the dropped images");

		expect(images().map(block => block.attrs)).toEqual([
			expect.objectContaining({ src: expect.stringMatching(/^\/images\/lever-/), width: 30 }),
			expect.objectContaining({ src: expect.stringMatching(/^\/images\/pulley-/), width: 50 }),
		]);
	});

	it("leaves drops without image files to the browser", () => {
		editor.commands.setContent("<p>Before.</p>");
		const event = drop([new File(["notes"], "notes.txt", { type: "text/plain" })], 3);

		expect(event.defaultPrevented).toBe(false);
		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["paragraph"]);
	});

	/** Pastes the text as the clipboard's plain text, as jsdom has no clipboard. */
	function paste(text: string) {
		const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { types: ["text/plain"], getData: (type: string) => type === "text/plain" ? text : "" } });
		editor.view.dom.dispatchEvent(event);
		return event;
	}

	it("stores pasted SVG code as an image and syncs it with the worksheet", async () => {
		editor.commands.setContent("<p>Look at the picture.</p>");
		editor.commands.setTextSelection(3);
		const event = paste(`<svg viewBox="0 0 10 10"><circle r="5"/></svg>`);
		await until(() => editor.getJSON().content!.some(block => block.type === "image"), "the image");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(event.defaultPrevented).toBe(true);
		const src = String(editor.getJSON().content![1].attrs!.src);
		expect(src).toMatch(/^\/images\/image-[0-9a-f]{8}\.svg$/);
		expect(server.show("other", src.slice(1))).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="5"/></svg>`);
		expect(editor.getText()).toContain("Look at the picture.");
	});

	it("puts pasted SVG code into a selected placeholder", async () => {
		editor.commands.setContent([{ type: "paragraph" }, { type: "image", attrs: { src: "", alt: "", width: 30 } }]);
		const pos = editor.state.doc.child(0).nodeSize;
		editor.commands.setNodeSelection(pos);
		paste(`<svg><rect width="4" height="4"/></svg>`);
		await until(() => editor.state.doc.nodeAt(pos)!.attrs.src !== "", "the image");

		expect(editor.getJSON().content!.filter(block => block.type === "image")).toHaveLength(1);
		expect(editor.state.doc.nodeAt(pos)!.attrs).toMatchObject({ src: expect.stringMatching(/\.svg$/), width: 30 });
	});

	it("pastes text that only mentions SVG as text", () => {
		editor.commands.setContent("<p></p>");
		paste("An <svg> element draws.");

		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["paragraph"]);
		expect(editor.getText()).toBe("An <svg> element draws.");
	});

	it("adds tasks without points and turns them on in the block tools", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=task]");

		expect(editor.getJSON().content![1].attrs!.points).toBe(0);
		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
		expect(element("block-points").hidden).toBe(false);
		click("#block-points");
		expect(element("block-points").getAttribute("aria-pressed")).toBe("true");
		expect(editor.getJSON().content![1].attrs!.points).toBe(1);
		editor.commands.setNodeSelection(0);
		expect(element("block-points").hidden).toBe(true);
	});

	it("shows the total points of all tasks in the sheet header once turned on, and hides it while no task has points", () => {
		const total = element("points-total");
		const toggle = element("header-points-total");
		editor.commands.setContent([
			{ type: "task", attrs: { points: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "First." }] }] },
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Second." }] }] },
		]);
		expect([total.hidden, toggle.getAttribute("aria-pressed")]).toEqual([true, "false"]);

		toggle.click();
		expect([total.hidden, total.textContent, toggle.getAttribute("aria-pressed")]).toEqual([false, "Total: 1 point", "true"]);

		editor.view.dom.querySelectorAll<HTMLButtonElement>(".task-points-add")[1].click();
		expect(total.textContent).toBe("Total: 2 points");

		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Do it." }] }] }]);
		expect(total.hidden).toBe(true);

		toggle.click();
		expect(localStorage.getItem("blattbauer.pointsTotal")).toBe("");
	});

	it("gives a task a title from the block tools and hides the button once it has one", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=task]");

		expect(element("block-title").hidden).toBe(false);
		click("#block-title");
		expect(editor.state.selection.$from.parent.type.name).toBe("taskTitle");
		expect(element("block-title").hidden).toBe(true);
		click("[data-command=choice]");
		expect(editor.getJSON().content![1].content!.map(block => block.type)).toEqual(["taskTitle", "choice", "paragraph"]);
		editor.commands.setNodeSelection(0);
		expect(element("block-title").hidden).toBe(true);
	});

	it("restarts the numbering at a task from the block tools", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=task]");

		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
		expect(element("block-restart").hidden).toBe(false);
		click("#block-restart");
		expect(element("block-restart").getAttribute("aria-pressed")).toBe("true");
		expect(editor.getJSON().content![1].attrs!.restart).toBe(true);
		editor.commands.setNodeSelection(0);
		expect(element("block-restart").hidden).toBe(true);
	});

	it("sets the difficulty of a task from the block tools and shows it as stars", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=task]");

		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
		expect(element("block-difficulty").hidden).toBe(false);
		expect(element("block-difficulty").getAttribute("aria-pressed")).toBe("false");
		click("#difficulty-menu [data-difficulty='2']");
		expect(editor.getJSON().content![1].attrs!.difficulty).toBe(2);
		expect(element("block-difficulty").getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelector("#difficulty-menu [data-difficulty='2']")!.getAttribute("aria-pressed")).toBe("true");
		expect(editor.view.dom.querySelector<HTMLElement>(".task-difficulty")!.dataset.difficulty).toBe("2");

		click("#difficulty-menu [data-difficulty='0']");
		expect(editor.getJSON().content![1].attrs!.difficulty).toBe(0);
		editor.commands.setNodeSelection(0);
		expect(element("block-difficulty").hidden).toBe(true);
	});

	it("deletes only the subtask, answer or column block the cursor is in, and the whole task from its question", () => {
		const source = ":::::task\nLook.\n\n1. One\n2. Two\n\n- [ ] Yes\n- [ ] No\n\n::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n\nBelow\n:::\n::::\n:::::\n\nAfter.\n";
		const deleteAt = (text: string) => {
			editor.commands.setContent(parseWorksheet(source).content);
			editor.state.doc.descendants((node, pos) => void (node.text === text && editor.commands.setTextSelection(pos + 1)));
			const { title } = element("block-delete");
			click("#block-delete");
			return [title, serializeWorksheet({ meta: {}, content: editor.getJSON() })];
		};

		expect(deleteAt("Two")).toEqual(["Delete subtask", source.replace("\n2. Two", "")]);
		expect(deleteAt("Yes")).toEqual(["Delete answer", source.replace("- [ ] Yes\n", "")]);
		expect(deleteAt("Right")).toEqual(["Delete this block", source.replace("Right\n\n", "")]);
		expect(deleteAt("Look.")).toEqual(["Delete task", "After.\n"]);
	});

	it("shows the block tools of the task the cursor is in and keeps the cursor for typing", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Do it." }] }] }]);
		editor.commands.setTextSelection(4);

		expect(element("block-tools").hidden).toBe(false);
		expect(element("block-points").hidden).toBe(false);
		click("#block-points");
		expect(editor.getJSON().content![0].attrs!.points).toBe(1);
		editor.commands.insertContent("X");
		expect(editor.getJSON().content![0].content![0]).toEqual({ type: "paragraph", content: [{ type: "text", text: "DoX it." }] });
	});

	it("places the block tools in the right margin of the sheet at the top of the block, where they cover no block above", () => {
		editor.commands.setContent([
			{ type: "box", attrs: { border: "line" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Mindeststandard" }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		const sheet = document.querySelector<HTMLElement>(".sheet")!;
		const block = editor.view.nodeDOM(editor.state.doc.child(0).nodeSize) as HTMLElement;
		const stubs: [HTMLElement, DOMRect][] = [[sheet, new DOMRect(50, 20, 800, 1100)], [editor.view.dom, new DOMRect(107, 120, 680, 900)], [block, new DOMRect(107, 300, 300, 40)]];
		for (const [stubbed, rect] of stubs) {
			stubbed.getBoundingClientRect = () => rect;
		}
		try {
			editor.commands.setTextSelection(editor.state.doc.content.size - 2);

			const tools = element("block-tools");
			expect([tools.style.left, tools.style.top]).toEqual([`${107 + 680 - 50 + 6}px`, `${300 - 20}px`]);
		} finally {
			for (const [stubbed] of stubs) {
				delete (stubbed as Partial<HTMLElement>).getBoundingClientRect;
			}
		}
	});

	it("puts a selected block of a task beside the previous one from the block tools", () => {
		editor.commands.setContent([{ type: "task", content: [
			{ type: "paragraph", content: [{ type: "text", text: "Look." }] },
			{ type: "image", attrs: { src: "/images/a.png", alt: "", width: 50 } },
			{ type: "image", attrs: { src: "/images/b.png", alt: "", width: 50 } },
		] }]);
		editor.commands.setNodeSelection(0);
		expect(element("block-beside").hidden).toBe(true);

		editor.commands.setNodeSelection(9);
		expect(element("block-style").hidden).toBe(true);
		expect(element("block-beside").hidden).toBe(false);
		click("#block-beside");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			":::::task\nLook.\n\n::::columns\n:::column\n![](/images/a.png){width=50}\n:::\n\n:::column\n![](/images/b.png){width=50}\n:::\n::::\n:::::\n");
		expect(element("block-beside").hidden).toBe(true);
	});

	it("adds subtasks into the task the cursor is in and outside of tasks as a new task", () => {
		editor.commands.setContent([
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Order the numbers." }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		editor.commands.setTextSelection(20);
		click("[data-command=subtasks]");
		editor.commands.insertContent("-1; 3");
		editor.commands.setTextSelection(editor.state.doc.content.size - 2);
		click("[data-command=subtasks]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			":::task\nOrder the numbers.\n\n1. \\-1; 3\n:::\n\nBelow.\n\n:::task\n1.\n:::\n");
		expect(document.querySelector(".subtask")!.textContent).toBe("-1; 3");
	});

	it("adds a multiple choice below the text of the subtask the cursor is in, and after the subtasks once it has answers", () => {
		editor.commands.setContent(parseWorksheet(":::task\nPick.\n\n1. Pencil\n2. Door\n:::\n").content);
		editor.commands.setTextSelection(editor.state.doc.resolve(12).end());
		click("[data-command=choice]");
		editor.commands.insertContent("15cm");
		click("[data-command=choice]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nPick.\n\n1. Pencil\n   - [ ] 15cm\n2. Door\n\n- [ ] \n:::\n");
	});

	it("sets how many subtasks stand side by side from the tools of the task the cursor is in", () => {
		editor.commands.setContent(parseWorksheet(":::task\nPick.\n\n1. Pencil\n2. Door\n:::\n").content);
		editor.commands.setTextSelection(4);
		expect(element("block-subtask-columns").hidden).toBe(true);

		editor.commands.setTextSelection(12);
		expect(element("block-subtask-columns").hidden).toBe(false);
		click("#subtask-columns-menu [data-columns='2']");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("::::task\nPick.\n\n:::subtasks{columns=2}\n1. Pencil\n2. Door\n:::\n::::\n");
		expect(element("block-subtask-columns").getAttribute("aria-pressed")).toBe("true");
		click("#subtask-columns-menu [data-columns='1']");
		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nPick.\n\n1. Pencil\n2. Door\n:::\n");
	});

	it("adds a timeline after the current block and starts typing at its first date", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=timeline]");
		editor.commands.insertContent("1914");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Before.\n\n:::timeline\n- **1914**\n:::\n");
		expect(document.querySelector(".timeline-text")!.getAttribute("data-placeholder")).toBe("Event");
	});

	it("adds a sticky note after the current block and starts typing in it", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=note]");
		editor.commands.insertContent("Denk an die Einheiten!");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Before.\n\n:::note\nDenk an die Einheiten!\n:::\n");
	});

	it("adds solution steps into the task the cursor is in, and a table into the steps", () => {
		editor.commands.setContent([{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Solve." }] }] }]);
		editor.commands.setTextSelection(3);
		click("[data-command=solution]");
		editor.commands.insertContent("x = 3");
		click("[data-command=table]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toMatch(/^::::task\nSolve\.\n\n:::solution\nx = 3\n\n\| .*\|\n(.*\n){3}:::\n::::\n$/);
	});

	it("adds a point summary after the current block with texts in the language of the page", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=score]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			"Before.\n\n:::score\nPoints: :field out of :total (pass mark: :pass)\n\n:circle[] passed :circle[] not passed Date/initials: :field{fill}\n:::\n");
	});

	it("adds a point summary with texts in the language of the worksheet when it has one, with no noun after a computed number that would need its singular for 1", () => {
		const language = form.elements.namedItem("language") as HTMLSelectElement;
		language.value = "de";
		fire(language, "change");
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=score]");
		language.value = "";
		fire(language, "change");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			"Before.\n\n:::score\nPunkte: :field von :total (bestanden ab :pass)\n\n:circle[] bestanden :circle[] nicht bestanden Datum/Kürzel: :field{fill}\n:::\n");
	});

	it("adds a grading scale after the current block that follows the language of the worksheet when it changes", () => {
		const language = form.elements.namedItem("language") as HTMLSelectElement;
		const caption = () => document.querySelector(".ProseMirror .grading-caption")!.textContent;
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=grades]");
		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Before.\n\n::grades{scale=austria}\n");
		expect(caption()).toBe("Grading scale (total points: 0)");

		language.value = "de";
		fire(language, "change");
		expect(caption()).toBe("Notenschlüssel (Gesamtpunkte: 0)");
		language.value = "";
		fire(language, "change");
		expect(caption()).toBe("Grading scale (total points: 0)");
	});

	it("centers a point summary the cursor is in", () => {
		editor.commands.setContent("<p>Before.</p>");
		editor.commands.setTextSelection(2);
		click("[data-command=score]");
		editor.commands.setTextSelection(12);
		click("[data-text-align=center]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toMatch(/^Before\.\n\n:::score\{align=center\}\n/);
		expect(document.querySelector("[data-text-align=center]")!.getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelector<HTMLElement>(".ProseMirror .score")!.dataset.align).toBe("center");
	});

	it("gives the selected block a background and a pattern from the style menu", () => {
		editor.commands.setContent("<p>Goals</p>");
		editor.commands.setNodeSelection(0);
		click("#style-menu [data-background=blue]");
		click("#style-menu [data-pattern=stripes]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::block{background=blue pattern=stripes}\nGoals\n:::\n");
		expect(document.querySelector("#style-menu [data-pattern=stripes]")!.getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelector("#style-menu [data-pattern='']")!.getAttribute("aria-pressed")).toBe("false");
	});

	it("gives the selected block a speech bubble and an icon from the style menu, but no icon to a task", () => {
		editor.commands.setContent([
			{ type: "paragraph", content: [{ type: "text", text: "Hint" }] },
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "Do it." }] }] },
		]);
		editor.commands.setNodeSelection(0);
		expect(element("style-icons").hidden).toBe(false);
		click("#style-menu [data-border=bubble]");
		click("#style-menu [data-icon=idea]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::block{border=bubble icon=idea}\nHint\n:::\n\n:::task\nDo it.\n:::\n");
		expect(document.querySelector("#style-menu [data-icon=idea]")!.getAttribute("aria-pressed")).toBe("true");
		click("#style-menu [data-icon='']");
		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toMatch(/^:::block\{border=bubble\}\n/);
		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
		expect(element("style-icons").hidden).toBe(true);
	});

	it.each(["style-menu", "size-menu", "color-menu"])("closes the %s with Escape while the editor keeps the focus", id => {
		editor.commands.setContent("<p>Goals</p>");
		editor.commands.setNodeSelection(0);
		element(id).showPopover();
		press(editor.view.dom, "Escape");

		expect(element(id).dataset.popoverOpen).toBeUndefined();
	});

	it("adds a bullet list into the task the cursor is in and after the current block outside of tasks", () => {
		editor.commands.setContent([
			{ type: "task", content: [{ type: "paragraph", content: [{ type: "text", text: "You need:" }] }] },
			{ type: "paragraph", content: [{ type: "text", text: "Below." }] },
		]);
		editor.commands.setTextSelection(5);
		click("[data-command=bullets]");
		editor.commands.insertContent("Ruler");
		editor.commands.setTextSelection(editor.state.doc.content.size - 2);
		click("[data-command=bullets]");
		editor.commands.insertContent("More");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::task\nYou need:\n\n- Ruler\n:::\n\nBelow.\n\n- More\n");
	});

	it("centers the text the cursor is in and shows its alignment", () => {
		editor.commands.setContent("<p>Title page</p>");
		editor.commands.setTextSelection(3);
		click("[data-text-align=center]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(":::block{align=center}\nTitle page\n:::\n");
		expect(document.querySelector("[data-text-align=center]")!.getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelector("[data-text-align=left]")!.getAttribute("aria-pressed")).toBe("false");
	});

	it("adds a table and changes its rows and columns where the cursor is", () => {
		const tools = element("table-tools");
		editor.commands.setContent("<p>Before.</p>");
		expect(tools.hidden).toBe(true);

		click("[data-command=table]");
		expect(tools.hidden).toBe(false);
		editor.commands.insertContent("x");
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		click("[data-table=addRowAfter]");
		click("[data-table=addColumnAfter]");

		expect(markdown()).toBe("Before.\n\n| x |  |  |  |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n|  |  |  |  |\n");
		click("[data-table=deleteRow]");
		click("[data-table=deleteColumn]");
		expect(markdown()).toBe("Before.\n\n:::table{header=none}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");
		editor.commands.setTextSelection(3);
		expect(tools.hidden).toBe(true);
	});

	it("groups the table actions into labeled menus that close after an action", () => {
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		const menus = [...element("table-tools").querySelectorAll("[popovertarget]")].map(button => [button.textContent, button.getAttribute("popovertarget")]);
		expect(menus).toEqual([["Rows", "table-rows-menu"], ["Columns", "table-columns-menu"], ["Table", "table-menu"]]);
		for (const id of ["table-rows-menu", "table-columns-menu", "table-menu"]) {
			for (const item of element(id).querySelectorAll("button")) {
				expect([item.querySelector("svg.icon"), item.textContent]).toEqual([expect.anything(), expect.stringMatching(/\w/)]);
			}
		}

		editor.commands.insertContent("x");
		editor.chain().goToNextCell().goToNextCell().goToNextCell().insertContent("y").run();
		element("table-rows-menu").showPopover();
		click("[data-table=addRowBefore]");
		expect("popoverOpen" in element("table-rows-menu").dataset).toBe(false);
		click("[data-table=addColumnBefore]");
		expect(markdown()).toBe("Before.\n\n|  | x |  |  |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  | y |  |  |\n|  |  |  |  |\n");
		click("[data-table=deleteTable]");
		expect(markdown()).toBe("Before.\n");
	});

	it("adds a row and a column at the end of the hovered table with the + handles", () => {
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		editor.commands.insertContent("x");
		const [addRow, addColumn] = [element("table-add-row"), element("table-add-column")];
		expect([addRow.hidden, addColumn.hidden]).toEqual([true, true]);

		document.querySelector(".ProseMirror td")!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
		expect([addRow.hidden, addColumn.hidden]).toEqual([false, false]);
		click("#table-add-row");
		click("#table-add-column");
		expect(markdown()).toBe("Before.\n\n| x |  |  |  |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n|  |  |  |  |\n");

		document.querySelector<HTMLElement>(".sheet")!.dispatchEvent(new MouseEvent("mouseleave"));
		expect([addRow.hidden, addColumn.hidden]).toEqual([true, true]);
	});

	it.each(["box", "task"])("keeps the handle of a block in a %s while the mouse crosses the padding to it, and shows the handle of the whole elsewhere in the padding", type => {
		const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
		editor.commands.setContent([{ type, attrs: { border: "line" }, content: [paragraph("Sketch."), paragraph("Construct.")] }]);
		const handle = element("block-handle");
		const outer = document.querySelector<HTMLElement>(`.ProseMirror .${type}`)!;
		const second = outer.querySelectorAll("p")[1];
		outer.getBoundingClientRect = () => new DOMRect(100, 300, 500, 80);
		second.getBoundingClientRect = () => new DOMRect(112, 340, 476, 30);
		const move = (target: Element, clientX: number, clientY: number) => {
			target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX, clientY }));
			return handle.style.left;
		};

		const atSecond = move(second, 200, 350);
		expect(move(outer, 108, 350)).toBe(atSecond);
		expect(move(outer, 595, 350)).not.toBe(atSecond);
	});

	it("keeps the handle of a block in a column while the mouse crosses the gap to it, and shows the handle of the columns when coming from outside", () => {
		const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
		editor.commands.setContent([{ type: "task", content: [
			paragraph("Look."),
			{ type: "columns", content: [{ type: "column", content: [paragraph("Left.")] }, { type: "column", content: [paragraph("Right.")] }] },
		] }]);
		const handle = element("block-handle");
		const [outside, , right] = [...document.querySelectorAll<HTMLElement>(".ProseMirror p")];
		const columns = document.querySelector<HTMLElement>(".columns-frame")!;
		const stubs: [HTMLElement, DOMRect][] = [[right, new DOMRect(400, 300, 200, 20)], [columns, new DOMRect(100, 300, 500, 20)]];
		for (const [stubbed, rect] of stubs) {
			stubbed.getBoundingClientRect = () => rect;
		}
		const move = (target: Element) => {
			target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			return handle.style.left;
		};
		try {
			const atRight = move(right);
			expect(move(document.querySelector(".column-handle")!)).toBe(atRight);
			expect(move(document.querySelector(".columns")!)).toBe(atRight);

			move(outside);
			expect(move(document.querySelector(".columns")!)).not.toBe(atRight);
		} finally {
			for (const [stubbed] of stubs) {
				delete (stubbed as Partial<HTMLElement>).getBoundingClientRect;
			}
		}
	});

	it("places the + handles below the table and inside its right edge, clear of the block tools in the right margin", () => {
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		const sheet = document.querySelector<HTMLElement>(".sheet")!;
		const table = document.querySelector<HTMLElement>(".ProseMirror table")!;
		const [addRow, addColumn] = [element("table-add-row"), element("table-add-column")];
		const stubs: [HTMLElement, DOMRect][] = [[sheet, new DOMRect(50, 20, 800, 1100)], [table, new DOMRect(107, 300, 680, 90)]];
		for (const [stubbed, rect] of stubs) {
			stubbed.getBoundingClientRect = () => rect;
		}
		Object.defineProperties(addColumn, { offsetWidth: { value: 24, configurable: true }, offsetHeight: { value: 24, configurable: true } });
		try {
			table.querySelector("td")!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));

			expect([addRow.style.left, addRow.style.top]).toEqual([`${107 - 50}px`, `${390 - 20 + 2}px`]);
			expect([addColumn.style.left, addColumn.style.top]).toEqual([`${787 - 50 - 24}px`, `${300 - 20 + (90 - 24) / 2}px`]);
			const blockToolsLeft = 787 - 50 + 6;
			expect(parseFloat(addColumn.style.left) + 24).toBeLessThan(blockToolsLeft);
		} finally {
			for (const [stubbed] of stubs) {
				delete (stubbed as Partial<HTMLElement>).getBoundingClientRect;
			}
			Reflect.deleteProperty(addColumn, "offsetWidth");
			Reflect.deleteProperty(addColumn, "offsetHeight");
		}
	});

	it("starts a new line in a table cell with Enter and adds answer circles to tick", () => {
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		editor.commands.insertContent("Title");
		press(editor.view.dom, "Enter");
		editor.commands.insertContent("Text");
		click("[data-command=circle]");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe(
			"Before.\n\n| Title<br>Text:circle[] |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		expect(document.querySelectorAll(".ProseMirror th br:not(.ProseMirror-trailingBreak), .ProseMirror th .circle")).toHaveLength(2);
	});

	it("shades every other row of the table the cursor is in and turns it off again", () => {
		const toggle = document.querySelector("[data-table=toggleStripes]")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		expect(toggle.getAttribute("aria-pressed")).toBe("false");

		click("[data-table=toggleStripes]");
		expect(markdown()).toBe("Before.\n\n:::table{striped}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");
		expect(toggle.getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelector(".ProseMirror table")!.hasAttribute("data-striped")).toBe(true);

		click("[data-table=toggleStripes]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		expect(toggle.getAttribute("aria-pressed")).toBe("false");
	});

	it("hides the cell borders and centers the cells vertically in the table the cursor is in", () => {
		const borderless = document.querySelector("[data-table=toggleBorderless]")!;
		const middle = document.querySelector("[data-table=toggleVerticalCenter]")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		expect([borderless.getAttribute("aria-pressed"), middle.getAttribute("aria-pressed")]).toEqual(["false", "false"]);

		click("[data-table=toggleBorderless]");
		click("[data-table=toggleVerticalCenter]");
		expect(markdown()).toBe("Before.\n\n:::table{borderless valign=middle}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");
		expect([borderless.getAttribute("aria-pressed"), middle.getAttribute("aria-pressed")]).toEqual(["true", "true"]);
		const table = document.querySelector(".ProseMirror table")!;
		expect([table.hasAttribute("data-borderless"), table.getAttribute("data-valign")]).toEqual([true, "middle"]);

		click("[data-table=toggleBorderless]");
		click("[data-table=toggleVerticalCenter]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		expect([borderless.getAttribute("aria-pressed"), middle.getAttribute("aria-pressed")]).toEqual(["false", "false"]);
	});

	it("merges the selected cells into one and splits it again", () => {
		const merge = document.querySelector<HTMLButtonElement>("[data-table=mergeCells]")!;
		const split = document.querySelector<HTMLButtonElement>("[data-table=splitCell]")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent(parseWorksheet(":::table{widths=20,30,50}\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n").content);
		const cells: number[] = [];
		editor.state.doc.descendants((node, pos) => {
			if (node.type.name === "tableHeader" || node.type.name === "tableCell") {
				cells.push(pos);
			}
		});
		editor.commands.setTextSelection(cells[0] + 2);
		expect([merge.disabled, split.disabled]).toEqual([true, true]);

		editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[1])));
		expect(merge.disabled).toBe(false);
		click("[data-table=mergeCells]");
		expect(markdown()).toBe(":::table{widths=20,30,50 spans=1:1:2x1}\n| A B |  | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n");
		expect(document.querySelector(".ProseMirror th")!.getAttribute("colspan")).toBe("2");
		expect(split.disabled).toBe(false);

		click("[data-table=splitCell]");
		expect(markdown()).toBe(":::table{widths=20,30,50}\n| A B |  | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n");
	});

	it("merges cells down and across columns of different alignment, keeping the alignment of the first column", () => {
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent(parseWorksheet("| A | B |\n| :---: | ---: |\n| 1 | 2 |\n| 3 | 4 |\n").content);
		const cells: number[] = [];
		editor.state.doc.descendants((node, pos) => {
			if (node.type.name === "tableCell") {
				cells.push(pos);
			}
		});

		editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[3])));
		click("[data-table=mergeCells]");

		expect(markdown()).toBe(":::table{spans=2:1:2x2}\n| A | B |\n| :---: | ---: |\n| 1 2 3 4 |  |\n|  |  |\n:::\n");
	});

	it("marks the cell the cursor is in as an answer, which only the solution shows", () => {
		const answer = document.querySelector("[data-table=toggleAnswerCell]")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		for (let cell = 0; cell < 4; cell++) {
			editor.commands.goToNextCell();
		}
		expect(answer.getAttribute("aria-pressed")).toBe("false");

		click("[data-table=toggleAnswerCell]");
		expect(markdown()).toBe("Before.\n\n:::table{answers=2:2}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");
		expect(answer.getAttribute("aria-pressed")).toBe("true");
		expect(document.querySelectorAll(".ProseMirror td[data-answer]")).toHaveLength(1);

		click("[data-table=toggleAnswerCell]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		expect(answer.getAttribute("aria-pressed")).toBe("false");
	});

	it("aligns the column the cursor is in and gives added rows its alignment", () => {
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		const pressed = () => [...document.querySelectorAll("[data-table-align]")].map(button => button.getAttribute("aria-pressed"));
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		editor.commands.goToNextCell();
		expect(pressed()).toEqual(["true", "false", "false"]);

		click("[data-table-align=center]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | :---: | --- |\n|  |  |  |\n|  |  |  |\n");
		expect(pressed()).toEqual(["false", "true", "false"]);
		expect(document.querySelectorAll("#editor [data-align=center]")).toHaveLength(3);

		click("[data-table=addRowAfter]");
		expect(document.querySelectorAll("#editor [data-align=center]")).toHaveLength(4);
		click("[data-table-align=right]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | ---: | --- |\n|  |  |  |\n|  |  |  |\n|  |  |  |\n");

		click("[data-table-align=left]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n|  |  |  |\n");
		expect(pressed()).toEqual(["true", "false", "false"]);
	});

	it("gives the columns of a table equal widths and the column the cursor is in a width in cm", async () => {
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		editor.commands.goToNextCell();

		click("[data-table=equalColumnWidths]");
		expect(markdown()).toBe("Before.\n\n:::table{widths=33,33,33}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");

		click("[data-table-width]");
		const input = [...document.querySelectorAll<HTMLInputElement>(".value-popover input")].at(-1)!;
		expect(input.value).toBe("5.9");
		input.value = "9,0";
		press(input, "Enter");
		await until(() => markdown().includes("widths=25,50,25"), "the width of the column");
		expect([...document.querySelectorAll<HTMLElement>(".ProseMirror col")].map(col => col.style.width)).toEqual(["25%", "50%", "25%"]);
	});

	it("turns the highlighted first row of a table off and on again", () => {
		const toggle = document.querySelector("[data-table=toggleHeaderRow]")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });
		editor.commands.setContent("<p>Before.</p>");
		click("[data-command=table]");
		expect(toggle.getAttribute("aria-pressed")).toBe("true");

		click("[data-table=toggleHeaderRow]");
		expect(markdown()).toBe("Before.\n\n:::table{header=none}\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n:::\n");
		expect(toggle.getAttribute("aria-pressed")).toBe("false");

		click("[data-table=toggleHeaderRow]");
		expect(markdown()).toBe("Before.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		expect(toggle.getAttribute("aria-pressed")).toBe("true");
	});
});

describe("header and footer", () => {
	const header = element("sheet-header");
	const pageRules = () => [...document.head.querySelectorAll("style")].map(style => style.textContent).join("");

	it("hands the title and subheadline to the header before printing", () => {
		type(element("title"), "Fractions");
		type(element("subtitle"), "Mathematics · Grade 6");

		window.dispatchEvent(new Event("beforeprint"));
		window.dispatchEvent(new Event("afterprint"));

		expect(header.dataset).toMatchObject({ title: "Fractions", subtitle: "Mathematics · Grade 6" });
	});

	it("opens the print settings from the print button and prints from them", () => {
		const menu = element("print-menu");
		const print = vi.spyOn(window, "print").mockImplementation(() => {});
		expect(element("print").getAttribute("popovertarget")).toBe("print-menu");
		expect(menu.querySelector("[name=language], [name=footer]")).toBeNull();
		expect(element("details-panel").querySelectorAll("[name=language], [name=footer]").length).toBe(2);
		menu.showPopover();

		element("print-now").click();

		expect(print).toHaveBeenCalledOnce();
		expect("popoverOpen" in menu.dataset).toBe(false);
		print.mockRestore();
	});

	describe("printed version", () => {
		const menu = element("print-menu");
		const version = (value: string) => menu.querySelector<HTMLInputElement>(`[name=print-version][value=${value}]`)!;
		const sheet = () => document.querySelector<HTMLElement>(".sheet")!;
		/** Prints with the given version chosen and returns what the page looked like while printing. */
		const printAs = (value: string) => {
			let during: { body?: string; sheet?: string; copy?: HTMLElement | null } = {};
			const print = vi.spyOn(window, "print").mockImplementation(() => {
				window.dispatchEvent(new Event("beforeprint"));
				const copy = document.querySelector<HTMLElement>(".print-copy");
				during = { body: document.body.dataset.mode, sheet: sheet().dataset.mode, copy: copy?.cloneNode(true) as HTMLElement | undefined };
				window.dispatchEvent(new Event("afterprint"));
			});
			menu.showPopover();
			version(value).click();
			element("print-now").click();
			print.mockRestore();
			return during;
		};

		it("prints the chosen version and shows the solutions on the sheet again afterwards", () => {
			expect(document.body.dataset.mode).toBe("solution");

			expect(printAs("worksheet").body).toBe("worksheet");
			expect(document.body.dataset.mode).toBe("solution");
			expect(printAs("solution").body).toBe("solution");
		});

		it("prints the version last chosen in the print menu with the browser's own print command", () => {
			version("worksheet").click();

			window.dispatchEvent(new Event("beforeprint"));
			const during = document.body.dataset.mode;
			window.dispatchEvent(new Event("afterprint"));

			expect(during).toBe("worksheet");
			expect(document.body.dataset.mode).toBe("solution");
		});

		it("prints only the tasks up to the chosen difficulty and counts only their points", () => {
			const editor = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
			const task = (difficulty: number, points: number) => ({ type: "task", attrs: { difficulty, points }, content: [{ type: "paragraph", content: [{ type: "text", text: "Do it." }] }] });
			const score = { type: "score", content: [{ type: "scoreLine", content: [{ type: "scoreElement", attrs: { kind: "total" } }] }] };
			const filter = (value: string) => menu.querySelector<HTMLInputElement>(`[name=print-difficulty][value='${value}']`)!;
			const printed = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(".task")].map(element => !element.hasAttribute("data-unprinted"));
			const total = (root: ParentNode) => root.querySelector<HTMLElement>(".score-line .score-element[data-kind=total]")!.dataset.value;
			editor.commands.setContent([task(0, 1), task(1, 2), task(2, 3), task(3, 4), score]);
			let during: { sheet: boolean[]; copy: boolean[]; total?: string; copyTotal?: string } | undefined;
			const print = vi.spyOn(window, "print").mockImplementation(() => {
				window.dispatchEvent(new Event("beforeprint"));
				const copy = document.querySelector<HTMLElement>(".print-copy")!;
				during = { sheet: printed(sheet()), copy: printed(copy), total: total(sheet()), copyTotal: total(copy) };
				window.dispatchEvent(new Event("afterprint"));
			});

			element("print").click();
			expect(element("print-difficulty").hidden).toBe(false);
			expect(filter("3").checked).toBe(true);
			version("both").click();
			filter("1").click();
			element("print-now").click();
			print.mockRestore();

			expect(during).toEqual({ sheet: [true, true, false, false], copy: [true, true, false, false], total: "3", copyTotal: "3" });
			expect([printed(sheet()), total(sheet())]).toEqual([[true, true, true, true], "10"]);
			filter("2").click();
			element("print").click();
			expect(filter("3").checked).toBe(true);
			editor.commands.setContent([task(0, 1)]);
			element("print").click();
			expect(element("print-difficulty").hidden).toBe(true);
			menu.hidePopover();
		});

		it("prints the worksheet and then a copy of it with the solution for both", () => {
			type(element("title"), "Fractions");

			const during = printAs("both");

			expect([during.body, during.sheet, during.copy?.dataset.mode]).toEqual([undefined, "worksheet", "solution"]);
			expect(during.copy!.querySelector<HTMLElement>(".sheet-header")!.dataset.title).toBe("Fractions");
			expect(during.copy!.querySelector("[id]")).toBeNull();
			expect([document.querySelector(".print-copy"), sheet().dataset.mode, document.body.dataset.mode]).toEqual([null, undefined, "solution"]);
		});

		it("repeats the header of each sheet on its own pages, with the solution label only on the solution", () => {
			type(element("title"), "Fractions");

			const during = printAs("both");

			expect([sheet().dataset.page, during.copy!.dataset.page]).toEqual(["sheet-1", "sheet-2"]);
			const rules = pageRules();
			expect(rules).toContain("@page sheet-1 {");
			expect(rules).toContain("@page sheet-2 {");
			const pages = rules.split("@page sheet-2");
			expect(decodeURIComponent(pages[0])).not.toContain(">Solution<");
			expect(decodeURIComponent(pages[1])).toContain(">Solution<");
			expect(decodeURIComponent(pages[1])).toContain(">Fractions<");
		});

		it("prints groups A and B with other numbers in their exercise sets, offered only for sheets with one", () => {
			const editor = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
			const groups = element<HTMLInputElement>("print-groups");
			editor.commands.setContent("<p>No exercises.</p>");
			element("print").click();
			expect(groups.parentElement!.hidden).toBe(true);
			editor.commands.setContent(parseWorksheet("::exercises{kind=add max=100 count=4 columns=2 seed=5}\n").content);
			element("print").click();
			expect(groups.parentElement!.hidden).toBe(false);
			groups.checked = true;
			const questions = (root: ParentNode) => [...root.querySelectorAll(".exercise")].map(exercise => exercise.textContent);
			let during: { modes: (string | undefined)[]; groups: (string | undefined)[]; questions: (string | null)[][]; rules: string } | undefined;
			const print = vi.spyOn(window, "print").mockImplementation(() => {
				window.dispatchEvent(new Event("beforeprint"));
				const sheets = [...document.querySelectorAll<HTMLElement>("main .sheet")];
				during = { modes: sheets.map(sheet => sheet.dataset.mode), groups: sheets.map(sheet => sheet.dataset.group), questions: sheets.map(questions), rules: decodeURIComponent(pageRules()) };
				window.dispatchEvent(new Event("afterprint"));
			});
			version("both").click();
			element("print-now").click();
			print.mockRestore();

			expect(during!.modes).toEqual(["worksheet", "solution", "worksheet", "solution"]);
			expect(during!.groups).toEqual(["Group A", "Group A", "Group B", "Group B"]);
			expect(during!.questions[1]).toEqual(during!.questions[0]);
			expect(during!.questions[3]).toEqual(during!.questions[2]);
			expect(during!.questions[2]).not.toEqual(during!.questions[0]);
			expect(during!.rules).toContain(">Group A · Solution<");
			expect(during!.rules).toContain(">Group B<");
			expect([document.querySelectorAll(".print-copy").length, sheet().dataset.group]).toEqual([0, undefined]);
			groups.checked = false;
			menu.hidePopover();
		});

		it("labels the solution in the printed header in the language of the worksheet", () => {
			const label = header.querySelector(".solution-label")!;
			const language = form.elements.namedItem("language") as HTMLSelectElement;
			window.dispatchEvent(new Event("beforeprint"));
			window.dispatchEvent(new Event("afterprint"));
			expect(label.textContent).toBe("Solution");

			language.value = "de";
			fire(language, "change");
			expect(label.textContent).toBe("Lösung");

			language.value = "";
			fire(language, "change");
			expect(label.textContent).toBe("Solution");
		});
	});

	it("writes the subheadline, the header color and the footer into the front matter and shows them", async () => {
		type(element("subtitle"), "Mathematik · Zahlen · M 7");
		document.querySelector<HTMLButtonElement>("#header-color-menu [data-header-color=blue]")!.click();
		type(form.elements.namedItem("footer") as HTMLInputElement, "Seite {page} / {pages}");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(header.dataset.color).toBe("blue");
		expect(document.querySelector<HTMLElement>(".sheet")!.dataset.headerColor).toBe("blue");
		expect(pageRules()).toContain("content: \"Seite \" counter(page) \" / \" counter(pages);");
		const frontMatter = server.show("other", "Physics/styles.md")!.split("\n---\n")[0].split("\n");
		expect(frontMatter).toEqual(expect.arrayContaining(["subtitle: Mathematik · Zahlen · M 7", "color: blue", "footer: Seite {page} / {pages}"]));
	});

	it("starts a new worksheet with the header color used last", async () => {
		await openLibrary();
		element("library-new").click();
		await answer("Number line");
		await until(() => server.show("other", "number-line.md") !== undefined, "the new worksheet");

		expect(server.show("other", "number-line.md")).toBe("---\ntitle: Number line\ncolor: blue\n---\n\n\n");
		expect(header.dataset.color).toBe("blue");
		expect(pageRules()).not.toContain("@bottom-center");
		expect(element("details-panel").querySelector(".footer-field")!.textContent).toBe("");
		expect(element<HTMLInputElement>("subtitle").value).toBe("");
	});

	it("removes the color of the header", () => {
		document.querySelector<HTMLButtonElement>("#header-color-menu [data-header-color='']")!.click();

		expect(header.dataset.color).toBeUndefined();
		expect(document.querySelector<HTMLElement>(".sheet")!.dataset.headerColor).toBeUndefined();
	});

	it("shows the tools of the header while it is selected, with the chosen color and name line pressed", () => {
		const tools = element("header-tools");
		const pressed = () => [...tools.querySelectorAll("#header-name-line"), ...element("header-color-menu").querySelectorAll("button")]
			.filter(button => button.getAttribute("aria-pressed") === "true").map(button => button.id || button.getAttribute("data-header-color"));
		expect(tools.hidden).toBe(true);

		header.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
		expect([document.activeElement, tools.hidden]).toEqual([element("title"), false]);
		expect(pressed()).toEqual([""]);

		document.querySelector<HTMLButtonElement>("#header-color-menu [data-header-color=green]")!.click();
		element("header-name-line").click();
		expect(pressed()).toEqual(["header-name-line", "green"]);

		element("subtitle").focus();
		expect(tools.hidden).toBe(false);
		element("title").blur();
		element("subtitle").blur();
		expect(tools.hidden).toBe(true);

		document.querySelector<HTMLButtonElement>("#header-color-menu [data-header-color='']")!.click();
		element("header-name-line").click();
	});

	it("gives the sheet the language of the worksheet, so its words are hyphenated by the right rules", async () => {
		const sheet = document.querySelector<HTMLElement>(".sheet")!;
		const language = form.elements.namedItem("language") as HTMLSelectElement;
		language.value = "de";
		fire(language, "change");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(sheet.lang).toBe("de");
		expect(server.show("other", "number-line.md")).toContain("language: de\n");
		language.value = "";
		fire(language, "change");
		expect(sheet.hasAttribute("lang")).toBe(false);
	});

	it("sets the sheet in the font of the worksheet and writes it into the front matter", async () => {
		const sheet = document.querySelector<HTMLElement>(".sheet")!;
		const font = form.elements.namedItem("font") as HTMLSelectElement;
		font.value = "andika";
		fire(font, "change");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(sheet.dataset.font).toBe("andika");
		expect(server.show("other", "number-line.md")).toContain("font: andika\n");
		font.value = "";
		fire(font, "change");
		expect(sheet.dataset.font).toBeUndefined();
	});

	it("shows a name line in the header and prints it, and starts a new worksheet with it when it was used last", async () => {
		const toggle = element("header-name-line");
		toggle.click();
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect([...header.children].map(child => child.id || child.className).slice(0, 2)).toEqual(["title", "name-line"]);
		expect(header.querySelector(".name-line")!.textContent).toBe("Name:");
		expect(server.show("other", "number-line.md")).toContain("nameLine: true\n");
		window.dispatchEvent(new Event("beforeprint"));
		expect(pageRules()).toContain(encodeURIComponent(">Name:<"));
		window.dispatchEvent(new Event("afterprint"));

		await openLibrary();
		element("library-new").click();
		await answer("Ruler");
		await until(() => server.show("other", "ruler.md") !== undefined, "the new worksheet");
		expect(server.show("other", "ruler.md")).toBe("---\ntitle: Ruler\nnameLine: true\n---\n\n\n");
		expect(header.querySelector(".name-line")).not.toBeNull();

		toggle.click();
		expect(header.querySelector(".name-line")).toBeNull();
		expect(localStorage.getItem("blattbauer.nameLine")).toBe("");
	});
});

describe("task from another worksheet", () => {
	it("inserts a copy of a task from another worksheet of the library at the cursor", async () => {
		server.commit("other", "Physics/levers.md", "---\ntitle: Levers\nsubject: Physics\ngrade: 8\n---\n\n:::task{points=3 label=P}\nName the parts.\n\n![](/images/lever.png)\n:::\n");
		await saveAndSync();
		const editor = (document.querySelector("main .ProseMirror") as HTMLElement & { editor: Editor }).editor;
		editor.commands.setContent("<p>Start</p>");
		editor.commands.setTextSelection(1);
		document.querySelector<HTMLButtonElement>(".palette [data-command=taskBank]")!.click();
		await until(() => document.querySelector("dialog.task-bank li") !== null, "the task picker");

		expect(document.querySelector("dialog.task-bank li")!.textContent).toBe("Levers1 taskPhysics · Grade 8");

		document.querySelector<HTMLButtonElement>("dialog.task-bank li button")!.click();
		expect(document.querySelector("dialog.task-bank li")!.textContent).toBe("Name the parts.3 P");

		document.querySelector<HTMLButtonElement>("dialog.task-bank li button")!.click();
		await until(() => editor.getJSON().content!.length > 1, "the inserted task");

		expect(serializeWorksheet({ meta: {}, content: editor.getJSON() })).toBe("Start\n\n:::task{points=3 label=P}\nName the parts.\n\n![](/images/lever.png)\n:::\n");
	});
});

describe("stamp card", () => {
	const tiles = (root: Element) => [...root.querySelectorAll(".stamp-tile")].map(tile => `${tile.querySelector(".stamp-tile-number")!.textContent} ${tile.querySelector(".stamp-tile-title")!.textContent}`);

	it("lists the other worksheets of its folder in the order of the package when its worksheet is opened", async () => {
		server.commit("other", "Stations/_package.md", "---\ntitle: Geometry stations\ncolor: green\norder:\n  - compass.md\n  - coordinates.md\n---\n");
		server.commit("other", "Stations/coordinates.md", "---\ntitle: Coordinates\ndifficulty: 2\n---\n\n:::task\nPlot the points.\n:::\n");
		server.commit("other", "Stations/compass.md", "---\ntitle: Compass work\n---\n\nDraw circles.\n");
		server.commit("other", "Stations/area.md", "---\ntitle: Area\n---\n\nMeasure.\n");
		server.commit("other", "Stations/card.md", "---\ntitle: Card\n---\n\n::stampcard\n");
		await saveAndSync();
		await openLibrary();
		[...document.querySelectorAll<HTMLElement>("#library-list .entry")].find(entry => entry.querySelector("strong")?.textContent === "Card")!.click();
		const card = () => document.querySelector("main .stamp-card")!;
		await until(() => document.querySelector("main .stamp-tile") !== null, "the stamp card");

		expect(tiles(card())).toEqual(["1 Compass work", "2 Coordinates", "3 Area"]);
		expect(card().querySelector<HTMLElement>(".stamp-card-body")!.dataset.color).toBe("green");
		expect(card().querySelector(".stars")!.getAttribute("data-difficulty")).toBe("2");
	});

	it("fills the stamp card of a printed package before printing", async () => {
		await openLibrary();
		[...document.querySelectorAll<HTMLButtonElement>("#library-folders button")].find(button => button.firstChild?.textContent === "Stations")!.click();
		element("package-print-menu").querySelector<HTMLInputElement>("[name=package-version][value=worksheet]")!.click();
		let printed: string[] = [];
		const print = vi.spyOn(window, "print").mockImplementation(() => {
			printed = tiles(element("package-sheets"));
			window.dispatchEvent(new Event("afterprint"));
		});
		element("package-print-now").click();
		await until(() => print.mock.calls.length > 0, "the printout");
		print.mockRestore();

		expect(printed).toEqual(["1 Compass work", "2 Coordinates", "3 Area"]);
	});
});

describe("new storage location", () => {
	it("starts a new, empty storage location with the getting started worksheet as its first commit", async () => {
		if (!element("library").hidden) {
			element("library-close").click();
		}
		const fresh = server.createRepository("fresh");
		const form = element("settings").querySelector("form")!;
		element("open-settings").click();
		element("edit-connection").click();
		(form.elements.namedItem("url") as HTMLInputElement).value = fresh;
		form.requestSubmit(form.querySelector<HTMLButtonElement>("button.primary")!);
		await until(() => server.show("fresh", "first-steps.md") !== undefined, "the getting started worksheet");
		await until(() => element("file-name").textContent === "First Steps", "opening the getting started worksheet");

		expect(server.show("fresh", "first-steps.md")).toBe(gettingStarted("en").markdown);
		expect(document.querySelector("main .ProseMirror")!.textContent).toContain("This worksheet shows you how Blattbauer works");
		expect(element("start").hidden).toBe(true);
	});

	it("lists a new version only once the history shows again, as listing a long history after every save takes long", async () => {
		const menu = element("history-menu");
		const entries = () => document.querySelectorAll("#history .history-auto").length;
		await until(() => !("opening" in document.body.dataset) && status() === "Saved on GitHub" && entries() > 0, "the first version");
		const listed = entries();
		menu.dispatchEvent(Object.assign(new Event("beforetoggle"), { newState: "closed" }));
		(document.querySelector("#editor .ProseMirror") as HTMLElement & { editor: Editor }).editor.commands.setContent("<p>Changed.</p>");
		await until(() => status() === "Saved in this browser", "the save");
		await saveAndSync();

		expect(entries()).toBe(listed);

		menu.dispatchEvent(Object.assign(new Event("beforetoggle"), { newState: "open" }));
		await until(() => entries() === listed + 1, "the new version");
	});
});
