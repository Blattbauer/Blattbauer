// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Entry } from "./library";
import { firstLine, matchesTask, pickTask, tasksIn } from "./task-bank";
import { addMissingBrowserApis, fire, loadPage } from "./test/page";

loadPage();
addMissingBrowserApis();

const entry = (title: string, subject: string, grade: string, topic: string): Entry => ({ file: `${subject}/${title}.md`, folder: subject, title, subject, grade, difficulty: "", topics: [topic], description: "", color: "" });
const levers = entry("Levers", "Physics", "8", "Mechanics");
const fractions = entry("Fractions", "Mathematics", "6", "Fractions");
const leverTasks = tasksIn(levers, [
	"---\ntitle: Levers\n---\n",
	"Read first.\n",
	":::task{restart points=4 label=P}\nName the **parts** of the lever.\n\n![](/images/lever-1a2b3c4d.png){width=50}\n\n1. The [[fulcrum]] holds it.\n2. The arm.\n:::\n",
	"::::columns\n:::task\nDraw a lever.\n:::\n\nBeside it.\n::::\n",
].join("\n"));
const all = [...leverTasks, ...tasksIn(fractions, ":::task{points=2}\nAdd 1/2 and 1/4.\n:::\n")];
const filter = { query: "", subject: "", grade: "", topic: "" };
const dialog = () => document.querySelector<HTMLDialogElement>("dialog.task-bank");
const shown = () => [...dialog()!.querySelectorAll("li")].map(item => [...item.querySelectorAll("span, small")].map(part => part.textContent));

describe("tasks of other worksheets", () => {
	it("finds the tasks of a worksheet, also inside columns, and previews each by its first line", () => {
		expect(leverTasks.map(({ task }) => firstLine(task))).toEqual(["Name the parts of the lever.", "Draw a lever."]);
		expect(leverTasks.every(({ entry }) => entry === levers)).toBe(true);
	});

	it("previews a task with a title by its title", () => {
		const [{ task }] = tasksIn(levers, ":::task{title=\"Koordinaten ablesen\"}\nRead the points.\n:::\n");

		expect(firstLine(task)).toBe("Koordinaten ablesen");
	});

	it("filters by text in the task or the worksheet title and by subject, grade and topic of the worksheet", () => {
		const titles = (change: Partial<typeof filter>) => all.filter(task => matchesTask(task, { ...filter, ...change })).map(({ task }) => firstLine(task));

		expect(titles({ query: "HOLDS" })).toEqual(["Name the parts of the lever."]);
		expect(titles({ query: "fractions" })).toEqual(["Add 1/2 and 1/4."]);
		expect(titles({ subject: "Physics" })).toHaveLength(2);
		expect(titles({ grade: "6" })).toEqual(["Add 1/2 and 1/4."]);
		expect(titles({ topic: "Mechanics", query: "draw" })).toEqual(["Draw a lever."]);
	});
});

describe("task picker", () => {
	it("lists the worksheets first, narrows them with the filters and shows the tasks of the chosen one", () => {
		void pickTask(all);
		const [subject, grade, topic] = dialog()!.querySelectorAll("select");
		const back = dialog()!.querySelector<HTMLButtonElement>(".task-bank-back")!;

		expect(dialog()!.open).toBe(true);
		expect(back.hidden).toBe(true);
		expect(shown()).toEqual([
			["Levers", "2 tasks", "Physics · Grade 8"],
			["Fractions", "1 task", "Mathematics · Grade 6"],
		]);
		expect([...topic.options].map(option => option.value)).toEqual(["", "Fractions", "Mechanics"]);

		grade.value = "8";
		fire(grade, "change");
		subject.value = "Mathematics";
		fire(subject, "change");
		expect(shown()).toEqual([]);
		expect(dialog()!.querySelector("ul")!.dataset.empty).toBe("No worksheet matches these filters.");

		subject.value = "";
		fire(subject, "change");
		dialog()!.querySelector<HTMLButtonElement>("li button")!.click();
		expect(shown()).toEqual([["Name the parts of the lever.", "4 P", ""], ["Draw a lever.", ""]]);
		expect(back.hidden).toBe(false);
		expect(dialog()!.querySelector<HTMLElement>(".task-bank-filters")!.hidden).toBe(true);

		back.click();
		expect(shown()).toHaveLength(1);
		dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));
	});

	it("finds tasks across all worksheets with the search and resolves with a copy of the chosen task", async () => {
		const picked = pickTask(all);
		const search = dialog()!.querySelector("input")!;
		search.value = "a";
		fire(search, "input");
		expect(shown()).toEqual([
			["Name the parts of the lever.", "4 P", "Levers · Physics · Grade 8"],
			["Draw a lever.", "Levers · Physics · Grade 8"],
			["Add 1/2 and 1/4.", "2", "Fractions · Mathematics · Grade 6"],
		]);

		search.value = "parts";
		fire(search, "input");
		dialog()!.querySelector<HTMLButtonElement>("li button")!.click();
		const task = await picked;

		expect(dialog()).toBeNull();
		expect(task).toEqual({ ...leverTasks[0].task, attrs: { ...leverTasks[0].task.attrs, restart: false } });
		expect(task!.attrs).toMatchObject({ points: 4, label: "P" });
		expect(task!.content!.map(block => block.type)).toEqual(["paragraph", "image", "subtasks"]);
		expect(JSON.stringify(task)).toContain("\"answer\":\"fulcrum\"");
		task!.content!.pop();
		expect(leverTasks[0].task.content).toHaveLength(3);
	});

	it("resolves with nothing on Escape and says when no other worksheet has tasks", async () => {
		const picked = pickTask([]);

		expect(dialog()!.querySelector("ul")!.dataset.empty).toBe("No other worksheet has tasks yet.");
		expect([...dialog()!.querySelectorAll("select")].every(select => select.hidden)).toBe(true);

		dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));

		await expect(picked).resolves.toBeNull();
		expect(dialog()).toBeNull();
	});
});
