import { describe, expect, it } from "vitest";
import { columnWidths, parseWorksheet, readMeta, serializeWorksheet } from "./markdown";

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
		expect(gapTask.attrs).toEqual({ points: 2, label: "", difficulty: 0, restart: false, border: null, background: null, pattern: null, icon: null, align: null });
		expect(gapTask.content?.[0].content).toContainEqual({ type: "gap", attrs: { answer: "5/6" } });
		expect(gapTask.content?.[0].content).toContainEqual({ type: "math", attrs: { latex: "\\frac{1}{2} + \\frac{1}{3} =" } });
		expect(choiceTask.content?.[1]).toMatchObject({
			type: "choice",
			content: [{ attrs: { correct: true } }, { attrs: { correct: false } }],
		});
	});

	it("reads and writes the name line of the header as a yes or no in the front matter", () => {
		const source = "---\ntitle: Adding fractions\ncolor: blue\nnameLine: true\n---\n\nText\n";

		expect(parseWorksheet(source).meta).toEqual({ title: "Adding fractions", color: "blue", nameLine: true });
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps content it does not understand unchanged", () => {
		const source = "Intro with a [link](https://example.org) and `code`.\n\n> A quote\n";

		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		"Prices: 5 * 3 = 15 and a_b, $5, [x], `y`, <b>, ~z~ & 12:30 at time:now",
		"# not a heading",
		"1. not a list",
		"- not a list",
		"Ends with backslash \\",
		"Looks like :u[style]{c=red}, size:large and {braces}",
		"::lines{rows=2}",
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

	it("reads and writes page breaks between blocks and keeps other ones as they are", () => {
		const source = "Page one.\n\n::pagebreak\n\nPage two.\n\n::pagebreak{after=2}\n\n::::columns\n:::column\n::pagebreak\n:::\n\n:::column\nRight\n:::\n::::\n";

		expect(parseWorksheet(source).content.content!.map(block => block.type)).toEqual(["paragraph", "pageBreak", "paragraph", "raw", "columns"]);
		expect(parseWorksheet(source).content.content![4].content![0].content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		"See the [video **on forces**](https://example.org/watch?v=1&t=2) first.",
		"Open <https://example.org/a_b?x=1&y=2> or <mailto:class@example.org>.",
		"A [link with spaces](https://example.org/a%20b) and [brackets](<https://example.org/a_(b)>).",
		"Kept as it is: [titled](https://example.org \"Title\").",
	])("keeps the links of %j unchanged", text => {
		expect(roundTrip(`${text}\n`)).toBe(`${text}\n`);
	});

	it("reads links as a link mark around their text", () => {
		const [paragraph] = parseWorksheet("[Link 1: **Video**](https://example.org/v)\n").content.content!;

		expect(paragraph.content).toEqual([
			{ type: "text", text: "Link 1: ", marks: [{ type: "link", attrs: { href: "https://example.org/v" } }] },
			{ type: "text", text: "Video", marks: [{ type: "link", attrs: { href: "https://example.org/v" } }, { type: "bold" }] },
		]);
	});

	it.each([
		["https://example.org/a b", "[x](<https://example.org/a%20b>)"],
		["https://example.org/a)b", "[x](<https://example.org/a)b>)"],
		["https://example.org/a\\b", "[x](<https://example.org/a%5Cb>)"],
	])("writes the address %j so that it reads back", (href, markdown) => {
		const link = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href } }] }] }] };

		expect(serializeWorksheet({ meta: {}, content: link })).toBe(`${markdown}\n`);
		expect(parseWorksheet(markdown).content.content![0].content![0].marks![0].attrs!.href).toBe(href.replace(" ", "%20").replace("\\", "%5C"));
	});

	it.each([
		"| Task | Notes |\n| --- | --- |\n| **Ein Dreieck skizzieren**<br>Lies den Kasten.<br><br>Online: Anleitung | [[180°]] |\n",
		"| Ich kann… | sehr gut | gut |\n| --- | --- | --- |\n| Winkel ergänzen. | :circle[] | :circle[] |\n",
		"First line<br>**second<br>line** and :circle[] Ja :circle[] Nein.\n",
		"Text:circle[]:circle[] (:circle[]).\n",
		"| Ich kann… | sehr gut | gut |\n| --- | --- | --- |\n| Winkel ergänzen. | :circle[]{correct} | :circle[] |\n",		"Kept as it is: <b>bold</b> and :circle.\n",
	])("keeps line breaks and answer circles in %j unchanged", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it("reads line breaks and answer circles in table cells", () => {
		const [table] = parseWorksheet("| A |\n| --- |\n| Ja<br/>:circle[] |\n").content.content!;

		expect(table.content![1].content![0].content![0].content).toEqual([{ type: "text", text: "Ja" }, { type: "hardBreak" }, { type: "circle" }]);
		expect(roundTrip("| A |\n| --- |\n| Ja<br/>:circle[] |\n")).toBe("| A |\n| --- |\n| Ja<br>:circle[] |\n");
	});

	it("drops the spaces after a line break, which the editor would show at the start of the next line", () => {
		const [table] = parseWorksheet("| A |\n| --- |\n| Seitenlängen und<br> Winkelgrößen<br>  **messen** |\n").content.content!;

		expect(table.content![1].content![0].content![0].content).toEqual([
			{ type: "text", text: "Seitenlängen und" },
			{ type: "hardBreak" },
			{ type: "text", text: "Winkelgrößen" },
			{ type: "hardBreak" },
			{ type: "text", text: "messen", marks: [{ type: "bold" }] },
		]);
	});

	it.each([
		[":::table{striped}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: true, borderless: false, valign: null }, "tableHeader"],
		[":::table{header=none striped}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: true, borderless: false, valign: null }, "tableCell"],
		[":::table{header=none}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: false, borderless: false, valign: null }, "tableCell"],
		[":::table{borderless}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: false, borderless: true, valign: null }, "tableHeader"],
		[":::table{valign=middle}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: false, borderless: false, valign: "middle" }, "tableHeader"],
		[":::table{header=none striped borderless valign=middle widths=30,70}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n", { striped: true, borderless: true, valign: "middle" }, "tableCell"],
	])("reads and writes the options of %j", (source, attrs, firstCell) => {
		const [table] = parseWorksheet(source).content.content!;

		expect(table.attrs).toEqual(attrs);
		expect(table.content![0].content![0].type).toBe(firstCell);
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		"| Name | Points | Grade |\n| :--- | :---: | ---: |\n| Anna | 12 | 2 |\n",
		"| A | B |\n| --- | ---: |\n| 1 | 2 |\n",
		":::table{header=none borderless}\n| A | B |\n| :---: | --- |\n| 1 | 2 |\n:::\n",
	])("reads and writes the column alignment of %j", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it("gives every cell of a column its alignment", () => {
		const [table] = parseWorksheet("| A | B | C |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n").content.content!;

		expect(table.content!.map(row => row.content!.map(cell => cell.attrs?.align))).toEqual([["left", "center", "right"], ["left", "center", "right"]]);
	});

	it.each([
		":::table{widths=20,60,20}\n| M | Task | Done |\n| --- | --- | --- |\n| M01 | Read. |  |\n:::\n",
		":::table{header=none striped widths=33,33,34}\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n",
		"::::columns{widths=15,85}\n:::column\nM\n:::\n\n:::column\nTriangles\n:::\n::::\n",
		"::::columns\n:::column\nA\n:::\n\n:::column\nB\n:::\n::::\n",
	])("reads and writes the column widths of %j", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		":::table{answers=2:2,3:1}\n| Land | Hauptstadt |\n| --- | --- |\n| Frankreich | Paris |\n| Rom | Italien |\n:::\n",
		":::table{header=none striped answers=1:1}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n",
	])("reads and writes the answer cells of %j", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it("marks the cells listed as answers by row and column", () => {
		const [table] = parseWorksheet(":::table{answers=2:2,3:1}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n:::\n").content.content!;

		expect(table.content!.map(row => row.content!.map(cell => cell.attrs?.answer ?? false))).toEqual([[false, false], [false, true], [true, false]]);
	});

	it.each([
		":::table{spans=1:1:2x1}\n| Woche |  | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n",
		":::table{widths=20,30,50 answers=2:1 spans=1:2:2x1,2:3:1x2}\n| A | B |  |\n| :---: | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 |  |\n:::\n",
		":::table{header=none spans=1:1:2x2}\n| A |  |\n| --- | --- |\n|  |  |\n:::\n",
	])("reads and writes the merged cells of %j", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it("gives a merged cell its spans and the widths of its columns and leaves out the cells it covers", () => {
		const [table] = parseWorksheet(":::table{widths=20,30,50 spans=1:2:2x1,2:3:1x2}\n| A | B |  |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 |  |\n:::\n").content.content!;

		expect(table.content!.map(row => row.content!.map(cell => [cell.attrs?.colspan ?? 1, cell.attrs?.rowspan ?? 1, cell.attrs?.colwidth]))).toEqual([
			[[1, 1, [136]], [2, 1, [204, 340]]],
			[[1, 1, [136]], [1, 1, [204]], [1, 2, [340]]],
			[[1, 1, [136]], [1, 1, [204]]],
		]);
		expect(columnWidths(table)).toEqual([20, 30, 50]);
	});

	it.each([
		"| Tier | Bild |\n| --- | --- |\n| Hund ![Ein Hund](/images/hund-1a2b3c4d.png){height=2} bellt. | ![](/images/katze-1a2b3c4d.png) |\n",
		"| Bild |\n| --- |\n| ![](){height=1.5} |\n",
		"::::table{striped}\n| Form | Zeichnung |\n| --- | --- |\n| Dreieck | Spitz :figure[1] |\n| Kreis | :figure[2] |\n\n:::figure{id=1}\ntriangle A B C\n:::\n\n:::figure{id=2}\ncircle M 1\n:::\n::::\n",
		":::::task{points=2}\nZeichne.\n\n::::table\n| A |\n| --- |\n| :figure[1] |\n\n:::figure{id=1}\nsegment A B \"5 cm\"\n:::\n::::\n:::::\n",
	])("reads and writes the images and figures in the cells of %j", source => {
		expect(roundTrip(source)).toBe(source);
	});

	it("puts an image into the text of its cell and a figure below the text", () => {
		const [table] = parseWorksheet("::::table\n| A |\n| --- |\n| Hund ![Hund](/images/hund.png){height=2} bellt :figure[1] |\n\n:::figure{id=1}\ncircle M 1\n:::\n::::\n").content.content!;

		expect(table.content![1].content![0].content).toEqual([
			{ type: "paragraph", content: [
				{ type: "text", text: "Hund " },
				{ type: "cellImage", attrs: { src: "/images/hund.png", alt: "Hund", height: 2 } },
				{ type: "text", text: " bellt" },
			] },
			{ type: "figure", attrs: { source: "circle M 1" } },
		]);
	});

	it("numbers the figures of a table in the order of their cells", () => {
		const source = "::::table\n| A | B |\n| --- | --- |\n| :figure[2] | :figure[1] |\n\n:::figure{id=1}\ncircle M 1\n:::\n\n:::figure{id=2}\ncircle M 2\n:::\n::::\n";

		expect(roundTrip(source)).toBe("::::table\n| A | B |\n| --- | --- |\n| :figure[1] | :figure[2] |\n\n:::figure{id=1}\ncircle M 2\n:::\n\n:::figure{id=2}\ncircle M 1\n:::\n::::\n");
	});

	it.each([
		"| A |\n| --- |\n| ![Hund](hund.png) |\n",
		"| A |\n| --- |\n| ![Hund](/images/hund.png){width=50} |\n",
		"| A |\n| --- |\n| ![Hund](/images/hund.png){height=30} |\n",
		"| A |\n| --- |\n| ![Hund](/images/hund.png \"Titel\") |\n",
	])("keeps an image that a cell cannot show as written in %j", source => {
		const [table] = parseWorksheet(source).content.content!;

		expect(table.content![1].content![0].content![0].content![0].type).toBe("rawInline");
	});

	it.each([
		"::::table\n| A |\n| --- |\n| :figure[1] |\n\n:::figure{id=2}\ncircle M 1\n:::\n::::\n",
		"::::table\n| A | B |\n| --- | --- |\n| :figure[1] | :figure[1] |\n\n:::figure{id=1}\ncircle M 1\n:::\n::::\n",
		"::::table\n| A |\n| --- |\n| 1 |\n\n:::figure{id=1}\ncircle M 1\n:::\n::::\n",
		"::::table\n| A |\n| --- |\n| :figure[1] text |\n\n:::figure{id=1}\ncircle M 1\n:::\n::::\n",
		"::::table\n| A |\n| --- |\n| :figure[1] |\n\n:::figure{id=1 color=red}\ncircle M 1\n:::\n::::\n",
		"::::table\n| A |\n| --- |\n| :figure[1] |\n\nText\n::::\n",
	])("keeps a table whose figures do not match its cells as it is in %j", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("gives the cells of a table their width in pixels of the sheet and the columns their widths in percent", () => {
		const [table, columns] = parseWorksheet(":::table{widths=25,75}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n\n:::columns{widths=30,70}\nA\n\nB\n:::\n").content.content!;

		expect(table.content!.map(row => row.content!.map(cell => cell.attrs!.colwidth))).toEqual([[[170], [510]], [[170], [510]]]);
		expect(columns.attrs).toEqual({ widths: [30, 70] });
	});

	it.each([
		[[200, null, null], [29, 35, 35]],
		[[100, 100, 0], [15, 15, 71]],
		[[null, null], undefined],
		[[900, 900], [50, 50]],
	])("turns the widths %j in pixels into %j percent", (pixels, widths) => {
		const table = { type: "table", content: [{ type: "tableRow", content: pixels.map(width => ({ type: "tableCell", attrs: { colwidth: width ? [width] : null } })) }] };

		expect(columnWidths(table)).toEqual(widths);
	});

	it.each([
		":::table{widths=20,80,0}\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n",
		":::table{widths=50,50}\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n:::\n",
		":::table{striped=no}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{color=red}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{valign=bottom}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{borderless=yes}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{answers=3:1}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{answers=1:2}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{answers=x}\n| A |\n| --- |\n| 1 |\n:::\n",
		":::table{spans=1:1:2x1}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n",
		":::table{spans=1:1:3x1}\n| A |  |\n| --- | --- |\n| 1 | 2 |\n:::\n",
		":::table{spans=1:1:1x1}\n| A |  |\n| --- | --- |\n| 1 | 2 |\n:::\n",
		":::table{spans=1:1:2x1,1:2:1x2}\n| A |  |\n| --- | --- |\n| 1 |  |\n:::\n",
		":::table{answers=1:2 spans=1:1:2x1}\n| A |  |\n| --- | --- |\n| 1 | 2 |\n:::\n",
	])("keeps a table with unknown options as it is in %j", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("writes a task without points without attributes", () => {
		expect(roundTrip(":::task\nDo it.\n:::\n")).toBe(":::task\nDo it.\n:::\n");
	});

	it.each([
		[":::task{points=4 label=P}\nDo it.\n:::\n", "P"],
		[":::task{points=4 label=Pkt.}\nDo it.\n:::\n", "Pkt."],
		[":::task{points=4 label=\"von 4 P\"}\nDo it.\n:::\n", "von 4 P"],
		[":::task{points=4 label=\"&quot;P&quot; &amp; more\"}\nDo it.\n:::\n", "\"P\" & more"],
	])("reads and writes the text after the points in %j", (source, label) => {
		expect(parseWorksheet(source).content.content![0].attrs!.label).toBe(label);
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		[":::task{points=3 title=\"Koordinaten ablesen\"}\nDo it.\n:::\n", "Koordinaten ablesen"],
		[":::task{title=Lesen}\nDo it.\n:::\n", "Lesen"],
		[":::task{restart points=2 label=P difficulty=1 title=\"&quot;Hin &amp; her&quot;\" border=line}\nDo it.\n:::\n", "\"Hin & her\""],
	])("reads and writes the title of a task in %j", (source, title) => {
		expect(parseWorksheet(source).content.content![0].content![0]).toEqual({ type: "taskTitle", content: [{ type: "text", text: title }] });
		expect(roundTrip(source)).toBe(source);
	});

	it("gives a task with only a title an empty paragraph and writes an empty title not at all", () => {
		expect(parseWorksheet(":::task{title=Lesen}\n:::\n").content.content![0].content).toEqual([{ type: "taskTitle", content: [{ type: "text", text: "Lesen" }] }, { type: "paragraph" }]);
		expect(serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "task", content: [{ type: "taskTitle" }, { type: "paragraph", content: [{ type: "text", text: "Do it." }] }] }] } }))
			.toBe(":::task\nDo it.\n:::\n");
	});

	it("keeps styled blocks and columns unchanged", () => {
		const source = `:::block{border=line background=yellow}
## Remember

A fraction has a numerator and a denominator.
:::

:::::columns
::::column
:::task{points=1 border=dashed}
Simplify $\\frac{6}{8}$.
:::
::::

::::column
Info next to it.
::::
:::::

:::task{background=blue}
Plain task.
:::

:::block{border=line background=blue pattern=stripes}
Striped.
:::
`;

		expect(roundTrip(source)).toBe(source);
		const [box, columns, task, striped] = parseWorksheet(source).content.content!;
		expect(striped.attrs).toEqual({ border: "line", background: "blue", pattern: "stripes", icon: null, align: null });
		expect(box).toMatchObject({ type: "box", attrs: { border: "line", background: "yellow" } });
		expect(box.content?.map(block => block.type)).toEqual(["heading", "paragraph"]);
		expect(columns.content?.map(column => column.content![0].type)).toEqual(["task", "paragraph"]);
		expect(task.attrs).toEqual({ points: 0, label: "", difficulty: 0, restart: false, border: null, background: "blue", pattern: null, icon: null, align: null });
	});

	it("reads and writes the difficulty of a task and drops levels it does not know", () => {
		const source = ":::task{points=2 difficulty=3}\nHard.\n:::\n\n:::task{difficulty=1}\nEasy.\n:::\n\n:::task\nFor everyone.\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content!.map(task => task.attrs!.difficulty)).toEqual([3, 1, 0]);
		expect(roundTrip(":::task{difficulty=4}\nA.\n:::\n\n:::task{difficulty=x}\nB.\n:::\n")).toBe(":::task\nA.\n:::\n\n:::task\nB.\n:::\n");
	});

	it("keeps columns inside columns and blocks with unsupported content as they are", () => {
		const source = "::::::columns\n:::::column\n::::columns\nA\n::::\n:::::\n::::::\n\n:::block\n> quote\n:::\n";

		expect(parseWorksheet(source).content.content![0].content![0].content![0].type).toBe("raw");
		expect(parseWorksheet(source).content.content![1].type).toBe("raw");
	});

	it("reads and writes columns inside a task", () => {
		const source = `:::::task{points=2}
Scan the code and compare the tables.

::::columns{widths=30,70}
:::column
::qr{url="https://example.org/video"}
:::

:::column
Watch the video first.
:::
::::

::::columns
:::column
| x | y |
| --- | --- |
| 1 | 2 |
:::

:::column
- [x] Right
- [ ] Wrong
:::

:::column
- Hint one
- Hint two
:::
::::
:::::
`;

		expect(roundTrip(source)).toBe(source);
		const [, qr, tables] = parseWorksheet(source).content.content![0].content!;
		expect(qr).toMatchObject({ type: "columns", attrs: { widths: [30, 70] } });
		expect(qr.content!.map(column => column.content![0].type)).toEqual(["qr", "paragraph"]);
		expect(tables.content!.map(column => column.content![0].type)).toEqual(["table", "choice", "bulletList"]);
	});

	it("reads and writes columns that hold several blocks each, such as subtasks and writing space beside an image", () => {
		const source = `:::::task{points=4}
::::columns{widths=60,40}
:::column
Look at the lever.

1. Which side goes down?
2. Why?

::lines{rows=2}
:::

:::column
![Lever](/images/lever.png)

- [x] Left
- [ ] Right

* Hint one
:::
::::
:::::
`;

		expect(roundTrip(source)).toBe(source);
		const [columns] = parseWorksheet(source).content.content![0].content!;
		expect(columns.content!.map(column => column.content!.map(block => block.type))).toEqual([["paragraph", "subtasks", "lines"], ["image", "choice", "bulletList"]]);
	});

	it("reads columns written with one block for each column and writes them with a column around each block", () => {
		const source = "::::task\n:::columns{widths=30,70}\n::qr{url=\"https://example.org\"}\n\nWatch the video first.\n:::\n::::\n";

		const [columns] = parseWorksheet(source).content.content![0].content!;

		expect(columns.content!.map(column => column.content!.map(block => block.type))).toEqual([["qr"], ["paragraph"]]);
		expect(roundTrip(source)).toBe(":::::task\n::::columns{widths=30,70}\n:::column\n::qr{url=\"https://example.org\"}\n:::\n\n:::column\nWatch the video first.\n:::\n::::\n:::::\n");
	});

	it("keeps blocks that a task cannot hold as they are in columns inside a task", () => {
		const source = "::::::::task\n:::::::columns\n::::::column\n## Heading\n\n:::task\nNested.\n:::\n::::::\n\n::::::column\n::::block{border=line}\nBox.\n::::\n\n:::::columns\n::::column\nA\n::::\n:::::\n::::::\n:::::::\n::::::::\n";

		const [columns] = parseWorksheet(source).content.content![0].content!;

		expect(columns.type).toBe("columns");
		expect(columns.content!.map(column => column.content!.map(block => block.type))).toEqual([["raw", "raw"], ["raw", "raw"]]);
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes aligned lines inside a task, but keeps other styled blocks there as they are", () => {
		const source = "::::task\nGiven is\n\n:::block{align=center}\n$7^4$\n:::\n\n:::block{align=right border=line}\nBoxed.\n:::\n::::\n";

		const [, aligned, styled] = parseWorksheet(source).content.content![0].content!;

		expect(aligned).toMatchObject({ type: "box", attrs: { align: "center", border: null }, content: [{ type: "paragraph" }] });
		expect(styled.type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes multiple choice outside of tasks, on its own and inside a styled box", () => {
		const source = "Pick one.\n\n- [x] Right\n- [ ] Wrong\n\n:::block{border=line}\nLength of a pencil\n\n- [ ] 15mm\n- [x] 15cm\n:::\n";

		const [, choice, box] = parseWorksheet(source).content.content!;

		expect(choice).toMatchObject({ type: "choice", content: [{ attrs: { correct: true } }, { attrs: { correct: false } }] });
		expect(box.type).toBe("box");
		expect(box.content!.map(block => block.type)).toEqual(["paragraph", "choice"]);
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes tables, images and writing lines inside a styled box", () => {
		const source = `::::block{border=line background=yellow}
## Vocabulary

:::table{striped}
| Word | Meaning |
| --- | --- |
| lever | Hebel |
:::

![Lever](/images/lever.png){width=50 align=center}

::lines{rows=2}

::mm{rows=4}

::space{rows=3}
::::
`;

		expect(roundTrip(source)).toBe(source);
		const [box] = parseWorksheet(source).content.content!;
		expect(box.type).toBe("box");
		expect(box.content!.map(block => block.type)).toEqual(["heading", "table", "image", "lines", "lines", "lines"]);
	});

	it("reads and writes columns inside a styled box, such as two explanations side by side", () => {
		const source = `:::::block{background=yellow icon=idea}
## Sketching and constructing

::::columns{widths=45,55}
:::column
**Sketching**

You draw freehand.

![Sketch](/images/sketch.png)
:::

:::column
**Constructing**

You draw with a ruler.

![Construction](/images/construction.png)
:::
::::
:::::
`;

		expect(roundTrip(source)).toBe(source);
		const [box] = parseWorksheet(source).content.content!;
		expect(box.content!.map(block => block.type)).toEqual(["heading", "columns"]);
		expect(box.content![1].content!.map(column => column.content!.map(block => block.type))).toEqual([["paragraph", "paragraph", "image"], ["paragraph", "paragraph", "image"]]);
	});

	it("keeps a styled box as it is when its columns hold blocks it cannot hold itself, or when it stands in columns or a task", () => {
		const columns = (block: string) => `::::columns\n:::column\n${block}\n:::\n\n:::column\nB\n:::\n::::`;
		const inColumns = `:::::::columns\n::::::column\n:::::block{border=line}\n${columns("A")}\n:::::\n::::::\n\n::::::column\nC\n::::::\n:::::::\n`;
		const inTask = `::::::task\n:::::block{align=center}\n${columns("A")}\n:::::\n::::::\n`;
		const bullets = `:::::block{border=line}\n${columns("- A")}\n:::::\n`;

		expect(parseWorksheet(bullets).content.content![0].type).toBe("raw");
		expect(parseWorksheet(inColumns).content.content![0].content![0].content![0].type).toBe("raw");
		expect(parseWorksheet(inTask).content.content![0].content![0].type).toBe("raw");
		for (const source of [bullets, inColumns, inTask]) {
			expect(roundTrip(source)).toBe(source);
		}
	});

	it("reads and writes underline, highlight, color and size", () => {
		const source = "A :u[line], :mark[marker], :color[red **bold**]{c=red}, :large[big] and :color[:small[tiny]]{c=blue} with [[gap]].\n";

		expect(roundTrip(source)).toBe(source);
		const content = parseWorksheet(source).content.content![0].content!;
		const marksOf = (word: string) => content.find(node => node.text?.includes(word))?.marks;
		expect(marksOf("line")).toEqual([{ type: "underline" }]);
		expect(marksOf("marker")).toEqual([{ type: "highlight" }]);
		expect(marksOf("bold")).toEqual([{ type: "bold" }, { type: "textColor", attrs: { color: "red" } }]);
		expect(marksOf("big")).toEqual([{ type: "textSize", attrs: { size: "large" } }]);
		expect(marksOf("tiny")).toEqual([{ type: "textColor", attrs: { color: "blue" } }, { type: "textSize", attrs: { size: "small" } }]);
	});

	it("writes a style that covers a gap or formula around it", () => {
		const content = [
			{ type: "text", text: "x is ", marks: [{ type: "textColor", attrs: { color: "red" } }] },
			{ type: "gap", attrs: { answer: "4" }, marks: [{ type: "textColor", attrs: { color: "red" } }] },
		];
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "paragraph", content }] } });

		expect(markdown).toBe(":color[x is [[4]]]{c=red}\n");
		expect(parseWorksheet(markdown).content.content![0].content).toEqual(content);
	});

	it("reads and writes writing lines and grids, also inside tasks and columns", () => {
		const source = "::lines{rows=4}\n\n:::task{points=2}\nShow your work.\n\n::grid{rows=8}\n:::\n\n::::columns\n:::column\n::lines{rows=1}\n:::\n\n:::column\nName\n:::\n::::\n";

		expect(roundTrip(source)).toBe(source);
		const [lines, task] = parseWorksheet(source).content.content!;
		expect(lines).toEqual({ type: "lines", attrs: { kind: "lines", rows: 4 } });
		expect(task.content?.[1]).toEqual({ type: "lines", attrs: { kind: "grid", rows: 8 } });
	});

	it("reads and writes subtasks of a task as a numbered list", () => {
		const source = ":::task{points=4}\nOrder the numbers.\n\n1. $-\\frac{1}{3}$; $-150$; **99**\n2. [[70]]; $\\frac{7}{4}$\n3.\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0].content![1]).toMatchObject({
			type: "subtasks",
			content: [{ type: "subtask" }, { type: "subtask" }, { type: "subtask" }],
		});
	});

	it("writes subtasks numbered from 1 and keeps text that looks like a list literal", () => {
		const subtask = (text: string) => ({ type: "subtask", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
		const task = { type: "task", attrs: { points: 0 }, content: [{ type: "subtasks", content: [subtask("# not a heading"), subtask("1. not a list")] }] };
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [task] } });

		expect(markdown).toBe(":::task\n1. \\# not a heading\n2. 1\\. not a list\n:::\n");
		expect(parseWorksheet(markdown).content.content![0].content).toEqual(task.content);
	});

	it("reads and writes a multiple choice below the text of a subtask as a nested list", () => {
		const source = ":::task\nPick the length.\n\n1. Pencil\n   - [ ] 15mm\n   - [x] 15cm\n2. Door\n3.\n   - [x] 2m\n:::\n";

		const [, subtasks] = parseWorksheet(source).content.content![0].content!;

		expect(subtasks.content!.map(subtask => subtask.content!.map(block => block.type))).toEqual([["paragraph", "choice"], ["paragraph"], ["paragraph", "choice"]]);
		expect(subtasks.content![0].content![1]).toMatchObject({ content: [{ attrs: { correct: false } }, { attrs: { correct: true } }] });
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes subtasks side by side in a container with the number of columns", () => {
		const source = "::::task\nPick the length.\n\n:::subtasks{columns=3}\n1. Pencil\n   - [x] 15cm\n2. Door\n   - [x] 2m\n:::\n::::\n";

		const [, subtasks] = parseWorksheet(source).content.content![0].content!;

		expect(subtasks).toMatchObject({ type: "subtasks", attrs: { columns: 3 } });
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps subtasks with more columns than fit as they are", () => {
		const source = "::::task\n:::subtasks{columns=5}\n1. First\n:::\n::::\n";

		expect(parseWorksheet(source).content.content![0].content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("indents the answers of the tenth subtask by the width of its number", () => {
		const items = Array.from({ length: 10 }, (_, index) => `${index + 1}. Item`);
		const source = `:::task\n${items.join("\n")}\n    - [x] Right\n:::\n`;

		expect(parseWorksheet(source).content.content![0].content![0].content![9].content!.map(block => block.type)).toEqual(["paragraph", "choice"]);
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		["outside of a task", "1. First\n2. Second\n"],
		["starting at another number", ":::task\n3. Third\n4. Fourth\n:::\n"],	])("keeps a list %s as it is", (_, source) => {
		expect(JSON.stringify(parseWorksheet(source).content)).not.toContain("subtask");
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		["more than one paragraph", ":::task\n1. First\n\n   More\n2. Second\n:::\n", ["paragraph", "paragraph"]],
		["a nested list", ":::task\n1. First\n   - nested\n:::\n", ["paragraph", "bulletList"]],
		["a clock", ":::task\n1. First\n\n   ::clock{time=3:45}\n:::\n", ["paragraph", "maths"]],
	])("reads and writes subtasks with %s below their text", (_, source, blocks) => {
		expect(parseWorksheet(source).content.content![0].content![0].content![0].content!.map(block => block.type)).toEqual(blocks);
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes millimetre paper and empty space as writing space of their kind", () => {
		const source = "::mm{rows=6}\n\n:::task\nDraw it.\n\n::space{rows=4}\n:::\n";

		expect(roundTrip(source)).toBe(source);
		const [mm, task] = parseWorksheet(source).content.content!;
		expect(mm).toEqual({ type: "lines", attrs: { kind: "mm", rows: 6 } });
		expect(task.content?.[1]).toEqual({ type: "lines", attrs: { kind: "space", rows: 4 } });
	});

	it("reads and writes gaps without an answer as lines in text, subtasks and table cells", () => {
		const source = "Name: :line[] Class: :line[]\n\n:::task\nWhy?\n\n1. Because :line[]\n:::\n\n| Word | Meaning |\n| --- | --- |\n| Hund | :line[] |\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0].content).toEqual([
			{ type: "text", text: "Name: " }, { type: "gap", attrs: { answer: "" } }, { type: "text", text: " Class: " }, { type: "gap", attrs: { answer: "" } },
		]);
	});

	it.each(["Kept as text: :line and a:line.\n", "Escaped: :line\\[\\].\n"])("keeps %j without a gap", source => {
		expect(JSON.stringify(parseWorksheet(source).content)).not.toContain("gap");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes the width of a gap without an answer in cm, also in a timeline", () => {
		const source = "Name: :line[]{width=4} Class: **:line[]{width=2.5}**\n\n:::timeline\n- **1914** :line[]{width=6}\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0].content!.filter(node => node.type === "gap")).toEqual([
			{ type: "gap", attrs: { answer: "", width: 4 } },
			{ type: "gap", attrs: { answer: "", width: 2.5 }, marks: [{ type: "bold" }] },
		]);
	});

	it.each([":line[]{width=0}", ":line[]{width=19}", ":line[]{width=2.3}", ":line[]{size=2}"])("keeps %j as text without a gap", source => {
		expect(JSON.stringify(parseWorksheet(source).content)).not.toContain("gap");
		expect(roundTrip(source + "\n")).toBe(source + "\n");
	});

	it("reads and writes the width of a gap in cm", () => {
		const source = "Fill in [[Berlin]]{width=4} and **[[Paris]]{width=2.5}** {width=3}.\n";

		expect(roundTrip(source)).toBe("Fill in [[Berlin]]{width=4} and **[[Paris]]{width=2.5}** \\{width=3}.\n");
		expect(parseWorksheet(source).content.content![0].content!.filter(node => node.type === "gap").map(gap => gap.attrs)).toEqual([
			{ answer: "Berlin", width: 4 },
			{ answer: "Paris", width: 2.5 },
		]);
	});

	it("reads and writes gaps without a line, also with a width and without an answer", () => {
		const source = ":::block{border=bubble}\n[[Hello!]]{noline}\n:::\n\nSay [[hi]]{width=4 noline} and :line[]{noline} or :line[]{width=3 noline}.\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![1].content!.filter(node => node.type === "gap").map(gap => gap.attrs)).toEqual([
			{ answer: "hi", width: 4, line: false },
			{ answer: "", line: false },
			{ answer: "", width: 3, line: false },
		]);
	});

	it.each(["[[a]]{width=0}", "[[a]]{width=19}", "[[a]]{width=2.3}", "[[a]]{size=2}", "[[a]]{noline width=4}", "[[a]]{width=0 noline}"])("reads %j as a gap without a width and keeps the rest as text", source => {
		const [gap, rest] = parseWorksheet(source).content.content![0].content!;

		expect(gap).toEqual({ type: "gap", attrs: { answer: "a" } });
		expect(rest.text).toBe(source.slice(5));
	});

	it("reads and writes formulas in the answer of a gap, also in table cells", () => {
		const source = "Add: $\\frac{1}{2} + \\frac{1}{3} =$ [[$\\frac{5}{6}$]] or [[$x$ cm]]{width=3}, not $[[a]]$.\n\n| a | b |\n| --- | --- |\n| [[$\\lvert x \\rvert$]] | [[$a \\| b$]] |\n";

		expect(roundTrip(source)).toBe(source);
		const [text, table] = parseWorksheet(source).content.content!;
		expect(text.content).toEqual([
			{ type: "text", text: "Add: " },
			{ type: "math", attrs: { latex: "\\frac{1}{2} + \\frac{1}{3} =" } },
			{ type: "text", text: " " },
			{ type: "gap", attrs: { answer: "$\\frac{5}{6}$" } },
			{ type: "text", text: " or " },
			{ type: "gap", attrs: { answer: "$x$ cm", width: 3 } },
			{ type: "text", text: ", not " },
			{ type: "math", attrs: { latex: "[[a]]" } },
			{ type: "text", text: "." },
		]);
		expect(table.content![1].content![1].content![0].content).toEqual([{ type: "gap", attrs: { answer: "$a | b$" } }]);
	});

	it.each([
		["3\\colorbox{yellow}{$x$}+4", "$$3\\colorbox{yellow}{$x$}+4$$"],
		["\\text{$$a$ und $b$}", "$$$\\text{$$a$ und $b$}$$$"],
		["5\\$", "$$ 5\\$ $$"],
	])("writes the formula %j holding dollar signs as %j and reads it back", (latex, markdown) => {
		const content = [{ type: "text", text: "Term " }, { type: "math", attrs: { latex } }];
		const source = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "paragraph", content }] } });

		expect(source).toBe(`Term ${markdown}\n`);
		expect(parseWorksheet(source).content.content![0].content).toEqual(content);
	});

	it("escapes dollar signs in the text of a gap answer and keeps its formulas", () => {
		const gap = { type: "gap", attrs: { answer: "$x_1$ or 5 $" } };
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "paragraph", content: [gap] }] } });

		expect(markdown).toBe("[[$x_1$ or 5 \\$]]\n");
		expect(parseWorksheet(markdown).content.content![0].content).toEqual([gap]);
	});

	it("reads and writes bullet lists in tasks, columns and on their own next to choices and subtasks", () => {
		const source = "- Ruler\n- **Pencil** and $\\pi$\n-\n\n:::task\nWhat do you need?\n\n- [x] Ruler\n- [ ] Eraser\n\n* Hint one\n* [[gap]]\n\n1. First\n:::\n\n::::columns\n:::column\n- Left\n:::\n\n:::column\nRight\n:::\n::::\n";

		expect(roundTrip(source)).toBe(source);
		const [list, task, columns] = parseWorksheet(source).content.content!;
		expect(list).toEqual({
			type: "bulletList",
			content: [
				{ type: "bulletItem", content: [{ type: "text", text: "Ruler" }] },
				{ type: "bulletItem", content: [{ type: "text", text: "Pencil", marks: [{ type: "bold" }] }, { type: "text", text: " and " }, { type: "math", attrs: { latex: "\\pi" } }] },
				{ type: "bulletItem" },
			],
		});
		expect(task.content!.map(block => block.type)).toEqual(["paragraph", "choice", "bulletList", "subtasks"]);
		expect(columns.content!.map(column => column.content![0].type)).toEqual(["bulletList", "paragraph"]);
	});

	it("writes a list of dashes right after another one with stars, so they do not join", () => {
		const item = (text: string) => ({ type: "bulletItem", content: [{ type: "text", text }] });
		const blocks = [{ type: "bulletList", content: [item("a")] }, { type: "bulletList", content: [item("b")] }, { type: "bulletList", content: [item("c")] }];
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: blocks } });

		expect(markdown).toBe("- a\n\n* b\n\n- c\n");
		expect(parseWorksheet(markdown).content.content).toEqual(blocks);
	});

	it("keeps text in a bullet that looks like a list or a choice literal", () => {
		const item = (text: string) => ({ type: "bulletItem", content: [{ type: "text", text }] });
		const list = { type: "bulletList", content: [item("[ ] not a choice"), item("1. not a list"), item("- not nested")] };
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [list] } });

		expect(markdown).toBe("- \\[ \\] not a choice\n- 1\\. not a list\n- \\- not nested\n");
		expect(parseWorksheet(markdown).content.content).toEqual([list]);
	});

	it.each([
		["with a nested list", "- First\n  - nested\n"],
		["with more than one paragraph in an item", "- First\n\n  More\n"],
		["mixed with choices", ":::task\n- [ ] Choice\n- Bullet\n:::\n"],
	])("keeps a bullet list %s as it is", (_, source) => {
		expect(JSON.stringify(parseWorksheet(source).content)).not.toContain("bullet");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes the icon and the speech bubble of styled blocks", () => {
		const source = ":::block{border=bubble background=yellow icon=idea}\nRemember the units.\n:::\n\n:::block{icon=warning align=center}\nCareful!\n:::\n\n:::task{border=bubble}\nAnswer.\n:::\n";

		expect(roundTrip(source)).toBe(source);
		const [bubble, warning, task] = parseWorksheet(source).content.content!;
		expect(bubble.attrs).toEqual({ border: "bubble", background: "yellow", pattern: null, icon: "idea", align: null });
		expect(warning.attrs).toEqual({ border: null, background: null, pattern: null, icon: "warning", align: "center" });
		expect(task.attrs).toMatchObject({ border: "bubble", icon: null });
	});

	it("reads an empty styled block as an empty box, so a speech bubble can be left blank", () => {
		const source = ":::block{border=bubble}\n\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0]).toMatchObject({ type: "box", attrs: { border: "bubble" }, content: [{ type: "paragraph" }] });
	});

	it("keeps the spaces at the start of a paragraph in a styled block, which would otherwise turn it into code", () => {
		const box = { type: "box", attrs: { border: "dashed" }, content: [{ type: "paragraph", content: [{ type: "text", text: "              5 + 4" }] }] };

		const source = serializeWorksheet({ meta: {}, content: { type: "doc", content: [box] } });

		expect(parseWorksheet(source).content.content).toEqual([{ ...box, attrs: expect.objectContaining(box.attrs) }]);
	});

	it("reads a gap with a time in it, which contains a colon", () => {
		const source = "The bus leaves at [[12:30]] and **[[13:45]]**.\n";

		expect(parseWorksheet(source).content.content![0].content!.filter(node => node.type === "gap").map(gap => gap.attrs!.answer)).toEqual(["12:30", "13:45"]);
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes a timeline with the date or time in bold before each entry", () => {
		const source = ":::timeline{color=purple}\n- **20.02.2017** Ausflug nach Leipzig\n- **08:00** Treffen auf dem *Schulgelände*\n- **[[10:00]]** Ankunft bei $\\frac{1}{2}$\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0]).toEqual({
			type: "timeline",
			attrs: { color: "purple" },
			content: [
				{ type: "timelineEntry", content: [{ type: "timelineTime", content: [{ type: "text", text: "20.02.2017" }] }, { type: "timelineText", content: [{ type: "text", text: "Ausflug nach Leipzig" }] }] },
				expect.anything(),
				expect.anything(),
			],
		});
	});

	it("reads and writes timelines inside tasks and columns and leaves out the default color", () => {
		const source = "::::task\nOrder the events.\n\n:::timeline\n- **1914** Start\n:::\n::::\n\n:::::columns\n::::column\n:::timeline{color=green}\n- **1** One\n:::\n::::\n\n::::column\nNext to it.\n::::\n:::::\n";

		expect(roundTrip(source)).toBe(source);
		expect(roundTrip(":::timeline{color=blue}\n- **1914** Start\n:::\n")).toBe(":::timeline\n- **1914** Start\n:::\n");
		const [task, columns] = parseWorksheet(source).content.content!;
		expect([task.content![1].type, columns.content![0].content![0].type]).toEqual(["timeline", "timeline"]);
	});

	it.each([
		["without a time", "- Ankunft", "- Ankunft"],
		["without a time and with bold text", "- **&nbsp;** **Wichtig:** Abfahrt", "- **&nbsp;** **Wichtig:** Abfahrt"],
		["empty", "-", "-"],
		["with text that looks like a heading", "- \\# eins", "- \\# eins"],
	])("writes an entry %s so that it reads back the same", (_, entry, written) => {
		const source = `:::timeline\n${entry}\n:::\n`;
		const content = parseWorksheet(source).content;

		expect(serializeWorksheet({ meta: {}, content })).toBe(`:::timeline\n${written}\n:::\n`);
		expect(parseWorksheet(serializeWorksheet({ meta: {}, content })).content).toEqual(content);
		expect(content.content![0].content![0].content![0].content).toBeUndefined();
	});

	it.each([
		["an unknown color", ":::timeline{color=black}\n- **1** One\n:::\n"],
		["other attributes", ":::timeline{size=large}\n- **1** One\n:::\n"],
		["a numbered list", ":::timeline\n1. **1** One\n:::\n"],
		["a task list", ":::timeline\n- [ ] **1** One\n:::\n"],
		["more than a list", ":::timeline\n- **1** One\n\nText\n:::\n"],
		["entries with more than one paragraph", ":::timeline\n- **1** One\n\n  More\n:::\n"],
	])("keeps a timeline with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes matching pairs with the order of the right boxes", () => {
		const source = ":::match{order=3,1,2}\n- $3a+2a$ → $5a$\n- ![Dog](/images/dog.png){height=2} → **Hund**\n- Katze → [[cat]]\n:::\n";
		const match = parseWorksheet(source).content.content![0];

		expect(roundTrip(source)).toBe(source);
		expect(match).toEqual({
			type: "match",
			attrs: { order: [3, 1, 2] },
			content: [
				{ type: "matchPair", content: [{ type: "matchLeft", content: [{ type: "math", attrs: { latex: "3a+2a" } }] }, { type: "matchRight", content: [{ type: "math", attrs: { latex: "5a" } }] }] },
				{ type: "matchPair", content: [{ type: "matchLeft", content: [{ type: "cellImage", attrs: { src: "/images/dog.png", alt: "Dog", height: 2 } }] }, { type: "matchRight", content: [{ type: "text", text: "Hund", marks: [{ type: "bold" }] }] }] },
				{ type: "matchPair", content: [{ type: "matchLeft", content: [{ type: "text", text: "Katze" }] }, { type: "matchRight", content: [{ type: "gap", attrs: { answer: "cat" } }] }] },
			],
		});
	});

	it("reads and writes matching pairs inside tasks and leaves out an order that keeps the right boxes in place", () => {
		const source = "::::task{points=2}\nMatch.\n\n:::match\n- a → b\n- c → d → e\n:::\n::::\n";

		expect(roundTrip(source)).toBe(source);
		expect(roundTrip(":::match{order=1,2}\n- a → b\n- c → d\n:::\n")).toBe(":::match\n- a → b\n- c → d\n:::\n");
		expect(parseWorksheet(source).content.content![0].content![1].content![1].content![1].content).toEqual([{ type: "text", text: "d → e" }]);
	});

	it.each([
		["empty boxes", "- →", "- →"],
		["an empty left box", "- → b", "- → b"],
		["a left box that looks like a heading", "- \\# a → b", "- \\# a → b"],
	])("writes a pair with %s so that it reads back the same", (_, pair, written) => {
		const content = parseWorksheet(`:::match\n${pair}\n:::\n`).content;

		expect(serializeWorksheet({ meta: {}, content })).toBe(`:::match\n${written}\n:::\n`);
		expect(parseWorksheet(serializeWorksheet({ meta: {}, content })).content).toEqual(content);
	});

	it.each([
		["a pair without an arrow", ":::match\n- a → b\n- c\n:::\n"],
		["an order with a number twice", ":::match{order=1,1}\n- a → b\n- c → d\n:::\n"],
		["an order with too few numbers", ":::match{order=1}\n- a → b\n- c → d\n:::\n"],
		["an order that is no list of numbers", ":::match{order=b,a}\n- a → b\n- c → d\n:::\n"],
		["other attributes", ":::match{size=large}\n- a → b\n:::\n"],
		["a numbered list", ":::match\n1. a → b\n:::\n"],
		["more than a list", ":::match\n- a → b\n\nText\n:::\n"],
	])("keeps matching pairs with %s as they are", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes a sticky note with its color and alignment", () => {
		const source = ":::note{color=pink align=right}\nDenk an die **Einheiten**!\n\nZweite Zeile\n:::\n";
		const note = parseWorksheet(source).content.content![0];

		expect(note.type).toBe("note");
		expect(note.attrs).toEqual({ color: "pink", align: "right" });
		expect(note.content!.map(paragraph => paragraph.type)).toEqual(["paragraph", "paragraph"]);
		expect(roundTrip(source)).toBe(source);
	});

	it("leaves out the default color of a sticky note and reads an empty one", () => {
		expect(roundTrip(":::note{color=yellow}\nHinweis\n:::\n")).toBe(":::note\nHinweis\n:::\n");
		expect(parseWorksheet(":::note\n:::\n").content.content![0]).toEqual({ type: "note", attrs: { color: "yellow", align: null }, content: [{ type: "paragraph" }] });
		expect(roundTrip(roundTrip(":::note\n:::\n"))).toBe(":::note\n\n:::\n");
	});

	it.each([
		["an unknown color", ":::note{color=black}\nHinweis\n:::\n"],
		["an unknown alignment", ":::note{align=left}\nHinweis\n:::\n"],
		["other attributes", ":::note{size=large}\nHinweis\n:::\n"],
		["a list", ":::note\n- Hinweis\n:::\n"],
		["an image", ":::note\n![Bild](/images/a.png)\n:::\n"],
	])("keeps a sticky note with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes solution steps with formulas, a list and a table inside a task and after it", () => {
		const source = "::::task{points=2}\nSolve $2x + 1 = 7$.\n\n1. Find $x$.\n\n:::solution\n$2x = 6$\n\n- Divide by 2: $x = 3$\n\n| x | 2x + 1 |\n| --- | --- |\n| 3 | 7 |\n:::\n::::\n\n:::solution\nCheck: $2 \\cdot 3 + 1 = 7$\n:::\n";
		const [task, after] = parseWorksheet(source).content.content!;

		expect(task.content!.map(block => block.type)).toEqual(["paragraph", "subtasks", "solution"]);
		expect(task.content![2].content!.map(block => block.type)).toEqual(["paragraph", "bulletList", "table"]);
		expect(after.type).toBe("solution");
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps blocks that solution steps cannot hold as they are inside them, so they still show only in the solution", () => {
		const source = ":::solution\n## Steps\n\n1. First\n2. Second\n:::\n";
		const solution = parseWorksheet(source).content.content![0];

		expect(solution.type).toBe("solution");
		expect(solution.content!.map(block => block.type)).toEqual(["raw", "raw"]);
		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(":::solution\n:::\n").content.content![0]).toEqual({ type: "solution", content: [{ type: "paragraph" }] });
	});

	it("reads and writes hints in and after a task with their print mode", () => {
		const source = "::::task\nRechne aus.\n\n:::hint{mode=card}\nDenk an die **Einheiten**.\n:::\n\n:::hint{mode=fold}\nErst kürzen.\n:::\n::::\n\n:::hint\nSchau ins Heft.\n:::\n";
		const [task, after] = parseWorksheet(source).content.content!;

		expect(task.content!.slice(1).map(hint => [hint.type, hint.attrs!.mode])).toEqual([["hint", "card"], ["hint", "fold"]]);
		expect([after.type, after.attrs]).toEqual(["hint", { mode: "upside" }]);
		expect(roundTrip(source)).toBe(source);
		expect(roundTrip(":::hint{mode=upside}\nTipp\n:::\n")).toBe(":::hint\nTipp\n:::\n");
	});

	it.each([
		["an unknown mode", ":::hint{mode=hidden}\nTipp\n:::\n"],
		["other attributes", ":::hint{color=pink}\nTipp\n:::\n"],
		["a list", ":::hint\n- Tipp\n:::\n"],
	])("keeps a hint with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes a point summary with the places Blattbauer fills in", () => {
		const source = ":::score{pass=9 background=none}\nDu hast :field von **:total** Punkten (bestanden bei :pass).\n\n:circle[] bestanden Datum: :field{fill}\n:::\n";
		const score = parseWorksheet(source).content.content![0];

		expect(score.type).toBe("score");
		expect(score.attrs).toEqual({ pass: "9", background: "none", align: null, size: null });
		expect(score.content![0].content!.map(node => node.type === "scoreElement" ? node.attrs!.kind : node.text))
			.toEqual(["Du hast ", "field", " von ", "total", " Punkten (bestanden bei ", "pass", ")."]);
		expect(score.content![0].content![3].marks).toEqual([{ type: "bold" }]);
		expect(score.content![1].content!.map(node => node.attrs?.kind ?? node.text ?? node.type)).toEqual(["circle", " bestanden Datum: ", "fill"]);
		expect(roundTrip(source)).toBe(source);
	});

	it("leaves out the default pass mark and keeps the summary places apart from the text after them", () => {
		expect(roundTrip(":::score{pass=50%}\n:total\n:::\n")).toBe(":::score\n:total\n:::\n");
		expect(roundTrip(":::score{pass=60%}\n:total{}P\n:::\n")).toBe(":::score{pass=60%}\n:total{}P\n:::\n");
		expect(parseWorksheet(":::score\n:total{}P\n:::\n").content.content![0].content![0].content!.map(node => node.attrs?.kind ?? node.text)).toEqual(["total", "P"]);
	});

	it("reads and writes the alignment and the small text size of a point summary", () => {
		const source = ":::score{pass=60% align=center size=small}\n:total\n:::\n\n:::score{align=right}\n:pass\n:::\n";
		const [centered, right] = parseWorksheet(source).content.content!;

		expect(centered.attrs).toEqual({ pass: "60%", background: null, align: "center", size: "small" });
		expect(right.attrs).toEqual({ pass: "50%", background: null, align: "right", size: null });
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps the text :total as text in a summary and the places as text outside of it", () => {
		const content = { type: "doc", content: [{ type: "score", attrs: { pass: "50%", background: null, align: null, size: null }, content: [{ type: "scoreLine", content: [{ type: "text", text: "Gesamt:total" }] }] }] };

		expect(serializeWorksheet({ meta: {}, content })).toBe(":::score\nGesamt\\:total\n:::\n");
		expect(parseWorksheet(":::score\nGesamt\\:total\n:::\n").content).toEqual(content);
		expect(parseWorksheet("Gesamt :total\n").content.content![0].content).toEqual([{ type: "text", text: "Gesamt :total" }]);
	});

	it.each([
		["a pass mark over 100%", ":::score{pass=120%}\n:total\n:::\n"],
		["an unknown pass mark", ":::score{pass=half}\n:total\n:::\n"],
		["an unknown background", ":::score{background=black}\n:total\n:::\n"],
		["other attributes", ":::score{color=red}\n:total\n:::\n"],
		["a large text size", ":::score{size=large}\n:total\n:::\n"],
		["an unknown alignment", ":::score{align=left}\n:total\n:::\n"],
		["a list", ":::score\n- :total\n:::\n"],
	])("keeps a point summary with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps a point summary inside a task as it is", () => {
		const source = "::::task\n:::score\n:total\n:::\n::::\n";

		expect(parseWorksheet(source).content.content![0].content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes grading scales with their own thresholds and the usual ones, also in columns", () => {
		const source = "::grades{scale=austria}\n\n::grades{scale=germany thresholds=90,80,65,50,25}\n\n::::columns\n:::column\n::grades{scale=germany}\n:::\n\n:::column\nNext to it.\n:::\n::::\n";
		const [austria, germany, columns] = parseWorksheet(source).content.content!;

		expect(austria).toEqual({ type: "gradingScale", attrs: { scale: "austria", thresholds: null } });
		expect(germany.attrs).toEqual({ scale: "germany", thresholds: [90, 80, 65, 50, 25] });
		expect(columns.content![0].content![0].type).toBe("gradingScale");
		expect(roundTrip(source)).toBe(source);
	});

	it.each([
		["no scale", "::grades\n"],
		["an unknown scale", "::grades{scale=france}\n"],
		["too few thresholds", "::grades{scale=austria thresholds=88,75,63}\n"],
		["thresholds that rise", "::grades{scale=austria thresholds=88,75,80,50}\n"],
		["a threshold over 100%", "::grades{scale=austria thresholds=120,75,63,50}\n"],
		["thresholds with a percent sign", "::grades{scale=austria thresholds=88%,75%,63%,50%}\n"],
		["other attributes", "::grades{scale=austria size=small}\n"],
		["a label", "::grades[Grades]{scale=austria}\n"],
	])("keeps a grading scale with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps a grading scale inside a task as it is", () => {
		const source = ":::task\n::grades{scale=austria}\n:::\n";

		expect(parseWorksheet(source).content.content![0].content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes stamp cards, leaving out the default settings", () => {
		const source = "::stampcard\n\n::stampcard{per=task columns=4}\n\n::stampcard{columns=2}\n";
		const [sheets, tasks, two] = parseWorksheet(source).content.content!;

		expect(sheets).toEqual({ type: "stampCard", attrs: { per: "sheet", columns: 3 } });
		expect(tasks.attrs).toEqual({ per: "task", columns: 4 });
		expect(two.attrs).toEqual({ per: "sheet", columns: 2 });
		expect(roundTrip(source)).toBe(source);
		expect(roundTrip("::stampcard{per=sheet columns=3}\n")).toBe("::stampcard\n");
	});

	it.each([
		["an unknown mode", "::stampcard{per=page}\n"],
		["one column", "::stampcard{columns=1}\n"],
		["five columns", "::stampcard{columns=5}\n"],
		["columns that are no whole number", "::stampcard{columns=2.5}\n"],
		["other attributes", "::stampcard{color=red}\n"],
		["a label", "::stampcard[Stations]\n"],
	])("keeps a stamp card with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps a stamp card inside a task as it is", () => {
		const source = ":::task\n::stampcard\n:::\n";

		expect(parseWorksheet(source).content.content![0].content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});

	it("writes the default number of rows of lines without any", () => {
		expect(roundTrip("::lines\n")).toBe("::lines{rows=3}\n");
	});

	it.each(["::lines{rows=0}", "::lines{rows=41}", "::lines{rows=2.5}", "::grid{rows=2 color=red}", "::lines[label]{rows=2}", "::mm{rows=41}", "::space{rows=0}"])("keeps %j as it is", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source + "\n")).toBe(source + "\n");
	});

	it("reads and writes images of the repository with their width, also inside tasks", () => {
		const source = "![Lever with weights](/images/lever-1a2b3c4d.png){width=50}\n\n:::task\nLabel the parts.\n\n![](/images/cell.jpg)\n:::\n";

		expect(roundTrip(source)).toBe(source);
		const [image, task] = parseWorksheet(source).content.content!;
		expect(image).toEqual({ type: "image", attrs: { src: "/images/lever-1a2b3c4d.png", alt: "Lever with weights", width: 50, height: null, align: null } });
		expect(task.content![1]).toEqual({ type: "image", attrs: { src: "/images/cell.jpg", alt: "", width: 100, height: null, align: null } });
	});

	it("reads and writes the height in cm and the alignment of images", () => {
		const source = "![](/images/a.png){height=4.5 align=center}\n\n![](/images/b.png){width=40 align=right}\n\n![](/images/c.png){height=12}\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content!.map(image => image.attrs)).toEqual([
			{ src: "/images/a.png", alt: "", width: 100, height: 4.5, align: "center" },
			{ src: "/images/b.png", alt: "", width: 40, height: null, align: "right" },
			{ src: "/images/c.png", alt: "", width: 100, height: 12, align: null },
		]);
	});

	it("reads and writes an image placeholder without a file", () => {
		const source = "![](){width=50}\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "image", attrs: { src: "", alt: "", width: 50, height: null, align: null } });
	});

	it("keeps the description of an image with brackets and stars", () => {
		const image = { type: "image", attrs: { src: "/images/a.png", alt: "A [bracket] *star*", width: 30, height: null, align: null } };
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [image] } });

		expect(parseWorksheet(markdown).content.content).toEqual([image]);
	});

	it.each([
		"![a](images/relative.png)",
		"![a](https://example.org/a.png)",
		"![a](/images/a.png \"title\")",
		"![a](/images/a.png){width=5}",
		"![a](/images/a.png){width=50} and text",
		"![a](/images/a.png){height=30}",
		"![a](/images/a.png){height=4.2}",
		"![a](/images/a.png){align=top}",
		"![a](/images/a.png){float=left}",
		"Text with ![a](/images/a.png)",
	])("keeps %j as text", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("paragraph");
		expect(parseWorksheet(roundTrip(source)).content).toEqual(parseWorksheet(source).content);
	});

	it("reads and writes QR codes, also inside tasks", () => {
		const source = "::qr{url=\"https://example.org/video\"}\n\n:::task\nWatch the video.\n\n::qr{url=\"https://example.org/a\"}\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "qr", attrs: { url: "https://example.org/video", size: "medium", caption: "", link: false, placement: "below" } });
	});

	it("reads and writes exercise sets with the settings of their kind, also inside tasks", () => {
		const source = "::exercises{kind=add max=100 count=12 columns=3 seed=42}\n\n:::task\nCalculate.\n\n::exercises{kind=multiply tables=2,5,10 count=10 columns=2 seed=4294967295}\n:::\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "exercises", attrs: { kind: "add", count: 12, columns: 3, seed: 42, max: 100 } });
		expect(roundTrip("::exercises{seed=7 kind=fractions}\n")).toBe("::exercises{kind=fractions max=10 count=12 columns=3 seed=7}\n");
	});

	it("reads and writes decimal places and the place of the gap only where they are not the default", () => {
		const source = "::exercises{kind=subtract max=50 decimals=2 gap=mixed count=12 columns=3 seed=42}\n\n::exercises{kind=divide tables=2,5 gap=first count=10 columns=2 seed=1}\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![0].attrs).toEqual({ kind: "subtract", count: 12, columns: 3, seed: 42, max: 50, decimals: 2, gap: "mixed" });
	});

	it("reads and writes mixed operations, patterns and the settings of the other kinds", () => {
		const source = [
			"::exercises{kind=add,subtract max=100 carry=without count=12 columns=3 seed=1}",
			"::exercises{kind=multiply tables=3 order=pattern change=both step=2 count=12 columns=3 seed=1}",
			"::exercises{kind=units quantity=time direction=up count=12 columns=3 seed=1}",
			"::exercises{kind=fractions ops=add,divide max=8 result=mixed count=12 columns=3 seed=1}",
			"::exercises{kind=percent max=200 find=rate rates=any count=12 columns=3 seed=1}",
			"::exercises{kind=divisibility max=100 find=primes count=12 columns=3 seed=1}",
		].join("\n\n") + "\n";

		expect(roundTrip(source)).toBe(source);
		expect(roundTrip("::exercises{kind=compare seed=1}\n")).toBe("::exercises{kind=compare max=100 count=12 columns=3 seed=1}\n");
	});

	it.each([
		"::exercises{kind=add max=100}",
		"::exercises{kind=power max=100 seed=1}",
		"::exercises{kind=add tables=2 seed=1}",
		"::exercises{kind=divide max=100 seed=1}",
		"::exercises{kind=multiply tables=0,5 seed=1}",
		"::exercises{kind=add max=100 count=0 seed=1}",
		"::exercises{kind=add max=100 columns=7 seed=1}",
		"::exercises{kind=add max=1 seed=1}",
		"::exercises{kind=add max=100 seed=1 color=red}",
		"::exercises{kind=add max=100 decimals=3 seed=1}",
		"::exercises{kind=add max=100 decimals=0 seed=1}",
		"::exercises{kind=multiply tables=2 decimals=1 seed=1}",
		"::exercises{kind=add max=100 gap=result seed=1}",
		"::exercises{kind=add max=100 gap=third seed=1}",
		"::exercises{kind=fractions max=10 gap=first seed=1}",
		"::exercises{kind=add,add max=100 seed=1}",
		"::exercises{kind=basic max=100 seed=1}",
		"::exercises{kind=add max=100 carry=with order=pattern seed=1}",
		"::exercises{kind=add,subtract max=100 order=pattern seed=1}",
		"::exercises{kind=units quantity=time decimals=yes seed=1}",
		"::exercises{kind=fractions ops=\"\" seed=1}",
		"::exercises{kind=shift factors=10,10 seed=1}",
	])("keeps the exercise set %j with settings Blattbauer does not know as it is", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(`${source}\n`);
	});

	it("reads and writes the caption, the shown link and the placement of QR codes", () => {
		const source = "::qr{url=\"https://example.org/a\" caption=\"Link1: Interaktive Erklärung: Dreiecke beschriften\" link placement=right size=small}\n\n::qr{url=\"https://example.org/b\" link}\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content!.map(qr => qr.attrs)).toEqual([
			{ url: "https://example.org/a", size: "small", caption: "Link1: Interaktive Erklärung: Dreiecke beschriften", link: true, placement: "right" },
			{ url: "https://example.org/b", size: "medium", caption: "", link: true, placement: "below" },
		]);
		expect(roundTrip("::qr{size=large placement=below url=\"https://example.org/c\" caption=\"\"}\n")).toBe("::qr{url=\"https://example.org/c\" size=large}\n");
	});

	it.each(["Line one\nline two", "Say \"hi\" & <b>wave</b>", "A literal &#10; and &amp; {x}", "\n"])("keeps the caption %j of a QR code", caption => {
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "qr", attrs: { url: "https://a.org", caption } }] } });

		expect(markdown.trimEnd().split("\n")).toHaveLength(1);
		expect(parseWorksheet(markdown).content.content).toEqual([{ type: "qr", attrs: { url: "https://a.org", size: "medium", caption, link: false, placement: "below" } }]);
	});

	it("writes line breaks in the caption of a QR code as character references", () => {
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "qr", attrs: { url: "https://a.org", caption: "Link 1:\nVideo" } }] } });

		expect(markdown).toBe("::qr{url=\"https://a.org\" caption=\"Link 1:&#10;Video\"}\n");
	});

	it("reads and writes the size of QR codes and leaves out the default size", () => {
		const source = "::qr{url=\"https://example.org/a\" size=small}\n\n::qr{url=\"https://example.org/b\" size=large}\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content!.map(qr => qr.attrs!.size)).toEqual(["small", "large"]);
		expect(roundTrip("::qr{url=\"https://example.org/c\" size=medium}\n")).toBe("::qr{url=\"https://example.org/c\"}\n");
	});

	it.each(["https://example.org/?a=1&b=2", "https://example.org/?q=\"quoted\"&amp;", "https://example.org/{x} y"])("keeps the link %j of a QR code", url => {
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [{ type: "qr", attrs: { url } }] } });

		expect(parseWorksheet(markdown).content.content).toEqual([{ type: "qr", attrs: { url, size: "medium", caption: "", link: false, placement: "below" } }]);
	});

	it.each([
		"::qr",
		"::qr{url=\"\"}",
		"::qr{url=\"https://a.org\" size=2}",
		"::qr{url=\"https://a.org\" color=red}",
		"::qr[label]{url=\"https://a.org\"}",
		"::qr{url=\"https://a.org\" placement=left}",
		"::qr{url=\"https://a.org\" link=yes}",
	])("keeps %j as it is", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
	});

	it("reads and writes figures as their lines, also inside tasks", () => {
		const figure = "A = (0, 0)\nB = (4, 0)\nC = (1.5, 3)\n\n- not a list *nor emphasis*\ntriangle A B C sides\nangle B A C \"?\" solution=\"60°\"\narc A 2 -30° 60° color=red";
		const source = `:::figure\n${figure}\n:::\n\n::::task\nName the triangle.\n\n:::figure\nray S 0°\n:::\n::::\n`;

		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "figure", attrs: { source: figure } });
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes written calculations one exercise per line, also inside tasks", () => {
		const source = ":::arithmetic\n347 + 285\n802 - 469\n:::\n\n::::task\nCalculate.\n\n:::arithmetic\n56 · 34\n936 : 4\n:::\n::::\n";

		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "arithmetic", attrs: { source: "347 + 285\n802 - 469" } });
		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(":::arithmetic{size=large}\n1 + 1\n:::\n").content.content![0].type).toBe("raw");
	});

	it("reads and writes charts in figures as their lines", () => {
		const figure = "barchart yname=\"Anzahl\"\nMo: 12\n\"Klasse 5a\": [[2,5]] color=red\n\ntree\nA: $\\frac{1}{2}$\nA/B: [[0.4]] solution\n\nvenn A B\nA B: 1; 2\noutside: 3";
		const source = `:::figure\n${figure}\n:::\n`;

		expect(parseWorksheet(source).content.content![0]).toEqual({ type: "figure", attrs: { source: figure } });
		expect(roundTrip(source)).toBe(source);
	});

	it("keeps a figure with options as it is", () => {
		expect(parseWorksheet(":::figure{width=4}\nray S 0°\n:::\n").content.content![0].type).toBe("raw");
	});

	it("reads and writes primary maths formats, also inside tasks", () => {
		const source = [
			"::hundred{hide=\"4 17 99\"}",
			"::placevalue{places=4 decimals=2 rows=3 numbers=\"3045 12.5\" hide=\"0 1\"}",
			"::numberwall{base=\"4 7 2\" hide=\"3 4 5\"}",
			"::chain{start=5 ops=\"+3 *2 -6 :2\" hide=\"1 2 3 4\"}",
			"::triangle{inner=\"4 7 9\" hide=\"3 4 5\"}",
			"::magic{numbers=\"2 7 6 9 5 1 4 3 8\" hide=\"1 3\"}",
			"::fraction{shape=circle parts=8 shaded=3 hide}",
			"::clock{time=3:45 hide}",
			":::task\nWhat time is it?\n\n::clock{time=12:05}\n\n::hundred\n:::",
		].join("\n\n") + "\n";

		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(source).content.content![2]).toEqual({ type: "maths", attrs: { kind: "numberwall", data: { base: "4 7 2", hide: "3 4 5" } } });
		expect(parseWorksheet(source).content.content![8].content![1]).toEqual({ type: "maths", attrs: { kind: "clock", data: { time: "12:05" } } });
	});

	it.each([
		"::hundred{hide=\"100\"}",
		"::hundred{size=large}",
		"::placevalue{places=2 decimals=0 rows=1 numbers=345}",
		"::placevalue{places=4 decimals=0 rows=1 numbers=\"1 2\"}",
		"::numberwall{base=4}",
		"::chain{start=5 ops=\":0\"}",
		"::triangle{inner=\"1 2\"}",
		"::magic{numbers=\"1 2 3\"}",
		"::fraction{shape=bar parts=4 shaded=5}",
		"::fraction{shape=bar parts=4 shaded=1 hide=\"0\"}",
		"::clock{time=25:00}",
	])("keeps the maths format %j that it cannot draw as it is", source => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
	});

	it("reads and writes tables with a header row, also inside tasks", () => {
		const source = "| Fraction | Decimal |\n| --- | --- |\n| $\\frac{1}{2}$ | **0.5** |\n\n:::task{points=2}\nComplete the table.\n\n| x | 2x |\n| --- | --- |\n| 3 | [[6]] |\n:::\n";

		expect(roundTrip(source)).toBe(source);
		const [table, task] = parseWorksheet(source).content.content!;
		expect(table.content!.map(row => row.content!.map(cell => cell.type))).toEqual([["tableHeader", "tableHeader"], ["tableCell", "tableCell"]]);
		expect(table.content![1].content![1].content).toEqual([{ type: "paragraph", content: [{ type: "text", text: "0.5", marks: [{ type: "bold" }] }] }]);
		expect(task.content![1].type).toBe("table");
	});

	it("reads and writes tables without a highlighted first row, also inside tasks", () => {
		const source = ":::table{header=none}\n| 1 | 2 |\n| --- | --- |\n| 3 | 4 |\n:::\n\n::::task\nAdd them.\n\n:::table{header=none}\n| a | b |\n| --- | --- |\n:::\n::::\n";

		expect(roundTrip(source)).toBe(source);
		const [table, task] = parseWorksheet(source).content.content!;
		expect(table.content!.map(row => row.content!.map(cell => cell.type))).toEqual([["tableCell", "tableCell"], ["tableCell", "tableCell"]]);
		expect(task.content![1].content![0].content![0].type).toBe("tableCell");
	});

	it.each([
		":::table{header=none x=1}\n| 1 |\n| --- |\n:::",
		":::table{header=bold}\n| 1 |\n| --- |\n:::",
		":::table{header=none}\n| 1 |\n| --- |\n\nText\n:::",
	])("keeps the unknown table container %j as it is", source => {
		expect(parseWorksheet(source).content.content![0].type).not.toBe("table");
		expect(roundTrip(source)).toBe(`${source}\n`);
	});

	it("writes tables in one style and fills short rows with empty cells", () => {
		expect(roundTrip("|a|b|\n|-|-|\n|1|\n")).toBe("| a | b |\n| --- | --- |\n| 1 |  |\n");
	});

	it("keeps escaped pipes in code of a cell without escaping them twice", () => {
		const source = "| `a\\|b` |\n| --- |\n";

		expect(roundTrip(source)).toBe(source);
	});

	it("escapes pipes in cells, also inside formulas", () => {
		const cell = (type: string, content: object[]) => ({ type, content: [{ type: "paragraph", content }] });
		const table = {
			type: "table",
			content: [
				{ type: "tableRow", content: [cell("tableHeader", [{ type: "text", text: "a|b" }])] },
				{ type: "tableRow", content: [cell("tableCell", [{ type: "math", attrs: { latex: "|x|" } }])] },
			],
		};
		const markdown = serializeWorksheet({ meta: {}, content: { type: "doc", content: [table] } });

		expect(markdown).toBe("| a\\|b |\n| --- |\n| $\\|x\\|$ |\n");
		expect(parseWorksheet(markdown).content.content).toEqual([table]);
	});

	it("starts an empty file with an empty paragraph", () => {
		expect(parseWorksheet("").content).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
	});

	it("keeps the details of a worksheet unchanged", () => {
		const source = "---\ntitle: Fractions\ngrade: 6\ndifficulty: 2\ntopics:\n  - Fractions\n  - Addition\ndescription: Before the test.\n---\n\nText.\n";
		expect(roundTrip(source)).toBe(source);
	});
});

describe("reading only the front matter", () => {
	it("reads the same details as the full parser", () => {
		expect(readMeta(example)).toEqual(parseWorksheet(example).meta);
	});

	it("reads lists and numbers", () => {
		expect(readMeta("---\ngrade: 6\ntopics: [Fractions, Addition]\n---\nText")).toEqual({ grade: 6, topics: ["Fractions", "Addition"] });
	});

	it("does not end the front matter at dashes inside a value", () => {
		expect(readMeta("---\ndescription: a --- b\n---\n")).toEqual({ description: "a --- b" });
	});

	it.each([
		["no front matter", "## Heading\n"],
		["an empty front matter", "---\n---\n"],
		["broken YAML", "---\ntitle: [\n---\n"],
		["a list instead of keys", "---\n- a\n---\n"],
	])("returns nothing for %s", (_, source) => {
		expect(readMeta(source)).toEqual({});
	});
});

describe("self-check", () => {
	it("reads and writes a solution word with its answer = letter pairs and its seed", () => {
		const source = ":::selfcheck{mode=word seed=42}\n- 42 = L\n- $\\frac{1}{2}$ = Ö\n- x = 3 = S\n:::\n";

		expect(parseWorksheet(source).content.content![0]).toEqual({
			type: "selfCheck",
			attrs: { mode: "word", seed: 42, pairs: [{ answer: "42", letter: "L" }, { answer: "$\\frac{1}{2}$", letter: "Ö" }, { answer: "x = 3", letter: "S" }], extras: [], tasks: "" },
		});
		expect(roundTrip(source)).toBe(source);
	});

	it("reads and writes an answer pool with its extra wrong answers, also escaped ones and none", () => {
		const source = ":::selfcheck{seed=7}\n- 99\n- \\*13\n- 1\\. Place\n:::\n";

		expect(parseWorksheet(source).content.content![0].attrs).toEqual({ mode: "pool", seed: 7, pairs: [], extras: ["99", "*13", "1. Place"], tasks: "" });
		expect(roundTrip(source)).toBe(source);
		expect(roundTrip(":::selfcheck{seed=7}\n\n:::\n")).toBe(":::selfcheck{seed=7}\n\n:::\n");
		expect(roundTrip(":::selfcheck\n- 5\n:::\n")).toBe(":::selfcheck{seed=1}\n- 5\n:::\n");
	});

	it("reads and writes the tasks an answer pool collects its gaps from", () => {
		const source = ":::selfcheck{seed=7 tasks=1-3,5}\n- 99\n:::\n";

		expect(parseWorksheet(source).content.content![0].attrs).toMatchObject({ mode: "pool", tasks: "1-3,5" });
		expect(roundTrip(source)).toBe(source);
		expect(parseWorksheet(":::selfcheck{seed=3 tasks=2-3}\n\n:::\n").content.content![0].type).toBe("selfCheck");
		expect(parseWorksheet(":::task\n[[1]]\n:::\n\n:::selfcheck{seed=3 tasks=2-3}\n\n:::\n").content.content![1].type).toBe("selfCheck");
	});

	it.each([
		["an unknown mode", ":::selfcheck{mode=quiz seed=1}\n:::\n"],
		["a seed that is no number", ":::selfcheck{seed=abc}\n:::\n"],
		["tasks that are no numbers", ":::selfcheck{seed=1 tasks=a-b}\n:::\n"],
		["a pair without a letter", ":::selfcheck{mode=word seed=1}\n- 42\n:::\n"],
		["styled text", ":::selfcheck{seed=1}\n- **13**\n:::\n"],
		["more than a list", ":::selfcheck{seed=1}\nText\n:::\n"],
	])("keeps a self-check with %s as it is", (_, source) => {
		expect(parseWorksheet(source).content.content![0].type).toBe("raw");
		expect(roundTrip(source)).toBe(source);
	});
});
