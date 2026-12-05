// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addMissingBrowserApis, fire, loadPage, press } from "./test/page";

loadPage();
addMissingBrowserApis();
const details = await import("./details");
const form = document.getElementById("details") as HTMLFormElement;
const field = <T extends HTMLElement>(name: string) => form.elements.namedItem(name) as unknown as T;
const topicInput = document.getElementById("topic-input") as HTMLInputElement;
const chips = () => [...document.querySelectorAll("#topics button")].map(button => button.textContent);
const changes: string[] = [];

beforeAll(() => details.onDetailChange(key => changes.push(key)));
beforeEach(() => {
	changes.length = 0;
	details.showDetails({}, "");
});

describe("folders", () => {
	it.each([
		["Mathematics/Grade 6", "Mathematics/Grade 6"],
		[" Mathematics / Grade 6/ ", "Mathematics/Grade 6"],
		["Mathematics\\Grade 6", "Mathematics/Grade 6"],
		["../Mathematics/./Grade 6", "Mathematics/Grade 6"],
		["//", ""],
	])("turns %j into %j", (typed, folder) => {
		expect(details.normalizeFolder(typed)).toBe(folder);
	});

	it.each([
		["fractions.md", ""],
		["Mathematics/fractions.md", "Mathematics"],
		["Mathematics/Grade 6/fractions.md", "Mathematics/Grade 6"],
		[undefined, ""],
	])("finds the folder of %j", (file, folder) => {
		expect(details.folderOf(file)).toBe(folder);
	});

	it.each([
		["Mathematik/Klasse 6", { subject: "Mathematik", grade: 6 }],
		["Mathematik/6. Klasse/Brüche", { subject: "Mathematik", grade: 6 }],
		["Mathematics/Grade 10", { subject: "Mathematics", grade: 10 }],
		["Klasse 5/Deutsch", { grade: 5 }],
		["Physik", { subject: "Physik" }],
		["Physik/Mechanik", { subject: "Physik" }],
		["Mathematik/Klasse 14", { subject: "Mathematik" }],
		["", {}],
	])("reads the subject and grade of %j", (folder, named) => {
		expect(details.detailsOfFolder(folder)).toEqual(named);
	});

	it("reports a changed folder in its normalized form", () => {
		field<HTMLInputElement>("folder").value = "Physics / Grade 8 ";
		fire(field("folder"), "change");

		expect(changes).toEqual(["folder"]);
		expect(details.detailFolder()).toBe("Physics/Grade 8");
	});
});

describe("details", () => {
	const meta = { title: "Fractions", grade: 6, difficulty: 2, topics: ["Fractions", "Addition"], description: "Before the test." };

	it("shows the details of a worksheet", () => {
		details.showDetails(meta, "Mathematics");

		expect(field<HTMLInputElement>("folder").value).toBe("Mathematics");
		expect(field<HTMLSelectElement>("grade").value).toBe("6");
		expect((form.elements.namedItem("difficulty") as RadioNodeList).value).toBe("2");
		expect(chips()).toEqual(["Fractions ×", "Addition ×"]);
		expect(field<HTMLTextAreaElement>("description").value).toBe("Before the test.");
	});

	it("writes changed details into the front matter with their types", () => {
		const written: Record<string, unknown> = { title: "Fractions" };
		field<HTMLSelectElement>("grade").value = "7";
		fire(field("grade"), "change");
		form.querySelector<HTMLInputElement>("input[name=difficulty][value='3']")!.click();
		field<HTMLTextAreaElement>("description").value = "  Homework.  ";
		fire(field("description"), "input");
		for (const key of ["grade", "difficulty", "description"] as const) {
			details.applyDetail(written, key);
		}

		expect(changes).toEqual(["grade", "difficulty", "description"]);
		expect(written).toEqual({ title: "Fractions", grade: 7, difficulty: 3, description: "Homework." });
	});

	it("removes details that were cleared, so the file stays short", () => {
		const written: Record<string, unknown> = { ...meta };
		details.showDetails(written, "");
		field<HTMLSelectElement>("grade").value = "";
		form.querySelector<HTMLInputElement>("input[name=difficulty][value='']")!.click();
		field<HTMLTextAreaElement>("description").value = " ";
		for (const button of document.querySelectorAll<HTMLButtonElement>("#topics button")) {
			button.click();
		}
		for (const key of ["grade", "difficulty", "topics", "description"] as const) {
			details.applyDetail(written, key);
		}

		expect(written).toEqual({ title: "Fractions" });
	});

	it("shows, writes and removes the language of the worksheet, also one the panel does not offer", () => {
		const written: Record<string, unknown> = { language: "fr" };
		details.showDetails(written, "");
		expect(field<HTMLSelectElement>("language").value).toBe("fr");

		field<HTMLSelectElement>("language").value = "de";
		fire(field("language"), "change");
		details.applyDetail(written, "language");
		expect(changes).toEqual(["language"]);
		expect(written).toEqual({ language: "de" });

		field<HTMLSelectElement>("language").value = "";
		details.applyDetail(written, "language");
		expect(written).toEqual({});
	});

	it("keeps a value the panel cannot show when another detail changes", () => {
		const written: Record<string, unknown> = { grade: "5-6", difficulty: "tricky" };
		details.showDetails(written, "");
		field<HTMLTextAreaElement>("description").value = "Revision";
		details.applyDetail(written, "description");

		expect(field<HTMLSelectElement>("grade").value).toBe("5-6");
		expect(written).toEqual({ grade: "5-6", difficulty: "tricky", description: "Revision" });
	});
});

describe("print details", () => {
	const color = () => form.elements.namedItem("color") as RadioNodeList;

	it("shows the header color and the footer of a worksheet", () => {
		details.showDetails({ color: "blue", footer: "Page {page} of {pages}" }, "");

		expect(color().value).toBe("blue");
		expect(field<HTMLInputElement>("footer").value).toBe("Page {page} of {pages}");
	});

	it("writes a chosen header color and a typed footer and removes them when cleared", () => {
		const meta: Record<string, unknown> = {};
		document.querySelector<HTMLInputElement>("input[name=color][value=green]")!.click();
		field<HTMLInputElement>("footer").value = " {page} / {pages} ";
		fire(field("footer"), "input");
		details.applyDetail(meta, "color");
		details.applyDetail(meta, "footer");

		expect(changes).toEqual(["color", "footer"]);
		expect(meta).toEqual({ color: "green", footer: "{page} / {pages}" });

		document.querySelector<HTMLInputElement>("input[name=color][value='']")!.click();
		field<HTMLInputElement>("footer").value = "";
		details.applyDetail(meta, "color");
		details.applyDetail(meta, "footer");
		expect(meta).toEqual({});
	});

	it("shows, writes and removes the name line and sums it up in the closed section", () => {
		const toggle = field<HTMLInputElement>("nameLine");
		const summary = () => form.querySelector("details[data-section=printout] .summary")!.textContent;
		details.showDetails({ nameLine: true }, "");
		expect([toggle.checked, summary()]).toEqual([true, "Name line"]);

		const meta: Record<string, unknown> = { nameLine: true };
		toggle.click();
		details.applyDetail(meta, "nameLine");
		expect([changes, meta, summary()]).toEqual([["nameLine"], {}, ""]);

		toggle.click();
		details.applyDetail(meta, "nameLine");
		expect(meta).toEqual({ nameLine: true });
	});
});

describe("topics", () => {
	it("adds a topic with Enter or a comma and ignores the same topic in other spelling", () => {
		const written: Record<string, unknown> = {};
		for (const [topic, key] of [["Fractions", "Enter"], ["Addition", ","], ["fractions", "Enter"], ["  ", "Enter"]]) {
			topicInput.value = topic;
			expect(press(topicInput, key).defaultPrevented).toBe(true);
		}
		details.applyDetail(written, "topics");

		expect(chips()).toEqual(["Fractions ×", "Addition ×"]);
		expect(topicInput.value).toBe("");
		expect(changes).toEqual(["topics", "topics"]);
		expect(written).toEqual({ topics: ["Fractions", "Addition"] });
	});

	it("adds a topic picked from the suggestions", () => {
		details.setSuggestions([], ["Fractions"]);
		topicInput.value = "Fractions";
		fire(topicInput, "change");

		expect(chips()).toEqual(["Fractions ×"]);
	});

	it("removes a topic with its button", () => {
		details.showDetails({ topics: ["Fractions", "Addition"] }, "");
		document.querySelector<HTMLButtonElement>("#topics button")!.click();

		expect(chips()).toEqual(["Addition ×"]);
		expect(changes).toEqual(["topics"]);
	});

	it("reads a single topic written as text", () => {
		details.showDetails({ topics: "Fractions" }, "");

		expect(chips()).toEqual(["Fractions ×"]);
	});
});

it("offers the topics in use as suggestions", () => {
	details.setSuggestions([], ["Fractions"]);

	expect([...document.querySelectorAll<HTMLOptionElement>("#topic-suggestions option")].map(option => option.value)).toEqual(["Fractions"]);
});

describe("folder menu", () => {
	const menu = document.getElementById("folder-menu")!;
	const search = document.getElementById("folder-search") as HTMLInputElement;
	const newName = document.getElementById("folder-new-name") as HTMLInputElement;
	const shown = () => [...document.querySelectorAll<HTMLButtonElement>("#folder-list button")].map(button => button.textContent);
	const folderButton = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("#folder-list button")].find(button => button.textContent === name)!;

	function open() {
		menu.showPopover();
		menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
	}

	beforeEach(() => {
		details.setSuggestions(["Physics", "Mathematics-old", "Mathematics/Grade 6", "Mathematics"], []);
		details.showDetails({}, "Mathematics/Grade 6");
	});

	it("shows the folders as a tree with the worksheet's folder marked", () => {
		open();

		expect(document.getElementById("folder-name")!.textContent).toBe("Mathematics / Grade 6");
		expect(shown()).toEqual(["Without folder", "Mathematics", "Grade 6", "Mathematics-old", "Physics"]);
		expect(folderButton("Grade 6").style.getPropertyValue("--depth")).toBe("1");
		expect(folderButton("Grade 6").getAttribute("aria-current")).toBe("true");
		expect(document.activeElement).toBe(search);
	});

	it("moves the worksheet to the chosen folder and closes", () => {
		open();
		folderButton("Without folder").click();

		expect(changes).toEqual(["folder"]);
		expect(details.detailFolder()).toBe("");
		expect(document.getElementById("folder-name")!.textContent).toBe("Without folder");
		expect("popoverOpen" in menu.dataset).toBe(false);
	});

	it("shows the full path of the folders that match the search", () => {
		open();
		search.value = "grade";
		fire(search, "input");

		expect(shown()).toEqual(["Mathematics / Grade 6"]);
	});

	it("moves the worksheet into a new folder, starting from its folder", () => {
		open();
		document.getElementById("folder-new")!.click();

		expect(newName.hidden).toBe(false);
		expect(newName.value).toBe("Mathematics/Grade 6/");
		expect(document.activeElement).toBe(newName);
		newName.value = "Mathematics / Grade 7 /";
		expect(press(newName, "Enter").defaultPrevented).toBe(true);
		expect(changes).toEqual(["folder"]);
		expect(details.detailFolder()).toBe("Mathematics/Grade 7");
	});

	it("walks through the menu with the arrow keys", () => {
		open();
		press(search, "ArrowDown");
		expect(document.activeElement).toBe(folderButton("Without folder"));
		press(document.activeElement!, "ArrowDown");
		press(document.activeElement!, "ArrowUp");
		press(document.activeElement!, "ArrowUp");
		expect(document.activeElement).toBe(search);
	});
});
