// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { generateExercises } from "./exercise-generator";
import { showGroup } from "./exercises";
import { extensions } from "./extensions";

addMissingBrowserApis();

describe("exercise set block", () => {
	let editor: Editor | undefined;
	afterEach(() => editor?.destroy());
	const load = (source: string) => {
		editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
		return editor.view.dom.querySelector<HTMLElement>(".exercises")!;
	};
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const questions = (root: HTMLElement) => [...root.querySelectorAll(".exercise")].map(exercise => exercise.firstChild!.textContent);
	const field = (label: string) => [...editor!.view.dom.querySelectorAll<HTMLElement>(".exercises-field")].find(wrapper => wrapper.querySelector(".exercises-label")!.textContent === label);
	const segment = (label: string, value: string) => field(label)!.querySelector<HTMLButtonElement>(`button[data-value="${value}"]`)!;
	const input = (label: string) => field(label)!.querySelector("input")!;
	const change = (element: HTMLInputElement, value: string) => {
		element.value = value;
		element.dispatchEvent(new Event("change"));
	};
	const picker = () => editor!.view.dom.querySelector<HTMLElement>(".exercises-picker")!;
	const openPicker = () => editor!.view.dom.querySelector<HTMLButtonElement>(".exercises-kind")!.click();

	it("shows the exercises in columns with their answers for the solution and keeps them through the editor", () => {
		const source = ":::task\nCalculate.\n\n::exercises{kind=multiply tables=3,7 count=6 columns=2 seed=99}\n:::\n";
		const block = load(source);
		const grid = block.querySelector<HTMLElement>(".exercises-grid")!;
		const expected = generateExercises({ kind: "multiply", tables: "3,7", count: 6, columns: 2, seed: 99 });

		expect(grid.style.getPropertyValue("--columns")).toBe("2");
		expect(questions(block)).toEqual(expected.map(exercise => exercise.question.replace("×", "")));
		expect([...block.querySelectorAll(".exercise-answer")].map(answer => answer.textContent)).toEqual(expected.map(exercise => exercise.answer));
		expect(grid.querySelectorAll(".exercise-sign[data-sign=times]")).toHaveLength(6);
		expect(markdown()).toBe(source);
	});

	it("rolls new numbers and mixes, changes and counts the basic operations with its tools", () => {
		const block = load("::exercises{kind=add max=100 count=12 columns=3 seed=1}\n");
		const before = questions(block);

		block.querySelector<HTMLButtonElement>(".exercises-reroll")!.click();
		expect(questions(block)).not.toEqual(before);
		const seed = /seed=(\d+)/.exec(markdown())![1];

		segment("Operations", "subtract").click();
		expect(markdown()).toBe(`::exercises{kind=add,subtract max=100 count=12 columns=3 seed=${seed}}\n`);

		segment("Operations", "divide").click();
		segment("Operations", "add").click();
		segment("Operations", "subtract").click();
		change(input("Count"), "8");
		segment("Columns", "6").click();
		change(input("Tables"), "4, 6");

		expect(markdown()).toBe(`::exercises{kind=divide tables=4,6 count=8 columns=6 seed=${seed}}\n`);
		expect(field("Number range up to")).toBeUndefined();
		expect(questions(block)).toHaveLength(8);
		expect(segment("Operations", "divide").getAttribute("aria-pressed")).toBe("true");
	});

	it("chooses another kind by group or by search and starts it from its own settings", () => {
		load("::exercises{kind=add max=50 gap=first count=8 columns=3 seed=1}\n");

		openPicker();
		expect(picker().hidden).toBe(false);
		expect([...picker().querySelectorAll("h3")].map(heading => heading.textContent)).toEqual(["Basic arithmetic", "Numbers", "Fractions", "Decimals and percent", "Integers and terms", "Algebra"]);
		picker().querySelector<HTMLButtonElement>(".exercises-choice[data-kind=fractions]")!.click();

		expect(picker().hidden).toBe(true);
		expect(markdown()).toBe("::exercises{kind=fractions max=10 count=8 columns=3 seed=1}\n");
		change(input("Largest denominator"), "1");
		expect(markdown()).toBe("::exercises{kind=fractions max=2 count=8 columns=3 seed=1}\n");

		openPicker();
		const search = picker().querySelector<HTMLInputElement>("input")!;
		search.value = "prozent";
		search.dispatchEvent(new Event("input"));
		expect([...picker().querySelectorAll(".exercises-choice")].map(choice => (choice as HTMLElement).dataset.kind)).toEqual(["percent"]);
		search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

		expect(markdown()).toBe("::exercises{kind=percent max=200 count=8 columns=3 seed=1}\n");
		segment("Find", "base").click();
		expect(markdown()).toBe("::exercises{kind=percent max=200 find=base count=8 columns=3 seed=1}\n");
	});

	it("sets decimal places and the gap with its buttons and drops them where they do not apply", () => {
		const block = load("::exercises{kind=add max=100 count=4 columns=3 seed=1}\n");

		segment("Decimal places", "1").click();
		segment("Missing", "first").click();

		expect(markdown()).toBe("::exercises{kind=add max=100 decimals=1 gap=first count=4 columns=3 seed=1}\n");
		expect(segment("Missing", "first").getAttribute("aria-pressed")).toBe("true");
		expect(block.querySelector(".exercise")!.firstElementChild!.textContent).toBe("");
		expect(block.querySelector(".exercise")!.children[1].className).toBe("exercise-answer");
		expect(block.querySelectorAll(".exercise-sign[data-sign=decimal]").length).toBeGreaterThan(0);

		segment("Operations", "multiply").click();
		expect(markdown()).toBe("::exercises{kind=add,multiply max=100 tables=1,2,3,4,5,6,7,8,9,10 gap=first count=4 columns=3 seed=1}\n");
		expect(field("Decimal places")).toBeUndefined();
	});

	it("lays out a pattern down the columns with its own row of settings", () => {
		const block = load("::exercises{kind=add max=100 count=6 columns=2 seed=1}\n");

		segment("Order", "pattern").click();
		segment("Changes", "second").click();
		change(input("Step"), "5");

		expect(markdown()).toBe("::exercises{kind=add max=100 order=pattern change=second step=5 count=6 columns=2 seed=1}\n");
		expect(block.querySelector<HTMLElement>(".exercises-grid")!.dataset.flow).toBe("column");
		expect(field("Carrying")).toBeUndefined();
		segment("Operations", "subtract").click();
		expect(field("Order")).toBeUndefined();
		expect(block.querySelector<HTMLElement>(".exercises-grid")!.dataset.flow).toBe("row");
	});

	it("draws a circle for comparing and a gap above the denominator for expanding", () => {
		const compare = load("::exercises{kind=compare max=100 count=3 columns=3 seed=1}\n");
		expect(compare.querySelectorAll(".exercise-answer.exercise-circle")).toHaveLength(3);

		const expand = load("::exercises{kind=reduce max=12 mode=expand count=3 columns=3 seed=1}\n");
		const stacked = expand.querySelector(".exercise-fraction")!;
		expect(stacked.firstElementChild!.className).toBe("exercise-answer");
		expect(Number(stacked.lastElementChild!.textContent)).toBeGreaterThan(1);
	});

	it("shows group B of a printed copy with other numbers from the same settings", () => {
		const block = load("::exercises{kind=add max=100 count=12 columns=3 seed=1}\n");
		const copy = block.cloneNode(true) as HTMLElement;

		showGroup(copy, "B");

		expect(questions(copy)).toHaveLength(12);
		expect(questions(copy)).not.toEqual(questions(block));
		showGroup(copy, "A");
		expect(questions(copy)).toEqual(questions(block));
	});
});
