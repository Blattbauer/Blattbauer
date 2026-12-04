// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fire, loadPage, press } from "./test/page";

loadPage();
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
		form.querySelector<HTMLInputElement>("input[name=color][value=green]")!.click();
		field<HTMLInputElement>("footer").value = " {page} / {pages} ";
		fire(field("footer"), "input");
		details.applyDetail(meta, "color");
		details.applyDetail(meta, "footer");

		expect(changes).toEqual(["color", "footer"]);
		expect(meta).toEqual({ color: "green", footer: "{page} / {pages}" });

		form.querySelector<HTMLInputElement>("input[name=color][value='']")!.click();
		field<HTMLInputElement>("footer").value = "";
		details.applyDetail(meta, "color");
		details.applyDetail(meta, "footer");
		expect(meta).toEqual({});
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

it("offers the folders and topics in use as suggestions", () => {
	details.setSuggestions(["Mathematics", "Physics"], ["Fractions"]);

	const options = (id: string) => [...document.querySelectorAll<HTMLOptionElement>(`#${id} option`)].map(option => option.value);
	expect(options("folder-suggestions")).toEqual(["Mathematics", "Physics"]);
	expect(options("topic-suggestions")).toEqual(["Fractions"]);
});
