// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { extensions } from "./extensions";
import { type StampCardContent, type StampCardSheet, setStampCardFile, setStampCardSource, stampCardsLoaded, stampGroups } from "./stamp-card";

addMissingBrowserApis();

const sheets: StampCardSheet[] = [
	{ title: "Coordinates", difficulty: 1, tasks: [{ title: "Plot the points.", difficulty: 0 }, { title: "Read the points.", difficulty: 2 }] },
	{ title: "Compass work", difficulty: 0, tasks: [] },
	{ title: "Congruence", difficulty: 3, tasks: [{ title: "Find the congruent triangles.", difficulty: 0 }] },
];

describe("stamp card tiles", () => {
	it("numbers a tile per worksheet by its place, and a tile per task by the place of its worksheet and its own", () => {
		expect(stampGroups(sheets, "sheet")).toEqual([{ title: "", tiles: [
			{ number: "1", title: "Coordinates", difficulty: 1 },
			{ number: "2", title: "Compass work", difficulty: 0 },
			{ number: "3", title: "Congruence", difficulty: 3 },
		] }]);
		expect(stampGroups(sheets, "task")).toEqual([
			{ title: "Coordinates", tiles: [{ number: "1.1", title: "Plot the points.", difficulty: 0 }, { number: "1.2", title: "Read the points.", difficulty: 2 }] },
			{ title: "Congruence", tiles: [{ number: "3.1", title: "Find the congruent triangles.", difficulty: 0 }] },
		]);
		expect([stampGroups([], "sheet"), stampGroups([sheets[1]], "task")]).toEqual([[], []]);
	});
});

describe("stamp card block", () => {
	let editor: Editor | undefined;
	const asked: string[] = [];
	afterEach(() => {
		editor?.destroy();
		asked.length = 0;
	});
	const content = (more: Partial<StampCardContent> = {}): StampCardContent => ({ color: "green", sheets, ...more });
	const load = async (source: string, file: string | undefined = "Geometry/card.md", collected = content()) => {
		setStampCardSource(async from => {
			asked.push(from);
			return collected;
		});
		editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content, onBeforeCreate: ({ editor }) => setStampCardFile(editor, file) });
		await stampCardsLoaded(editor.view.dom);
		return editor.view.dom.querySelector<HTMLElement>(".stamp-card")!;
	};
	const tiles = (card: HTMLElement) => [...card.querySelectorAll(".stamp-tile")].map(tile => [
		tile.querySelector(".stamp-tile-title")!.textContent,
		tile.querySelector(".stamp-tile-number")!.textContent,
		tile.querySelector<HTMLElement>(".stars")?.dataset.difficulty,
	]);
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });

	it("shows a tile per worksheet of the folder in the color of the package", async () => {
		const card = await load("::stampcard\n");

		expect(asked).toEqual(["Geometry/card.md"]);
		expect(card.querySelector<HTMLElement>(".stamp-card-body")!.dataset.color).toBe("green");
		expect(card.querySelector<HTMLElement>(".stamp-card-groups")!.style.getPropertyValue("--columns")).toBe("3");
		expect(tiles(card)).toEqual([["Coordinates", "1", "1"], ["Compass work", "2", undefined], ["Congruence", "3", "3"]]);
		expect(card.querySelector<HTMLElement>(".stamp-card-hint")!.hidden).toBe(true);
	});

	it("shows a tile per task with the title of its worksheet above each group", async () => {
		const card = await load("::stampcard{per=task columns=2}\n");

		expect([...card.querySelectorAll(".stamp-card-group-title")].map(title => title.textContent)).toEqual(["Coordinates", "Congruence"]);
		expect(tiles(card)).toEqual([["Plot the points.", "1.1", undefined], ["Read the points.", "1.2", "2"], ["Find the congruent triangles.", "3.1", undefined]]);
		expect(card.querySelector<HTMLElement>(".stamp-card-groups")!.style.getPropertyValue("--columns")).toBe("2");
	});

	it("changes between a field per worksheet and per task and the number of columns with its tools", async () => {
		const card = await load("::stampcard\n");
		const button = (text: string) => [...card.querySelectorAll<HTMLButtonElement>(".stamp-card-tools button")].find(button => button.textContent === text)!;

		expect(button("One field per worksheet").getAttribute("aria-pressed")).toBe("true");
		button("One field per task").click();
		button("4").click();

		expect(markdown()).toBe("::stampcard{per=task columns=4}\n");
		expect(tiles(card).map(([, number]) => number)).toEqual(["1.1", "1.2", "3.1"]);
		expect([button("One field per task"), button("4"), button("3")].map(pressed => pressed.getAttribute("aria-pressed"))).toEqual(["true", "true", "false"]);
		button("One field per worksheet").click();
		button("3").click();
		expect(markdown()).toBe("::stampcard\n");
	});

	it("hints that there is nothing to stamp yet when the folder has no other worksheets or they have no tasks", async () => {
		const empty = await load("::stampcard\n", "card.md", content({ color: "", sheets: [] }));

		expect(empty.querySelector(".stamp-card-hint")!.textContent).toBe("There are no other worksheets in this folder yet.");
		expect(empty.querySelector<HTMLElement>(".stamp-card-hint")!.hidden).toBe(false);
		expect(empty.querySelector<HTMLElement>(".stamp-card-body")!.dataset.color).toBeUndefined();
		editor!.destroy();

		const noTasks = await load("::stampcard{per=task}\n", "Geometry/card.md", content({ sheets: [sheets[1]] }));
		expect(noTasks.querySelector(".stamp-card-hint")!.textContent).toBe("The other worksheets of this folder have no tasks yet.");
		expect(noTasks.querySelectorAll(".stamp-tile")).toHaveLength(0);
	});

	it("collects the worksheets again for another file and shows only the last of overlapping reads", async () => {
		const card = await load("::stampcard\n");
		let finish: (content: StampCardContent) => void = () => undefined;
		setStampCardSource(from => {
			asked.push(from);
			return from === "Slow/card.md" ? new Promise(resolve => finish = resolve) : Promise.resolve(content({ color: "blue", sheets: [sheets[2]] }));
		});

		setStampCardFile(editor!, "Slow/card.md");
		setStampCardFile(editor!, "Algebra/card.md");
		await stampCardsLoaded(card);
		finish(content());
		await new Promise(resolve => setTimeout(resolve));

		expect(asked).toEqual(["Geometry/card.md", "Slow/card.md", "Algebra/card.md"]);
		expect(card.querySelector<HTMLElement>(".stamp-card-body")!.dataset.color).toBe("blue");
		expect(tiles(card)).toEqual([["Congruence", "1", "3"]]);
	});

	it("hides its tools on a read-only sheet", async () => {
		setStampCardSource(async () => content());
		editor = new Editor({ element: document.createElement("div"), extensions, editable: false, content: parseWorksheet("::stampcard\n").content });

		expect(editor.view.dom.querySelector<HTMLElement>(".stamp-card-tools")!.hidden).toBe(true);
	});
});
