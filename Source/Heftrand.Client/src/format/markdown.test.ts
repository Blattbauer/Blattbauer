import { describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "./markdown";

const example = `---
title: Adding fractions
subject: Mathematics
---

## Warm-up

Fractions with different denominators need a common denominator first.

:::task{points=2}
Add the fractions: $\\frac{1}{2} + \\frac{1}{3} =$ [[5/6]].
:::

:::task{points=1}
Which number is **larger**?

- [x] $0.5$
- [ ] $0.05$
:::
`;

const roundTrip = (source: string) => serializeWorksheet(parseWorksheet(source));

describe("worksheet markdown", () => {
	it("keeps the documented example unchanged", () => {
		expect(roundTrip(example)).toBe(example);
	});

	it("reads front matter, tasks, gaps, formulas and choices", () => {
		const worksheet = parseWorksheet(example);

		expect(worksheet.meta).toEqual({ title: "Adding fractions", subject: "Mathematics" });
		expect(worksheet.content.content?.map(block => block.type)).toEqual(["heading", "paragraph", "task", "task"]);
		const [, , gapTask, choiceTask] = worksheet.content.content!;
		expect(gapTask.attrs).toEqual({ points: 2 });
		expect(gapTask.content?.[0].content).toContainEqual({ type: "gap", attrs: { answer: "5/6" } });
		expect(gapTask.content?.[0].content).toContainEqual({ type: "math", attrs: { latex: "\\frac{1}{2} + \\frac{1}{3} =" } });
		expect(choiceTask.content?.[1]).toMatchObject({
			type: "choice",
			content: [{ attrs: { correct: true } }, { attrs: { correct: false } }],
		});
	});

	it("keeps content it does not understand unchanged", () => {
		const source = "Intro with a [link](https://example.org) and `code`.\n\n> A quote\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";

		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		"Prices: 5 * 3 = 15 and a_b, $5, [x], `y`, <b>, ~z~ & 12:30 at time:now",
		"# not a heading",
		"1. not a list",
		"- not a list",
		"Ends with backslash \\",
	])("keeps the text %j literal", value => {
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: value }] }] } });

		expect(parseWorksheet(markdown).content.content).toEqual([{ type: "paragraph", content: [{ type: "text", text: value }] }]);
	});

	it("writes overlapping marks so that they read back the same", () => {
		const content = [
			{ type: "text", text: "plain " },
			{ type: "text", text: "bold ", marks: [{ type: "bold" }] },
			{ type: "text", text: "both", marks: [{ type: "bold" }, { type: "italic" }] },
			{ type: "text", text: " italic", marks: [{ type: "italic" }] },
		];
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "paragraph", content }] } });

		const read = parseWorksheet(markdown).content.content![0].content!;
		const marksOf = (word: string) => read.find(node => node.text?.includes(word))?.marks?.map(mark => mark.type);
		expect(marksOf("bold")).toEqual(["bold"]);
		expect(marksOf("both")).toEqual(["bold", "italic"]);
		expect(marksOf("italic")).toEqual(["italic"]);
	});

	it("writes a task without points without attributes", () => {
		expect(roundTrip(":::task\nDo it.\n:::\n")).toBe(":::task\nDo it.\n:::\n");
	});

	it("starts an empty file with an empty paragraph", () => {
		expect(parseWorksheet("").content).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
	});
});
