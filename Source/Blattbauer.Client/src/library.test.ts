// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMissingBrowserApis, fire, loadPage, press } from "./test/page";

loadPage();
addMissingBrowserApis();
const { entryOf, hideLibrary, isLibraryOpen, showLibrary, updateLibrary } = await import("./library");
const { setSuggestions } = await import("./details");
type Entry = ReturnType<typeof entryOf>;

const entries: Entry[] = [
	entryOf("Mathematics/Grade 6/fractions.md", { title: "Adding fractions", grade: 6, difficulty: 2, topics: ["Fractions", "Addition"], description: "Before the test.", color: "green" }, new Date(2026, 10, 3)),
	entryOf("Mathematics/Grade 7/percentages.md", { title: "Percentages quiz", grade: 7, difficulty: 3, topics: ["Percentages"] }, new Date(2026, 10, 1)),
	entryOf("Physics/forces.md", { title: "Forces", grade: 8, difficulty: 1, topics: ["Mechanics"], description: "Introduction to forces." }, new Date(2026, 10, 2)),
	entryOf("loose.md", {}),
];
const search = document.getElementById("library-search") as HTMLInputElement;
const sort = document.getElementById("library-sort") as HTMLSelectElement;
const reset = document.getElementById("library-reset") as HTMLButtonElement;
const titles = () => [...document.querySelectorAll("#library-list strong")].map(title => title.textContent);
const groups = () => [...document.querySelectorAll("#library-list .library-group")].map(group => group.textContent);
const option = (facet: string, text: string) => [...document.querySelectorAll<HTMLLabelElement>(`#library-${facet}-menu label`)].find(label => label.querySelector("span")!.textContent === text)!;
const filter = (facet: string, text: string) => option(facet, text).querySelector("input")!.click();
const folder = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("#library-folders button")].find(button => button.firstChild?.textContent === text)!.click();
const sortBy = (value: string) => {
	sort.value = value;
	fire(sort, "change");
};
const removePreview = vi.fn();
const actions = { open: vi.fn(), create: vi.fn(), createFolder: vi.fn(async (_parent: string): Promise<string | undefined> => undefined), rename: vi.fn(), move: vi.fn(), copy: vi.fn(), delete: vi.fn(), deleted: vi.fn(async () => [] as (Entry & { version: string })[]), restore: vi.fn(), savePackage: vi.fn(), print: vi.fn(), preview: vi.fn(async (_file: string, _box: HTMLElement) => removePreview) };
const newButton = () => document.getElementById("library-new") as HTMLButtonElement;

beforeEach(() => {
	hideLibrary();
	reset.click();
	search.value = "";
	sort.value = "changed";
	showLibrary(entries, "Physics/forces.md", actions);
	document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
	vi.clearAllMocks();
});

describe("entries", () => {
	it("falls back to the file name for a worksheet without a title", () => {
		expect(entries[3]).toEqual({ file: "loose.md", folder: "", title: "loose", subject: "", grade: "", difficulty: "", topics: [], description: "", color: "" });
	});

	it("reads a single topic written as text", () => {
		expect(entryOf("a.md", { topics: "Fractions" }).topics).toEqual(["Fractions"]);
	});
});

describe("library", () => {
	const row = (title: string) => [...document.querySelectorAll("#library-list li")].find(item => item.querySelector("strong")?.textContent === title)!;
	const text = (title: string, selector: string) => row(title).querySelector(selector)!.textContent;

	it("lists the worksheets under their folders and marks the open one", () => {
		expect(groups()).toEqual(["Without folder1", "Mathematics / Grade 61", "Mathematics / Grade 71", "Physics1"]);
		expect(titles()).toEqual(["loose", "Adding fractions", "Percentages quiz", "Forces"]);
		expect(document.querySelector("#library-list .active strong")!.textContent).toBe("Forces");
		expect(text("Forces", ".entry-open")).toBe("Open");
	});

	it("shows grade, difficulty, topics, header color and last change of a worksheet", () => {
		expect(text("Adding fractions", ".entry-grade")).toBe("Grade 6");
		expect(text("Adding fractions", ".entry-difficulty")).toBe("Medium");
		expect([...row("Adding fractions").querySelectorAll(".entry-topic")].map(topic => topic.textContent)).toEqual(["Fractions", "Addition"]);
		expect(row("Adding fractions").querySelector<HTMLElement>(".entry-color")!.dataset.color).toBe("green");
		expect(row("Adding fractions").querySelector<HTMLElement>(".entry-changed")!.title).toContain("2026");
		expect(text("loose", ".entry-changed")).toBe("");
	});

	it("hides the grade, difficulty and topics columns when no listed worksheet has a value for them", () => {
		const list = document.getElementById("library-list")!;
		expect([...list.classList]).toEqual(["library-list"]);

		search.value = "loose";
		fire(search, "input");

		expect([...list.classList]).toEqual(["library-list", "without-grade", "without-difficulty", "without-topics"]);
	});

	it("shows a column when one listed worksheet has a value for it", () => {
		const list = document.getElementById("library-list")!;
		updateLibrary([entryOf("a.md", { title: "A" }), entryOf("b.md", { title: "B", difficulty: 2 })], undefined);

		expect(list.classList.contains("without-difficulty")).toBe(false);
		expect(list.classList.contains("without-grade")).toBe(true);
		expect(list.classList.contains("without-topics")).toBe(true);
	});

	it("sorts by the last change with new worksheets first, or by title", () => {
		updateLibrary([entryOf("b.md", { title: "B" }, new Date(2026, 0, 2)), entryOf("a.md", { title: "A" }, new Date(2026, 0, 3)), entryOf("c.md", { title: "C" })], undefined);
		expect(groups()).toEqual([]);
		expect(titles()).toEqual(["C", "A", "B"]);

		sortBy("title");

		expect(titles()).toEqual(["A", "B", "C"]);
	});

	it("offers only the grades and topics in use and counts their worksheets", () => {
		const options = (facet: string) => [...document.querySelectorAll(`#library-${facet}-menu label`)].map(label => label.textContent);

		expect(options("grade")).toEqual(["61", "71", "81"]);
		expect(options("difficulty")).toEqual(["Easy1", "Medium1", "Hard1"]);
		expect(options("topic")).toEqual(["Addition1", "Fractions1", "Mechanics1", "Percentages1"]);
	});

	it("widens the result with values of one filter, narrows it with another and resets them", () => {
		const label = (facet: string) => document.getElementById(`library-${facet}`)!.textContent;
		expect(reset.hidden).toBe(true);

		filter("grade", "6");
		filter("grade", "8");
		expect(titles()).toEqual(["Adding fractions", "Forces"]);
		expect(label("grade")).toBe("Grade: 2");

		filter("difficulty", "Easy");
		expect(titles()).toEqual(["Forces"]);
		expect(label("difficulty")).toBe("Difficulty: Easy");

		reset.click();
		expect(titles()).toHaveLength(4);
		expect(label("grade")).toBe("Grade");
		expect(reset.hidden).toBe(true);
	});

	it("shows only the worksheets directly in a folder, and explains a folder without worksheets of its own", () => {
		folder("Mathematics");
		expect(titles()).toEqual([]);
		expect((document.getElementById("library-list") as HTMLElement).dataset.empty).toBe("No worksheets directly in this folder. Choose a subfolder or create one below.");
		expect(document.getElementById("package-print")!.hidden).toBe(true);

		folder("Grade 7");
		expect(titles()).toEqual(["Percentages quiz"]);
		expect(document.getElementById("package-print")!.hidden).toBe(false);
		expect(groups()).toEqual([]);
	});

	it("counts the worksheets of each folder", () => {
		const counts = [...document.querySelectorAll("#library-folders button:not(.library-new-folder, #library-trash)")].map(button => [button.firstChild!.textContent, button.lastChild!.textContent]);

		expect(counts).toEqual([["All worksheets", "4"], ["Mathematics", "2"], ["Grade 6", "1"], ["Grade 7", "1"], ["Physics", "1"]]);
	});

	it.each([["forces", ["Forces"]], ["BEFORE THE TEST", ["Adding fractions"]], ["percentages", ["Percentages quiz"]], ["physics/", ["Forces"]]])(
		"searches titles, descriptions, topics and paths for %j",
		(query, expected) => {
			search.value = query;
			fire(search, "input");

			expect(titles()).toEqual(expected);
		});

	it("explains an empty result", () => {
		search.value = "nothing like this";
		fire(search, "input");

		expect(titles()).toEqual([]);
		expect((document.getElementById("library-list") as HTMLElement).dataset.empty).toBe("No worksheet matches these filters.");
	});

	it("forgets a filter value that no worksheet has anymore", () => {
		filter("topic", "Percentages");
		updateLibrary(entries.filter(entry => !entry.topics.includes("Percentages")), undefined);

		expect(titles()).toEqual(["loose", "Adding fractions", "Forces"]);
	});

	it("opens a worksheet and closes", () => {
		row("Adding fractions").querySelector<HTMLButtonElement>(".entry")!.click();

		expect(actions.open).toHaveBeenCalledWith("Mathematics/Grade 6/fractions.md");
		expect(isLibraryOpen()).toBe(false);
	});

	it("shows the description under the title, or the topics without one", () => {
		expect(text("Forces", ".entry-description")).toBe("Introduction to forces.");
		expect(text("Percentages quiz", ".entry-description")).toBe("Percentages");
		expect(row("loose").querySelector(".entry-description")).toBeNull();
	});

	describe("menu of a worksheet", () => {
		const menu = document.getElementById("library-entry-menu")!;
		const choose = (title: string, action: string) => {
			row(title).querySelector<HTMLButtonElement>(".entry-more")!.click();
			menu.querySelector<HTMLButtonElement>(`[data-action=${action}]`)!.click();
		};

		it("opens under the button of every worksheet", () => {
			expect(document.querySelectorAll("#library-list .entry-more")).toHaveLength(entries.length);

			row("Forces").querySelector<HTMLButtonElement>(".entry-more")!.click();

			expect("popoverOpen" in menu.dataset).toBe(true);
			expect(document.getElementById(menu.dataset.anchor!)).toBe(row("Forces").querySelector(".entry-more"));
			expect(actions.open).not.toHaveBeenCalled();
		});

		it("renames a worksheet and stays open", () => {
			choose("Forces", "rename");

			expect(actions.rename).toHaveBeenCalledWith("Physics/forces.md");
			expect("popoverOpen" in menu.dataset).toBe(false);
			expect(isLibraryOpen()).toBe(true);
		});

		it("moves a worksheet into the folder chosen in the folder menu", async () => {
			const folderMenu = document.getElementById("folder-menu")!;
			setSuggestions(["Mathematics", "Physics"], []);
			choose("Forces", "move");

			expect("popoverOpen" in folderMenu.dataset).toBe(true);
			folderMenu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
			expect(folderMenu.querySelector<HTMLButtonElement>("[aria-current=true]")!.dataset.folder).toBe("Physics");
			folderMenu.querySelector<HTMLButtonElement>("[data-folder='']")!.click();

			await vi.waitFor(() => expect(actions.move).toHaveBeenCalledWith("Physics/forces.md", ""));
			expect(isLibraryOpen()).toBe(true);
		});

		it("moves nothing when the folder menu closes without a choice", async () => {
			const folderMenu = document.getElementById("folder-menu")!;
			choose("Forces", "move");
			folderMenu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "closed" }));
			await new Promise(resolve => setTimeout(resolve));

			expect(actions.move).not.toHaveBeenCalled();
		});

		it("copies a worksheet and stays open behind the name prompt", () => {
			choose("Forces", "copy");

			expect(actions.copy).toHaveBeenCalledWith("Physics/forces.md");
			expect(actions.open).not.toHaveBeenCalled();
			expect(isLibraryOpen()).toBe(true);
		});

		it("deletes a worksheet and stays open", () => {
			choose("Forces", "delete");

			expect(actions.delete).toHaveBeenCalledWith("Physics/forces.md");
			expect(actions.open).not.toHaveBeenCalled();
			expect(isLibraryOpen()).toBe(true);
		});
	});

	it("creates a new worksheet at the top when all worksheets are shown", () => {
		expect(newButton().textContent).toBe("New worksheet");

		newButton().click();

		expect(actions.create).toHaveBeenCalledWith("");
		expect(isLibraryOpen()).toBe(true);
	});

	it("creates a new worksheet in the selected folder", () => {
		folder("Mathematics");
		folder("Grade 7");

		expect(newButton().textContent).toBe("New worksheet");
		expect(newButton().title).toBe("Create a worksheet in Mathematics/Grade 7");

		newButton().click();

		expect(actions.create).toHaveBeenCalledWith("Mathematics/Grade 7");
	});

	it("creates a folder in the selected folder and selects it", async () => {
		folder("Mathematics");
		const button = document.querySelector<HTMLButtonElement>(".library-new-folder")!;
		expect(button.title).toBe("Create a folder in Mathematics");
		actions.createFolder.mockImplementationOnce(async parent => {
			updateLibrary(entries, undefined, new Map([[`${parent}/Geometry`, { title: "", description: "", language: "", color: "", footer: "", order: [] }]]));
			return `${parent}/Geometry`;
		});

		button.click();
		await vi.waitFor(() => expect(document.querySelector("#library-folders .active")!.textContent).toBe("Geometry0"));

		expect(actions.createFolder).toHaveBeenCalledWith("Mathematics");
		expect(newButton().title).toBe("Create a worksheet in Mathematics/Geometry");
	});

	it("closes with Escape", () => {
		press(search, "Escape");

		expect(isLibraryOpen()).toBe(false);
	});
});

describe("package of a folder", () => {
	const library = document.getElementById("library")!;
	const packageTitle = document.getElementById("package-title") as HTMLInputElement;
	const description = document.getElementById("package-description") as HTMLTextAreaElement;
	const row = (title: string) => [...document.querySelectorAll<HTMLLIElement>("#library-list li")].find(item => item.querySelector("strong")?.textContent === title)!;
	const drag = (from: string, to: string, clientY: number) => {
		const source = row(from);
		source.dispatchEvent(new Event("dragstart"));
		row(to).dispatchEvent(new MouseEvent("dragover", { clientY, cancelable: true }));
		row(to).dispatchEvent(new Event("drop", { cancelable: true }));
		source.dispatchEvent(new Event("dragend"));
	};
	const pack = { title: "Bruchrechnen", description: "Für die 6. Klasse.", language: "", color: "", footer: "", order: ["test.md", "gone.md", "adding.md"] };

	beforeEach(() => {
		updateLibrary([
			entryOf("Fractions/adding.md", { title: "Adding" }),
			entryOf("Fractions/test.md", { title: "Test" }),
			entryOf("Fractions/basics.md", { title: "Basics" }),
			entryOf("Fractions/More/extra.md", { title: "Extra" }),
		], undefined, new Map([["Fractions", pack]]));
		folder("Fractions");
	});

	it("lists the worksheets of the folder in the order of the package, with the others last", () => {
		expect(titles()).toEqual(["Test", "Adding", "Basics"]);
		expect(document.querySelectorAll("#library-list .entry-grip")).toHaveLength(3);
	});

	it("shows the title and the description of the package in place of the search and the filters", () => {
		expect(library.dataset.view).toBe("package");
		expect(document.getElementById("library-package")!.hidden).toBe(false);
		expect([packageTitle.value, packageTitle.placeholder, description.value]).toEqual(["Bruchrechnen", "Fractions", "Für die 6. Klasse."]);

		folder("All worksheets");

		expect(library.dataset.view).toBe("all");
		expect(document.getElementById("library-package")!.hidden).toBe(true);
	});

	it("saves a changed title and description", () => {
		packageTitle.value = " Brüche ";
		fire(packageTitle, "change");
		description.value = "Neu.";
		fire(description, "change");

		expect(actions.savePackage).toHaveBeenLastCalledWith("Fractions", { ...pack, title: "Brüche", description: "Neu." });
	});

	it("moves a dragged worksheet before or after the one it is dropped on", () => {
		drag("Basics", "Test", 0);
		expect(titles()).toEqual(["Basics", "Test", "Adding"]);
		expect(actions.savePackage).toHaveBeenLastCalledWith("Fractions", { ...pack, order: ["basics.md", "test.md", "adding.md"] });

		drag("Basics", "Adding", 1);
		expect(titles()).toEqual(["Test", "Adding", "Basics"]);
		expect(actions.savePackage).toHaveBeenCalledTimes(2);
	});

	it("saves the language and the color of the cover page and the footer with the folder, outside the print menu", () => {
		const settings = document.getElementById("library-package")!;
		const footer = document.getElementById("package-footer") as HTMLInputElement;
		const language = document.getElementById("package-language") as HTMLSelectElement;
		footer.value = "Blatt {worksheet}";
		fire(footer, "change");
		language.value = "en";
		fire(language, "change");
		settings.querySelector<HTMLInputElement>("[name=package-color][value=green]")!.click();

		expect(actions.savePackage).toHaveBeenLastCalledWith("Fractions", { ...pack, footer: "Blatt {worksheet}", language: "en", color: "green" });
		expect([settings.contains(footer), settings.contains(language), settings.contains(settings.querySelector(".footer-field"))]).toEqual([true, true, true]);
	});

	it("prints the worksheets of the package in their order as the chosen version", () => {
		const menu = document.getElementById("package-print-menu")!;
		document.getElementById("package-print")!.click();
		menu.querySelector<HTMLInputElement>("[name=package-version][value=both]")!.click();

		document.getElementById("package-print-now")!.click();

		expect(actions.print).toHaveBeenCalledWith("Fractions", ["Fractions/test.md", "Fractions/adding.md", "Fractions/basics.md"], "both");
		expect("popoverOpen" in menu.dataset).toBe(false);
	});

	it("offers printing only when the folder has worksheets of its own", () => {
		const print = document.getElementById("package-print") as HTMLButtonElement;
		expect(print.disabled).toBe(false);

		updateLibrary([entryOf("Units/Length/metre.md", {})], undefined);
		folder("Units");

		expect(print.disabled).toBe(true);
	});

	it("leaves the worksheets of unchecked topics out of the printout until another folder is chosen", () => {
		updateLibrary([
			entryOf("Fractions/adding.md", { title: "Adding", topics: ["Addition"] }),
			entryOf("Fractions/test.md", { title: "Test", topics: ["Addition", "Test"] }),
			entryOf("Fractions/basics.md", { title: "Basics", topics: "Basics" }),
		], undefined, new Map([["Fractions", pack]]));
		const print = document.getElementById("package-print") as HTMLButtonElement;
		const topic = (name: string) => [...document.querySelectorAll<HTMLLabelElement>("#package-topic-list label")].find(label => label.textContent === name)!.querySelector("input")!;
		const excluded = () => [...document.querySelectorAll("#library-list li.excluded strong")].map(title => title.textContent);
		expect([...document.querySelectorAll("#package-topic-list label")].map(label => label.textContent)).toEqual(["Addition", "Basics", "Test"]);
		expect(document.getElementById("package-print-menu")!.contains(document.getElementById("package-topic-list"))).toBe(true);

		topic("Test").click();
		expect(excluded()).toEqual(["Test"]);
		document.getElementById("package-print-now")!.click();
		expect(actions.print).toHaveBeenLastCalledWith("Fractions", ["Fractions/adding.md", "Fractions/basics.md"], expect.any(String));

		topic("Addition").click();
		topic("Basics").click();
		expect(excluded()).toEqual(["Test", "Adding", "Basics"]);
		expect(print.disabled).toBe(true);

		folder("All worksheets");
		folder("Fractions");
		expect([excluded(), topic("Test").checked, print.disabled]).toEqual([[], true, false]);
	});

	it("previews each worksheet of the package in its row and removes the previews when the rows change", async () => {
		const settled = () => new Promise(resolve => setTimeout(resolve));
		await settled();
		removePreview.mockClear();
		expect(actions.preview.mock.calls.map(([file, box]) => [file, box.closest("li")!.querySelector("strong")!.textContent])).toEqual([
			["Fractions/test.md", "Test"],
			["Fractions/adding.md", "Adding"],
			["Fractions/basics.md", "Basics"],
		]);

		folder("All worksheets");
		await settled();

		expect([removePreview.mock.calls.length, document.querySelectorAll(".entry-preview").length]).toEqual([3, 0]);
	});

	it("hides the topics when no worksheet of the package has one", () => {
		expect(document.getElementById("package-topics")!.hidden).toBe(true);
	});

	it("keeps the order when a worksheet is dropped on itself", () => {
		drag("Test", "Test", 1);

		expect(actions.savePackage).not.toHaveBeenCalled();
		expect(document.querySelector("#library-list .drop-before, #library-list .drop-after")).toBeNull();
	});
});

describe("trash", () => {
	const deleted = [{ ...entryOf("Physics/levers.md", { title: "Levers", description: "Simple machines." }, new Date(2026, 10, 4)), version: "abc" }, { ...entryOf("loose.md", {}, new Date(2026, 10, 2)), version: "def" }];
	const settled = () => new Promise(resolve => setTimeout(resolve));
	const trashActions = { ...actions, deleted: vi.fn(async () => deleted), restore: vi.fn() };

	beforeEach(async () => {
		showLibrary(entries, undefined, trashActions);
		document.getElementById("library-trash")!.click();
		await settled();
	});

	it("lists the deleted worksheets with their folder and when they were deleted, below the folders", () => {
		const folders = document.getElementById("library-folders")!;

		expect(folders.lastElementChild!.id).toBe("library-trash");
		expect(folders.lastElementChild!.classList.contains("active")).toBe(true);
		expect(document.getElementById("library")!.dataset.view).toBe("trash");
		expect(titles()).toEqual(["Levers", "loose"]);
		expect([...document.querySelectorAll("#library-list .entry-description")].map(folder => folder.textContent)).toEqual(["Physics", "Without folder"]);
		expect(document.querySelector<HTMLElement>("#library-list .entry-changed[title]")!.title).toContain("2026");
		expect(document.getElementById("library-new")).toBeNull();
	});

	it("only shows a deleted worksheet and restores it, but never opens it", () => {
		const row = document.querySelector("#library-list li:has(.entry)")!;
		(row.querySelector(".entry") as HTMLElement).click();

		expect(trashActions.open).not.toHaveBeenCalled();
		expect(row.querySelector(".entry-more")).toBeNull();
		expect(trashActions.preview).toHaveBeenCalledWith("Physics/levers.md", expect.any(HTMLElement), "abc");

		row.querySelector<HTMLButtonElement>(".entry-restore")!.click();

		expect(trashActions.restore).toHaveBeenCalledWith(deleted[0]);
		expect(row.querySelector<HTMLButtonElement>(".entry-restore")!.disabled).toBe(true);
	});

	it("reads the deleted worksheets again when the library changes, such as after restoring one", async () => {
		trashActions.deleted.mockResolvedValueOnce([deleted[1]]);
		updateLibrary(entries, undefined);
		await settled();

		expect(titles()).toEqual(["loose"]);
	});

	it("tells when the trash is empty and goes back to the worksheets from a folder", async () => {
		trashActions.deleted.mockResolvedValueOnce([]);
		updateLibrary(entries, undefined);
		await settled();

		expect(titles()).toEqual([]);
		expect(document.getElementById("library-list")!.dataset.empty).toBe("The trash is empty.");

		folder("All worksheets");

		expect(document.getElementById("library")!.dataset.view).toBe("all");
		expect(document.getElementById("library-trash")!.classList.contains("active")).toBe(false);
		expect(titles()).toEqual(["loose", "Adding fractions", "Percentages quiz", "Forces"]);
	});
});

it("asks to create the first worksheet in an empty library", () => {
	showLibrary([], undefined, actions);

	expect(isLibraryOpen()).toBe(true);
	expect((document.getElementById("library-list") as HTMLElement).dataset.empty).toBe("No worksheets yet. Create one below.");
	hideLibrary();
	updateLibrary(entries, undefined);
	expect(titles()).toEqual([]);
});
