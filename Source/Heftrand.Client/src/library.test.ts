// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fire, loadPage, press } from "./test/page";

loadPage();
const { entryOf, hideLibrary, isLibraryOpen, showLibrary, updateLibrary } = await import("./library");
type Entry = ReturnType<typeof entryOf>;

const entries: Entry[] = [
	entryOf("Mathematics/Grade 6/fractions.md", { title: "Adding fractions", grade: 6, difficulty: 2, topics: ["Fractions", "Addition"], description: "Before the test." }),
	entryOf("Mathematics/Grade 7/percentages.md", { title: "Percentages quiz", grade: 7, difficulty: 3, topics: ["Percentages"] }),
	entryOf("Physics/forces.md", { title: "Forces", grade: 8, difficulty: 1, topics: ["Mechanics"], description: "Introduction to forces." }),
	entryOf("loose.md", {}),
];
const search = document.getElementById("library-search") as HTMLInputElement;
const titles = () => [...document.querySelectorAll("#library-list strong")].map(title => title.textContent);
const button = (selector: string, text: string) => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)].find(button => button.firstChild?.textContent === text)!;
const filter = (text: string) => button(".filter-group", text).click();
const folder = (text: string) => button("#library-folders", text).click();
const actions = { open: vi.fn(), create: vi.fn(), copy: vi.fn(), delete: vi.fn() };
const newButton = document.getElementById("library-new") as HTMLButtonElement;

beforeEach(() => {
	hideLibrary();
	for (const pressed of document.querySelectorAll<HTMLButtonElement>(".filter-group [aria-pressed=true]")) {
		pressed.click();
	}
	search.value = "";
	showLibrary(entries, "Physics/forces.md", actions);
	document.querySelector<HTMLButtonElement>("#library-folders button")!.click();
	vi.clearAllMocks();
});

describe("entries", () => {
	it("falls back to the file name for a worksheet without a title", () => {
		expect(entries[3]).toEqual({ file: "loose.md", folder: "", title: "loose", subject: "", grade: "", difficulty: "", topics: [], description: "" });
	});

	it("reads a single topic written as text", () => {
		expect(entryOf("a.md", { topics: "Fractions" }).topics).toEqual(["Fractions"]);
	});
});

describe("library", () => {
	it("lists all worksheets by title and marks the open one", () => {
		expect(titles()).toEqual(["Adding fractions", "Forces", "loose", "Percentages quiz"]);
		expect(document.querySelector("#library-list .active strong")!.textContent).toBe("Forces");
		expect(document.querySelector("#library-list .entry-meta")!.textContent).toBe("Grade 6 · Medium · Fractions, Addition · Mathematics/Grade 6");
	});

	it("offers only the grades and topics in use", () => {
		const groups = [...document.querySelectorAll(".filter-group")].map(group => [...group.querySelectorAll("button")].map(button => button.textContent));

		expect(groups).toEqual([["6", "7", "8"], ["Easy", "Medium", "Hard"], ["Addition", "Fractions", "Mechanics", "Percentages"]]);
	});

	it("widens the result with values of one filter and narrows it with another filter", () => {
		filter("6");
		filter("8");
		expect(titles()).toEqual(["Adding fractions", "Forces"]);

		filter("Easy");
		expect(titles()).toEqual(["Forces"]);
	});

	it("shows the worksheets of a folder and its subfolders", () => {
		folder("Mathematics");
		expect(titles()).toEqual(["Adding fractions", "Percentages quiz"]);

		folder("Grade 7");
		expect(titles()).toEqual(["Percentages quiz"]);
	});

	it("counts the worksheets of each folder", () => {
		const counts = [...document.querySelectorAll("#library-folders button")].map(button => [button.firstChild!.textContent, button.lastChild!.textContent]);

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
		filter("Percentages");
		updateLibrary(entries.filter(entry => !entry.topics.includes("Percentages")), undefined);

		expect(titles()).toEqual(["Adding fractions", "Forces", "loose"]);
	});

	it("opens a worksheet and closes", () => {
		document.querySelector<HTMLButtonElement>("#library-list button")!.click();

		expect(actions.open).toHaveBeenCalledWith("Mathematics/Grade 6/fractions.md");
		expect(isLibraryOpen()).toBe(false);
	});

	it("copies a worksheet with the button beside it and closes", () => {
		const forces = [...document.querySelectorAll("#library-list li")].find(item => item.textContent?.startsWith("Forces"))!;
		forces.querySelector<HTMLButtonElement>(".entry-copy")!.click();

		expect(actions.copy).toHaveBeenCalledWith("Physics/forces.md");
		expect(actions.open).not.toHaveBeenCalled();
		expect(isLibraryOpen()).toBe(false);
	});

	it("offers a copy and a delete button for every worksheet", () => {
		expect(document.querySelectorAll("#library-list .entry-copy")).toHaveLength(entries.length);
		expect(document.querySelectorAll("#library-list .entry-delete")).toHaveLength(entries.length);
	});

	it("deletes a worksheet with the button beside it and stays open", () => {
		const forces = [...document.querySelectorAll("#library-list li")].find(item => item.textContent?.startsWith("Forces"))!;
		forces.querySelector<HTMLButtonElement>(".entry-delete")!.click();

		expect(actions.delete).toHaveBeenCalledWith("Physics/forces.md");
		expect(actions.open).not.toHaveBeenCalled();
		expect(isLibraryOpen()).toBe(true);
	});

	it("creates a new worksheet at the top when all worksheets are shown", () => {
		expect(newButton.textContent).toBe("New worksheet");

		newButton.click();

		expect(actions.create).toHaveBeenCalledWith("");
		expect(isLibraryOpen()).toBe(false);
	});

	it("creates a new worksheet in the selected folder", () => {
		folder("Mathematics");
		folder("Grade 7");

		expect(newButton.textContent).toBe("New in Grade 7");
		expect(newButton.title).toBe("Create a worksheet in Mathematics/Grade 7");

		newButton.click();

		expect(actions.create).toHaveBeenCalledWith("Mathematics/Grade 7");
	});

	it("closes with Escape", () => {
		press(search, "Escape");

		expect(isLibraryOpen()).toBe(false);
	});
});

it("asks to create the first worksheet in an empty library", () => {
	showLibrary([], undefined, actions);

	expect(isLibraryOpen()).toBe(true);
	expect((document.getElementById("library-list") as HTMLElement).dataset.empty).toBe("No worksheets yet. Create one with New.");
	hideLibrary();
	updateLibrary(entries, undefined);
	expect(titles()).toEqual([]);
});
