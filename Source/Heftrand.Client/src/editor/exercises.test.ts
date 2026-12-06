// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { type ExerciseSettings, gapMark, generateExercises, groupSeed, seededRandom, showGroup } from "./exercises";
import { extensions } from "./extensions";

addMissingBrowserApis();

const settings = (kind: string, more: Partial<ExerciseSettings> = {}): ExerciseSettings => ({ kind, count: 40, columns: 3, seed: 1234, max: 20, tables: "3,7", ...more });
const numbers = (text: string) => text.replace(/−/g, "-").match(/\d+/g)!.map(Number);

describe("exercise generator", () => {
	it("gives the same numbers for the same seed and other numbers for another one", () => {
		const [first, second] = [seededRandom(5), seededRandom(5)];
		expect([first(), first()]).toEqual([second(), second()]);
		expect(generateExercises(settings("add"))).toEqual(generateExercises(settings("add")));
		expect(generateExercises(settings("add"))).not.toEqual(generateExercises(settings("add", { seed: 1235 })));
		expect(generateExercises(settings("add", { count: 7 }))).toHaveLength(7);
	});

	it("keeps sums and differences in the number range with whole positive results", () => {
		for (const { question, answer } of generateExercises(settings("add"))) {
			const [a, b] = numbers(question);
			expect(a + b).toBe(Number(answer));
			expect(Number(answer)).toBeLessThanOrEqual(20);
		}
		for (const { question, answer } of generateExercises(settings("subtract"))) {
			const [a, b] = numbers(question);
			expect(a - b).toBe(Number(answer));
			expect([a <= 20, Number(answer) > 0]).toEqual([true, true]);
		}
	});

	it("takes products and divisions without remainder from the chosen tables", () => {
		for (const { question, answer } of generateExercises(settings("multiply"))) {
			const [factor, table] = numbers(question);
			expect([3, 7]).toContain(table);
			expect(factor * table).toBe(Number(answer));
		}
		for (const { question, answer } of generateExercises(settings("divide"))) {
			const [dividend, divisor] = numbers(question);
			expect([3, 7]).toContain(divisor);
			expect(dividend / divisor).toBe(Number(answer));
		}
	});

	it("adds proper fractions with denominators up to the limit and gives the sum in lowest terms", () => {
		for (const { question, answer } of generateExercises(settings("fractions", { max: 6 }))) {
			const [a, b, c, d] = numbers(question);
			const [numerator, denominator = 1] = numbers(answer);
			expect([b <= 6, d <= 6, a < b, c < d]).toEqual([true, true, true, true]);
			expect(numerator * b * d).toBe((a * d + c * b) * denominator);
		}
		expect(generateExercises(settings("fractions", { max: 2, count: 1 }))).toEqual([{ question: "1/2 + 1/2 =", answer: "1" }]);
	});

	it("makes linear equations with whole solutions up to the limit", () => {
		for (const { question, answer } of generateExercises(settings("equations"))) {
			const [, a, sign, b, c] = /^(\d+)x ([+−]) (\d+) = (\d+)$/.exec(question)!;
			const x = Number(answer.replace("x = ", ""));
			expect(Number(a) * x + (sign === "+" ? 1 : -1) * Number(b)).toBe(Number(c));
			expect(x).toBeLessThanOrEqual(20);
		}
	});

	it("gives sums and differences with up to the chosen decimal places without rounding errors", () => {
		const decimalsOf = (value: string) => value.split(".")[1]?.length ?? 0;
		const exercises = generateExercises(settings("add", { decimals: 2 }));
		for (const { question, answer } of exercises) {
			const [a, b] = question.match(/[\d.]+/g)!;
			expect(Math.round((Number(a) + Number(b)) * 100)).toBe(Math.round(Number(answer) * 100));
			expect(Math.max(decimalsOf(a), decimalsOf(b), decimalsOf(answer))).toBeLessThanOrEqual(2);
			expect(Number(answer)).toBeLessThanOrEqual(20);
		}
		expect(exercises.some(({ answer }) => decimalsOf(answer) === 2)).toBe(true);
		for (const { question, answer } of generateExercises(settings("subtract", { decimals: 1 }))) {
			const [a, b] = question.match(/[\d.]+/g)!.map(Number);
			expect(Math.round((a - b) * 10)).toBe(Math.round(Number(answer) * 10));
			expect(Number(answer)).toBeGreaterThan(0);
		}
	});

	it("leaves the chosen number blank and keeps the numbers of a set without gaps", () => {
		const holds = ({ question, answer }: { question: string; answer: string }) => {
			const [a, sign, b, , result] = question.replace(gapMark, answer).split(" ");
			const [x, y, z] = [a, b, result].map(Number);
			return { "+": x + y, "−": x - y, "×": x * y, "÷": x / y }[sign] === z;
		};

		expect(generateExercises(settings("add", { gap: "result", decimals: 0 }))).toEqual(generateExercises(settings("add")));
		for (const [kind, gap, place] of [["add", "first", 0], ["subtract", "second", 2], ["multiply", "first", 0], ["divide", "second", 2]] as const) {
			for (const exercise of generateExercises(settings(kind, { gap }))) {
				expect(exercise.question.split(" ").indexOf(gapMark)).toBe(place);
				expect(holds(exercise)).toBe(true);
			}
		}
		const places = new Set(generateExercises(settings("subtract", { gap: "mixed" })).map(({ question }) => question.split(" ").indexOf(gapMark)));
		expect([...places].sort()).toEqual([-1, 0, 2]);
	});

	it("avoids repeating an exercise while there are enough different ones", () => {
		const questions = generateExercises(settings("multiply", { count: 20 })).map(exercise => exercise.question);

		expect(new Set(questions).size).toBe(20);
		expect(generateExercises(settings("multiply", { tables: "2", count: 12 }))).toHaveLength(12);
	});

	it("derives group B from the seed of group A", () => {
		expect(groupSeed(1234, "A")).toBe(1234);
		expect(groupSeed(1234, "B")).not.toBe(1234);
		expect(groupSeed(1234, "B")).toBe(groupSeed(1234, "B"));
	});
});

describe("exercise set block", () => {
	let editor: Editor | undefined;
	afterEach(() => editor?.destroy());
	const load = (source: string) => {
		editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
		return editor.view.dom.querySelector<HTMLElement>(".exercises")!;
	};
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const questions = (root: HTMLElement) => [...root.querySelectorAll(".exercise")].map(exercise => exercise.firstChild!.textContent);
	const field = (label: string) => [...editor!.view.dom.querySelectorAll<HTMLElement>(".exercises-field")].find(wrapper => wrapper.querySelector(".exercises-label")!.textContent === label)!;
	const chooseKind = (kind: string) => editor!.view.dom.querySelector<HTMLButtonElement>(`.exercises-kinds button[data-value="${kind}"]`)!.click();
	const change = (element: HTMLInputElement, value: string) => {
		element.value = value;
		element.dispatchEvent(new Event("change"));
	};
	const segment = (label: string, value: string) => field(label).querySelector<HTMLButtonElement>(`button[data-value="${value}"]`)!;

	it("shows the exercises in columns with their answers for the solution and keeps them through the editor", () => {
		const source = ":::task\nCalculate.\n\n::exercises{kind=multiply tables=3,7 count=6 columns=2 seed=99}\n:::\n";
		const block = load(source);
		const grid = block.querySelector<HTMLElement>(".exercises-grid")!;

		expect(grid.style.getPropertyValue("--columns")).toBe("2");
		expect(questions(block)).toEqual(generateExercises(settings("multiply", { count: 6, seed: 99 })).map(exercise => exercise.question.replace("×", "")));
		expect([...block.querySelectorAll(".exercise-answer")].map(answer => answer.textContent)).toEqual(generateExercises(settings("multiply", { count: 6, seed: 99 })).map(exercise => exercise.answer));
		expect(grid.querySelectorAll(".exercise-sign[data-sign=times]")).toHaveLength(6);
		expect(markdown()).toBe(source);
	});

	it("rolls new numbers and changes kind, count and columns with its tools", () => {
		const block = load("::exercises{kind=add max=100 count=12 columns=3 seed=1}\n");
		const before = questions(block);
		const input = (index: number) => block.querySelectorAll<HTMLInputElement>(".exercises-tools input")[index];

		block.querySelector<HTMLButtonElement>(".exercises-reroll")!.click();
		expect(questions(block)).not.toEqual(before);
		const seed = /seed=(\d+)/.exec(markdown())![1];

		chooseKind("divide");
		change(input(2), "8");
		segment("Columns", "6").click();
		change(input(1), "4, 6");

		expect(markdown()).toBe(`::exercises{kind=divide tables=4,6 count=8 columns=6 seed=${seed}}\n`);
		expect(input(0).parentElement!.hidden).toBe(true);
		expect(questions(block)).toHaveLength(8);

		chooseKind("fractions");
		expect(markdown()).toBe(`::exercises{kind=fractions max=10 count=8 columns=6 seed=${seed}}\n`);
		expect(field("Largest denominator").contains(input(0))).toBe(true);
		change(input(0), "1");
		expect(markdown()).toBe(`::exercises{kind=fractions max=2 count=8 columns=6 seed=${seed}}\n`);
	});

	it("sets decimal places and the gap with its buttons and drops them for a kind without them", () => {
		const block = load("::exercises{kind=add max=100 count=4 columns=3 seed=1}\n");

		segment("Decimal places", "1").click();
		segment("Missing", "first").click();

		expect(markdown()).toBe("::exercises{kind=add max=100 decimals=1 gap=first count=4 columns=3 seed=1}\n");
		expect(segment("Missing", "first").getAttribute("aria-pressed")).toBe("true");
		expect(block.querySelector(".exercise")!.firstElementChild!.textContent).toBe("");
		expect(block.querySelector(".exercise")!.children[1].className).toBe("exercise-answer");
		expect(block.querySelectorAll(".exercise-sign[data-sign=decimal]").length).toBeGreaterThan(0);

		chooseKind("multiply");
		expect(markdown()).toBe("::exercises{kind=multiply tables=1,2,3,4,5,6,7,8,9,10 gap=first count=4 columns=3 seed=1}\n");
		expect(field("Decimal places").hidden).toBe(true);

		chooseKind("equations");
		expect(markdown()).toBe("::exercises{kind=equations max=10 count=4 columns=3 seed=1}\n");
		expect(field("Missing").hidden).toBe(true);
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
