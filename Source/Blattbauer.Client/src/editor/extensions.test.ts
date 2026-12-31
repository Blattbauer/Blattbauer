// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { extensions, gradeRanges, printDifficulty, shuffled } from "./extensions";
import { setImageSource } from "./images";

addMissingBrowserApis();

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function load(source: string): Editor {
	editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
	return editor;
}

const throughEditor = (source: string) => serializeWorksheet({ meta: {}, content: load(source).getJSON() });

describe("editor schema", () => {
	it.each([
		[
			"styled blocks and columns",
			":::block{border=line background=yellow}\n## Remember\n\nA fraction has two parts.\n:::\n\n:::::columns\n::::column\n:::task{points=1 border=dashed}\nSimplify $\\frac{6}{8}$.\n:::\n::::\n\n::::column\nInfo next to it.\n::::\n:::::\n",
		],
		[
			"tables, also inside tasks and with formulas and gaps",
			"| Fraction | Decimal |\n| --- | --- |\n| $\\frac{1}{2}$ | **0.5** |\n\n:::task{points=2}\nComplete the table.\n\n| x | 2x |\n| --- | --- |\n| 3 | [[6]] |\n:::\n",
		],
		[
			"columns inside tasks",
			":::::task{points=3}\nCompare.\n\n::::columns{widths=60,40}\n:::column\n1. First\n2. Second\n\n::lines{rows=2}\n:::\n\n:::column\n![A](/images/a.png)\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n:::\n::::\n:::::\n",
		],
		[
			"tables, images and writing lines in styled blocks",
			":::block{border=line}\n| x | y |\n| --- | --- |\n| 1 | 2 |\n\n![A](/images/a.png)\n\n::lines{rows=2}\n:::\n",
		],
		[
			"written calculations, also inside tasks and columns",
			":::arithmetic\n347 + 285\n936 : 4\n:::\n\n::::::task\nCalculate.\n\n:::::columns\n::::column\n:::arithmetic\n56 · 34\n:::\n::::\n\n::::column\nInfo.\n::::\n:::::\n::::::\n",
		],
		[
			"solution steps with formulas, lists and tables, inside tasks and after them",
			"::::task\nSolve $2x = 6$.\n\n:::solution\n$x = \\frac{6}{2} = 3$\n\n- Check: $2 \\cdot 3 = 6$\n\n| x | 2x |\n| --- | --- |\n| 3 | 6 |\n:::\n::::\n\n:::solution\nAnother way.\n:::\n",
		],
		[
			"page breaks",
			"Page one.\n\n::pagebreak\n\nPage two.\n",
		],
		[
			"links, also around styled text and as addresses",
			"See [Link 1: **Video**](https://example.org/v?a=1&b=2) or <https://example.org/more>.\n",
		],
		[
			"line breaks and answer circles, also in tables",
			"First<br>**second** line.\n\n| Ich kann… | sehr gut | gut |\n| --- | --- | --- |\n| **Winkel**<br>ergänzen.<br><br>[[180°]] | :circle[] | :circle[] |\n",
		],
		[
			"text styles around gaps and formulas",
			"A :u[line], :mark[marker], :color[red **bold** [[gap]]]{c=red}, :large[big $x$] and :color[:small[tiny]]{c=blue}.\n",
		],
	])("keeps %s unchanged when they pass through the editor", (_, source) => {
		expect(throughEditor(source)).toBe(source);
		expect(() => editor!.state.doc.check()).not.toThrow();
	});

	it("shows block and text styles as data attributes that the style sheet colors", () => {
		const dom = load(":::block{border=bold}\nBoxed\n:::\n\n:::task{background=blue}\nA :color[red]{c=red} :large[word].\n:::\n").view.dom;

		expect(dom.querySelector(".box")?.getAttribute("data-border")).toBe("bold");
		expect(dom.querySelector<HTMLElement>(".task")?.dataset.background).toBe("blue");
		expect(dom.querySelector(".text-color")?.getAttribute("data-color")).toBe("red");
		expect(dom.querySelector(".text-size")?.getAttribute("data-size")).toBe("large");
	});

	it("shows the icon and the speech bubble of a box as data attributes that the style sheet draws", () => {
		const dom = load(":::block{border=bubble icon=question}\nWhy?\n:::\n").view.dom;

		expect(dom.querySelector<HTMLElement>(".box")?.dataset).toMatchObject({ border: "bubble", icon: "question" });
	});

	it("keeps the style of a task when its points change", () => {
		const points = load(":::task{points=1 border=line}\nDo it.\n:::\n").view.dom.querySelector<HTMLInputElement>(".task-points")!;

		points.value = "3";
		points.dispatchEvent(new Event("change"));

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe(":::task{points=3 border=line}\nDo it.\n:::\n");
	});

	it("keeps writing lines and grids unchanged when they pass through the editor", () => {
		const source = "::lines{rows=4}\n\n:::task{points=2}\nShow your work.\n\n::grid{rows=8}\n:::\n";

		expect(throughEditor(source)).toBe(source);
	});

	it("sizes writing lines by their rows and changes them in the rows field", () => {
		const dom = load("::grid{rows=8}\n").view.dom;
		const lines = dom.querySelector<HTMLElement>(".lines")!;
		const rows = lines.querySelector<HTMLInputElement>(".lines-rows")!;

		expect(lines.dataset.kind).toBe("grid");
		expect(lines.style.getPropertyValue("--rows")).toBe("8");

		rows.value = "99";
		rows.dispatchEvent(new Event("change"));

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe("::grid{rows=40}\n");
		expect(lines.style.getPropertyValue("--rows")).toBe("40");
	});

	it("changes the kind of writing space and keeps it about as high", () => {
		const dom = load("::lines{rows=5}\n").view.dom;
		const kind = (name: string) => dom.querySelector<HTMLButtonElement>(`.lines-tools [data-kind=${name}]`)!;

		kind("grid").click();

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe("::grid{rows=9}\n");
		expect(kind("grid").getAttribute("aria-pressed")).toBe("true");
		expect(kind("lines").getAttribute("aria-pressed")).toBe("false");
	});

	it("keeps millimetre paper and empty space unchanged and shows them by their kind", () => {
		const source = "::mm{rows=6}\n\n:::task\nDraw it.\n\n::space{rows=4}\n:::\n";

		expect(throughEditor(source)).toBe(source);
		expect([...editor!.view.dom.querySelectorAll<HTMLElement>(".lines")].map(lines => `${lines.dataset.kind} ${lines.style.getPropertyValue("--rows")}`))
			.toEqual(["mm 6", "space 4"]);
	});

	it("keeps gaps without an answer unchanged and shows them as lines in text, subtasks and table cells", () => {
		const source = "Name: :line[]\n\n:::task\n1. Because :line[]\n:::\n\n| Word | Meaning |\n| --- | --- |\n| Hund | :line[] |\n";

		expect(throughEditor(source)).toBe(source);
		expect([...editor!.view.dom.querySelectorAll(".gap.blank")].map(line => line.parentElement!.tagName)).toEqual(["P", "P", "P"]);
		expect(editor!.view.dom.querySelector(".subtask .gap.blank")).not.toBeNull();
	});

	it("keeps the width and formulas of gaps unchanged and shows the formulas with KaTeX", () => {
		const source = "Sum: [[$\\frac{5}{6}$]]{width=3} and [[x]].\n";

		expect(throughEditor(source)).toBe(source);
		const [formula, plain] = editor!.view.dom.querySelectorAll<HTMLElement>(".gap");
		expect(formula.querySelector(".katex")).not.toBeNull();
		expect([formula.dataset.width, formula.style.getPropertyValue("--gap-width")]).toEqual(["3", "3cm"]);
		expect([plain.textContent, plain.dataset.width]).toEqual(["x", undefined]);
	});

	it("shows the constants the visual formula editor writes, like i and e, instead of an error", () => {
		const source = "Euler: $\\imaginaryI\\exponentialE\\pi$\n";

		expect(throughEditor(source)).toBe(source);
		expect(editor!.view.dom.querySelector(".katex-html")?.textContent).toBe("ieπ");
	});

	it("sets the width of a gap without an answer and gives it an answer in its popover", async () => {
		load(":::timeline\n- **1914** :line[]\n:::\n");
		const line = editor!.view.dom.querySelector<HTMLElement>(".gap.blank")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		const edit = async (answer: string, width: string) => {
			line.click();
			const [input, cm] = [...document.querySelectorAll(".value-popover")].at(-1)!.querySelectorAll("input");
			input.value = answer;
			cm.value = width;
			cm.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
			await new Promise(resolve => setTimeout(resolve));
		};

		await edit("", "4.3");
		expect(markdown()).toBe(":::timeline\n- **1914** :line[]{width=4.5}\n:::\n");
		expect([line.dataset.width, line.classList.contains("blank")]).toEqual(["4.5", true]);

		await edit("War", "");
		expect(markdown()).toBe(":::timeline\n- **1914** [[War]]\n:::\n");
		expect([line.dataset.width, line.classList.contains("blank")]).toEqual([undefined, false]);
	});

	it("changes the answer and the width of a gap in its popover", async () => {
		load("Capital: [[Berlin]].\n");
		const gap = editor!.view.dom.querySelector<HTMLElement>(".gap")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		const edit = async (answer: string, width: string) => {
			gap.click();
			const [input, cm] = [...document.querySelectorAll(".value-popover")].at(-1)!.querySelectorAll("input");
			input.value = answer;
			cm.value = width;
			cm.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
			await new Promise(resolve => setTimeout(resolve));
		};

		await edit("Paris", "4.3");
		expect(markdown()).toBe("Capital: [[Paris]]{width=4.5}.\n");
		expect(gap.style.getPropertyValue("--gap-width")).toBe("4.5cm");

		await edit("$x^2$", "");
		expect(markdown()).toBe("Capital: [[$x^2$]].\n");
		expect(gap.dataset.width).toBeUndefined();
	});

	it("leaves out the line of a gap with the checkbox in its popover", async () => {
		load("Capital: [[Berlin]].\n");
		const gap = editor!.view.dom.querySelector<HTMLElement>(".gap")!;
		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		const toggle = async () => {
			gap.click();
			const popover = [...document.querySelectorAll(".value-popover")].at(-1)!;
			popover.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
			popover.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
			await new Promise(resolve => setTimeout(resolve));
		};

		await toggle();
		expect(markdown()).toBe("Capital: [[Berlin]]{noline}.\n");
		expect(gap.dataset.line).toBe("none");

		await toggle();
		expect(markdown()).toBe("Capital: [[Berlin]].\n");
		expect(gap.dataset.line).toBeUndefined();
	});

	it("keeps QR codes unchanged and draws them, or says why it cannot", () => {
		const source = "::qr{url=\"https://example.org/video\"}\n\n:::task\nWatch.\n\n::qr{url=\"https://example.org/" + "x".repeat(3000) + "\"}\n:::\n";

		expect(throughEditor(source)).toBe(source);
		const [short, long] = editor!.view.dom.querySelectorAll(".qr > span");
		expect(short.querySelector("svg")).not.toBeNull();
		expect(short.getAttribute("title")).toBe("https://example.org/video");
		expect(long.textContent).toBe("This link is too long for a QR code.");
	});

	it("keeps images unchanged and sets their height in steps of half a cm and their alignment", async () => {
		setImageSource(async path => path === "/images/a.png" ? new Uint8Array([1]) : undefined);
		const source = "![Lever](/images/a.png){width=50}\n\n:::task\nLabel it.\n\n![](/images/missing.png)\n:::\n";
		expect(throughEditor(source)).toBe(source);
		const [image, missing] = editor!.view.dom.querySelectorAll<HTMLElement>(".image");
		await new Promise(resolve => setTimeout(resolve));

		expect(image.querySelector<HTMLElement>(".image-frame")!.style.width).toBe("50%");
		expect(image.querySelector("img")!.getAttribute("src")).toMatch(/^blob:/);
		expect(missing.classList.contains("missing")).toBe(true);

		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		image.querySelector("img")!.getBoundingClientRect = () => new DOMRect(0, 100, 400, 300);
		image.querySelector(".image-resize")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientY: 100 + 4.3 * 96 / 2.54 }));
		window.dispatchEvent(new MouseEvent("pointerup"));
		expect(markdown()).toMatch(/^!\[Lever\]\(\/images\/a\.png\)\{height=4\.5\}\n/);

		image.querySelector<HTMLButtonElement>("[data-align=center]")!.click();
		const height = image.querySelector<HTMLInputElement>(".image-height")!;
		expect(height.value).toBe("4.5");
		expect([height.getAttribute("aria-label"), height.parentElement!.title, height.parentElement!.textContent]).toEqual(["Height (cm)", "Height (cm)", "Height  cm"]);
		height.value = "40";
		height.dispatchEvent(new Event("change"));
		expect(markdown()).toMatch(/^!\[Lever\]\(\/images\/a\.png\)\{height=25 align=center\}\n/);
		expect(image.querySelector("[data-align=center]")!.getAttribute("aria-pressed")).toBe("true");

		height.value = "";
		height.dispatchEvent(new Event("change"));
		image.querySelector<HTMLButtonElement>("[data-align=left]")!.click();
		expect(markdown()).toMatch(/^!\[Lever\]\(\/images\/a\.png\)\n/);
	});

	it("shows a placeholder with the file name for a missing image until it can be read", async () => {
		setImageSource(async () => undefined);
		const source = "![Map](/images/maps/europe.png){width=40}\n\n![](/images/b.png){height=3.5}\n";
		expect(throughEditor(source)).toBe(source);
		const [image, tall] = editor!.view.dom.querySelectorAll<HTMLElement>(".image");
		await new Promise(resolve => setTimeout(resolve));

		expect(image.classList.contains("missing")).toBe(true);
		expect(image.querySelector(".image-missing span")!.textContent).toBe("Image missing\neurope.png");
		expect(image.querySelector<HTMLElement>(".image-frame")!.style.width).toBe("40%");
		expect(tall.querySelector<HTMLElement>(".image-missing")!.style.height).toBe("3.5cm");

		setImageSource(async () => new Uint8Array([1]));
		image.querySelector<HTMLButtonElement>("[data-align=center]")!.click();
		await new Promise(resolve => setTimeout(resolve));

		expect(image.classList.contains("missing")).toBe(false);
		expect(image.querySelector("img")!.getAttribute("src")).toMatch(/^blob:/);
	});

	it("lays out the columns side by side with their blocks below each other", () => {
		const dom = load(":::::columns\n::::column\n:::task\nLeft\n:::\n\nBelow.\n::::\n\n::::column\n:::task\nRight\n:::\n::::\n:::::\n").view.dom;

		expect([...dom.querySelectorAll(".columns > .column")].map(column => [...column.children].map(block => (block.querySelector(".task-body") ?? block).textContent))).toEqual([["Left", "Below."], ["Right"]]);
	});

	it("keeps the widths of tables and columns unchanged when they pass through the editor", () => {
		const source = ":::table{widths=20,60,20}\n| M | Task | Done |\n| --- | --- | --- |\n| M01 | Read. |  |\n:::\n\n::::columns{widths=15,85}\n:::column\nM\n:::\n\n:::column\nTriangles\n:::\n::::\n";

		expect(throughEditor(source)).toBe(source);
		const dom = editor!.view.dom;
		expect([...dom.querySelectorAll<HTMLElement>("col")].map(col => col.style.width)).toEqual(["20%", "60%", "20%"]);
		expect(dom.querySelector<HTMLElement>(".columns")!.style.gridTemplateColumns).toBe("minmax(0px, 15fr) minmax(0px, 85fr)");
	});

	it("writes the percent widths of a table once a column border was dragged", () => {
		const dom = load("| A | B |\n| --- | --- |\n| 1 | 2 |\n").view.dom;
		const tr = editor!.state.tr;
		editor!.state.doc.descendants((node, pos) => {
			if (node.type.name === "tableHeader" || node.type.name === "tableCell") {
				tr.setNodeAttribute(pos, "colwidth", node.textContent === "A" || node.textContent === "1" ? [170] : null);
			}
		});
		editor!.view.dispatch(tr);

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe(":::table{widths=25,75}\n| A | B |\n| --- | --- |\n| 1 | 2 |\n:::\n");
		expect([...dom.querySelectorAll<HTMLElement>("col")].map(col => col.style.width)).toEqual(["25%", "75%"]);
	});

	it("sets the widths of all columns a cell spans", () => {
		const cell = (text: string, colspan = 1) => ({ type: "tableCell", attrs: { colspan }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
		load("");
		editor!.commands.setContent({ type: "doc", content: [{ type: "table", content: [
			{ type: "tableRow", content: [cell("AB", 2), cell("C")] },
			{ type: "tableRow", content: [cell("1"), cell("2"), cell("3")] },
		] }] });
		const widths = () => editor!.state.doc.child(0).children.map(row => row.children.map(cell => cell.attrs.colwidth));

		editor!.commands.setTextSelection(4);

		editor!.commands.equalColumnWidths();
		expect(widths()).toEqual([[[227, 227], [227]], [[227], [227], [227]]]);

		editor!.commands.setColumnWidth(9);
		expect(widths()).toEqual([[[340, 170], [170]], [[340], [170], [170]]]);
	});

	it("changes the widths of columns by dragging the handle between them, in whole percent", () => {
		const dom = load("::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n").view.dom;
		const columns = dom.querySelector<HTMLElement>(".columns")!;
		columns.getBoundingClientRect = () => new DOMRect(100, 0, 1000, 200);
		const handle = dom.querySelector(".column-handle")!;

		handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 600 }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientX: 401 }));
		expect(columns.style.gridTemplateColumns).toBe("minmax(0px, 30fr) minmax(0px, 70fr)");
		window.dispatchEvent(new MouseEvent("pointermove", { clientX: 1090 }));
		window.dispatchEvent(new MouseEvent("pointerup", {}));

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe("::::columns{widths=95,5}\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n");
	});

	it("keeps the widths of columns when a block is added to a column and forgets them when a column is added", () => {
		load("::::columns{widths=30,70}\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n");
		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

		editor!.commands.insertContentAt(editor!.state.doc.child(0).nodeSize - 2, paragraph("Below"));
		expect(markdown()).toBe("::::columns{widths=30,70}\n:::column\nLeft\n:::\n\n:::column\nRight\n\nBelow\n:::\n::::\n");

		editor!.commands.insertContentAt(editor!.state.doc.child(0).nodeSize - 1, { type: "column", content: [paragraph("Third")] });
		expect(markdown()).toBe("::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n\nBelow\n:::\n\n:::column\nThird\n:::\n::::\n");
	});
});

describe("task title", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	const titleEnd = () => 2 + editor!.state.doc.child(0).child(0).content.size;
	const textStart = () => 1 + editor!.state.doc.child(0).child(0).nodeSize + 1;

	it("shows the title first in the task's body and a task without one unchanged", () => {
		expect(throughEditor(":::task{points=3 title=\"Koordinaten ablesen\"}\nRead the points.\n:::\n")).toBe(":::task{points=3 title=\"Koordinaten ablesen\"}\nRead the points.\n:::\n");
		expect([...editor!.view.dom.querySelector(".task-body")!.children].map(child => [child.className, child.textContent])).toEqual([["task-title", "Koordinaten ablesen"], ["", "Read the points."]]);

		load(":::task{points=3}\nRead the points.\n:::\n");
		expect(editor!.view.dom.querySelector(".task")!.innerHTML).not.toContain("task-title");
		expect(editor!.view.dom.querySelector(".task-body")!.innerHTML).toBe("<p>Read the points.</p>");
	});

	it("goes on to the task's text with Enter instead of splitting the title", () => {
		load(":::task{title=\"Koordinaten ablesen\"}\nRead the points.\n:::\n");
		editor!.commands.setTextSelection(titleEnd() - 6);

		press("Enter");
		editor!.commands.insertContent("Now ");

		expect(markdown()).toBe(":::task{title=\"Koordinaten ablesen\"}\nNow Read the points.\n:::\n");
	});

	it("removes the title with Backspace once it is empty and puts the cursor on the task's text", () => {
		load(":::task{title=Hi}\nRead.\n:::\n");
		editor!.commands.deleteRange({ from: 2, to: titleEnd() });
		expect(markdown()).toBe(":::task\nRead.\n:::\n");
		expect(editor!.state.doc.child(0).child(0).type.name).toBe("taskTitle");

		press("Backspace");
		expect(markdown()).toBe(":::task\nRead.\n:::\n");
		expect(editor!.state.doc.child(0).firstChild!.type.name).toBe("paragraph");
		expect(editor!.state.selection.from).toBe(2);
	});

	it("keeps the title and the task's text apart at the edge between them", () => {
		load(":::task{title=Hi}\nRead.\n:::\n");
		editor!.commands.setTextSelection(textStart());

		press("Backspace");
		expect(editor!.state.selection.from).toBe(titleEnd());
		press("Delete");
		editor!.commands.setTextSelection(2);
		press("Backspace");

		expect(markdown()).toBe(":::task{title=Hi}\nRead.\n:::\n");
	});

	it("never splits its task, so pasted blocks come in as plain text and inserted blocks are refused", () => {
		load(":::task{title=Hallo}\nRead.\n:::\n");
		editor!.commands.setTextSelection(4);

		editor!.view.pasteHTML("<p><strong>Two</strong></p><p>lines</p>", new Event("paste") as ClipboardEvent);
		editor!.commands.insertContent({ type: "choice", content: [{ type: "choiceItem" }] });
		editor!.commands.insertContent({ type: "math", attrs: { latex: "x" } });

		expect(markdown()).toBe(":::task{title=\"HaTwo linesllo\"}\nRead.\n:::\n");
	});
});

describe("subtasks", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	const endOf = (text: string) => {
		let end = 0;
		editor!.state.doc.descendants((node, position) => {
			if (node.isTextblock && node.textContent === text) {
				end = position + node.nodeSize - 1;
			}
		});
		return end;
	};

	it("keeps subtasks unchanged and shows them as an ordered list that the style sheet letters", () => {
		const source = ":::task{points=2}\nOrder the numbers.\n\n1. $-\\frac{1}{3}$; $99$\n2. $70$; $-1{,}75$\n\n::grid{rows=8}\n:::\n";

		expect(throughEditor(source)).toBe(source);
		expect([...editor!.view.dom.querySelectorAll("ol.subtasks > li.subtask")]).toHaveLength(2);
	});

	it("adds the next subtask with Enter", () => {
		load(":::task\n1. First\n:::\n");
		editor!.commands.setTextSelection(endOf("First"));

		press("Enter");
		editor!.commands.insertContent("Second");

		expect(markdown()).toBe(":::task\n1. First\n2. Second\n:::\n");
	});

	it("ends the subtasks with Enter in an empty last subtask and goes on with text in the task", () => {
		load(":::task\n1. First\n2.\n:::\n");
		editor!.commands.setTextSelection(endOf(""));

		press("Enter");
		editor!.commands.insertContent("Explain your order.");

		expect(markdown()).toBe(":::task\n1. First\n\nExplain your order.\n:::\n");
	});

	it("turns a single empty subtask back into text with Enter", () => {
		load(":::task\nOrder the numbers.\n\n1.\n:::\n");
		editor!.commands.setTextSelection(endOf(""));

		press("Enter");
		editor!.commands.insertContent("Below.");

		expect(markdown()).toBe(":::task\nOrder the numbers.\n\nBelow.\n:::\n");
	});

	it("adds another subtask with Enter in an empty subtask that is not the last", () => {
		load(":::task\n1.\n2. Second\n:::\n");
		editor!.commands.setTextSelection(endOf(""));

		press("Enter");

		expect(markdown()).toBe(":::task\n1.\n2.\n3. Second\n:::\n");
	});

	it("starts the next subtask below the answers with Enter in the text of a subtask with answers", () => {
		load(":::task\n1. Pencil\n   - [x] 15cm\n:::\n");
		editor!.commands.setTextSelection(endOf("Pencil"));

		press("Enter");
		editor!.commands.insertContent("Door");

		expect(markdown()).toBe(":::task\n1. Pencil\n   - [x] 15cm\n2. Door\n:::\n");
	});

	it("ends the answers of a subtask in the next subtask with Enter in an empty last answer", () => {
		load(":::task\n1. Pencil\n   - [x] 15cm\n:::\n");
		editor!.commands.setTextSelection(endOf("15cm"));
		press("Enter");

		press("Enter");
		editor!.commands.insertContent("Door");

		expect(markdown()).toBe(":::task\n1. Pencil\n   - [x] 15cm\n2. Door\n:::\n");
	});

	it.each([
		["a clock", ":::task\nRead the clocks.\n\n1. Morning\n\n   ::clock{time=3:45}\n2. Evening\n\n   ::clock{time=9:15}\n:::\n"],
		["an image and text", ":::task\n1. Look.\n\n   ![A](/images/a.png){width=50}\n\n   What do you see?\n\n   ::lines{rows=2}\n:::\n"],
		["answers and writing space", ":::task\n1. Pencil\n   - [x] 15cm\n\n   ::lines{rows=2}\n2. Door\n:::\n"],
		["a figure in subtasks side by side", ":::::task\n::::subtasks{columns=2}\n1. Measure.\n\n   :::figure\n   A = (0, 0)\n     B = (2, 0)\n   :::\n2. Draw.\n::::\n:::::\n"],
		["a block without text", ":::task\n1.\n   ::clock{time=12:00}\n:::\n"],
		["a table and a nested numbered list kept as it is", ":::task\n1. Fill in.\n\n   | x | y |\n   | --- | --- |\n   | 1 | [[2]] |\n\n   1. kept\n:::\n"],
	])("keeps subtasks with %s unchanged", (_, source) => {
		expect(throughEditor(source)).toBe(source);
	});

	it("starts the next subtask with Enter in an empty last line below the blocks of a subtask", () => {
		load(":::task\n1. Look.\n\n   ::lines{rows=2}\n\n   Below.\n:::\n");
		editor!.commands.setTextSelection(endOf("Below."));

		press("Enter");
		press("Enter");
		editor!.commands.insertContent("Next");

		expect(markdown()).toBe(":::task\n1. Look.\n\n   ::lines{rows=2}\n\n   Below.\n2. Next\n:::\n");
	});

	it("goes on with text in the subtask with Enter in an empty last answer that more blocks follow", () => {
		load(":::task\n1. Pencil\n   - [x] 15cm\n\n   ::lines{rows=2}\n:::\n");
		editor!.commands.setTextSelection(endOf("15cm"));
		press("Enter");

		press("Enter");
		editor!.commands.insertContent("Why?");

		expect(markdown()).toBe(":::task\n1. Pencil\n   - [x] 15cm\n\n   Why?\n\n   ::lines{rows=2}\n:::\n");
	});

	it("shows subtasks side by side in as many columns as set", () => {
		load("::::task\n:::subtasks{columns=3}\n1. A\n2. B\n:::\n::::\n");

		const list = editor!.view.dom.querySelector<HTMLElement>("ol.subtasks")!;

		expect(list.dataset.columns).toBe("3");
		expect(list.style.getPropertyValue("--columns")).toBe("3");
	});
});

describe("bullet lists", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const endOf = (text: string) => {
		let end = 0;
		editor!.state.doc.descendants((node, position) => {
			if (node.isTextblock && node.textContent === text) {
				end = position + node.nodeSize - 1;
			}
		});
		return end;
	};

	it("keeps bullet lists unchanged and shows them as a list", () => {
		const source = "- Ruler\n- Pencil\n\n:::task\nWhat do you need?\n\n- [ ] Glue\n\n* $\\pi$ and [[gap]]\n:::\n";

		expect(throughEditor(source)).toBe(source);
		expect([...editor!.view.dom.querySelectorAll("ul.bullets > li.bullet")]).toHaveLength(3);
	});

	it("adds the next bullet with Enter and ends the list with Enter in an empty last bullet", () => {
		load("- First\n");
		editor!.commands.setTextSelection(endOf("First"));

		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.insertContent("Second");
		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.insertContent("After.");

		expect(markdown()).toBe("- First\n- Second\n\nAfter.\n");
	});
});

describe("multiple choice", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const endOf = (text: string) => {
		let end = 0;
		editor!.state.doc.descendants((node, position) => {
			if (node.isTextblock && node.textContent === text) {
				end = position + node.nodeSize - 1;
			}
		});
		return end;
	};

	it("adds the next option with Enter and ends the options with Enter in an empty last option", () => {
		load(":::task\nWhat do you need?\n\n- [ ] Glue\n:::\n");
		editor!.commands.setTextSelection(endOf("Glue"));

		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.insertContent("Scissors");
		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.keyboardShortcut("Enter");
		editor!.commands.insertContent("Explain why.");

		expect(markdown()).toBe(":::task\nWhat do you need?\n\n- [ ] Glue\n- [ ] Scissors\n\nExplain why.\n:::\n");
	});
});

describe("answer circle", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });

	it("ticks a circle as the correct answer with a click and removes the tick with another", () => {
		const circles = () => [...load("| A | B |\n| --- | --- |\n| :circle[] | :circle[]{correct} |\n").view.dom.querySelectorAll<HTMLElement>(".circle")];
		const [first, second] = circles();

		first.click();
		second.click();

		expect(markdown()).toBe("| A | B |\n| --- | --- |\n| :circle[]{correct} | :circle[] |\n");
		expect([first.hasAttribute("data-correct"), second.hasAttribute("data-correct")]).toEqual([true, false]);
	});
});

describe("timeline", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	const startOf = (type: string, index = 0) => {
		const starts: number[] = [];
		editor!.state.doc.descendants((node, position) => {
			if (node.type.name === type) {
				starts.push(position + 1);
			}
		});
		return starts.at(index)!;
	};

	it("keeps a timeline unchanged and shows the time, a circle and the text of each entry", () => {
		const source = ":::timeline{color=purple}\n- **20.02.2017** Ausflug nach Leipzig\n- **08:00** Treffen\n:::\n";

		expect(throughEditor(source)).toBe(source);
		const timeline = editor!.view.dom.querySelector<HTMLElement>(".timeline")!;
		expect(timeline.dataset.color).toBe("purple");
		expect([...timeline.querySelectorAll(".timeline-entry")].map(entry => [entry.querySelector(".timeline-time")!.textContent, entry.querySelector(".timeline-text")!.textContent]))
			.toEqual([["20.02.2017", "Ausflug nach Leipzig"], ["08:00", "Treffen"]]);
	});

	it("changes the color of the line with the swatches", () => {
		load(":::timeline\n- **1** One\n:::\n");
		const swatch = (color: string) => editor!.view.dom.querySelector<HTMLButtonElement>(`.block-colors [data-value=${color}]`)!;
		expect(swatch("blue").getAttribute("aria-pressed")).toBe("true");

		swatch("green").click();

		expect(markdown()).toBe(":::timeline{color=green}\n- **1** One\n:::\n");
		expect(swatch("green").getAttribute("aria-pressed")).toBe("true");
	});

	it("goes from the time to the text with Enter and adds the next entry with Enter in the text", () => {
		load(":::timeline\n-\n:::\n");
		editor!.commands.setTextSelection(startOf("timelineTime"));

		editor!.commands.insertContent("08:00");
		press("Enter");
		editor!.commands.insertContent("Treffen");
		press("Enter");
		editor!.commands.insertContent("08:30");
		press("Enter");
		editor!.commands.insertContent("Abfahrt");

		expect(markdown()).toBe(":::timeline\n- **08:00** Treffen\n- **08:30** Abfahrt\n:::\n");
	});

	it("ends the timeline with Enter in an empty last entry and goes on with text after it", () => {
		load("::::task\nOrder the events.\n\n:::timeline\n- **1** One\n:::\n::::\n");
		editor!.commands.setTextSelection(startOf("timelineText") + 3);

		press("Enter");
		press("Enter");
		editor!.commands.insertContent("Explain.");

		expect(markdown()).toBe("::::task\nOrder the events.\n\n:::timeline\n- **1** One\n:::\n\nExplain.\n::::\n");
	});

	it("removes an empty entry with Backspace and goes back to the text before it", () => {
		load(":::timeline\n- **1** One\n-\n:::\n");
		editor!.commands.setTextSelection(startOf("timelineTime", 1));

		press("Backspace");
		editor!.commands.insertContent("!");

		expect(markdown()).toBe(":::timeline\n- **1** One!\n:::\n");
	});

	it("goes back from the start of the text to the time with Backspace instead of merging them", () => {
		load(":::timeline\n- **1** One\n:::\n");
		editor!.commands.setTextSelection(startOf("timelineText"));

		press("Backspace");
		editor!.commands.insertContent("0");

		expect(markdown()).toBe(":::timeline\n- **10** One\n:::\n");
	});
});

describe("match", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	const startOf = (type: string, index = 0) => {
		const starts: number[] = [];
		editor!.state.doc.descendants((node, position) => {
			if (node.type.name === type) {
				starts.push(position + 1);
			}
		});
		return starts.at(index)!;
	};
	const rows = (selector: string) => [...editor!.view.dom.querySelectorAll<HTMLElement>(selector)].map(box => [box.textContent, box.style.gridRow]);
	const order = () => editor!.state.doc.firstChild!.attrs.order as number[];

	it("keeps matching pairs unchanged and puts each right box in its row of the order", () => {
		const source = ":::match{order=2,3,1}\n- a → A\n- b → B\n- c → C\n:::\n";

		expect(throughEditor(source)).toBe(source);
		expect(rows(".match-left")).toEqual([["a", "1"], ["b", "2"], ["c", "3"]]);
		expect(rows(".match-right")).toEqual([["A", "3"], ["B", "1"], ["C", "2"]]);
	});

	it("draws a line from each left box to the row of its partner", () => {
		load(":::match{order=2,1}\n- a → A\n- b → B\n:::\n");
		const lines = editor!.view.dom.querySelector(".match-lines")!;

		expect(lines.getAttribute("viewBox")).toBe("0 0 100 2");
		expect([...lines.querySelectorAll("line")].map(line => [line.getAttribute("y1"), line.getAttribute("y2")])).toEqual([["1.5", "0.5"], ["0.5", "1.5"]]);
	});

	it("shuffles the right boxes so that none stands next to its partner", () => {
		load(":::match\n- a → A\n- b → B\n- c → C\n:::\n");

		editor!.view.dom.querySelector<HTMLButtonElement>(".match .block-colors button")!.click();

		expect(order().every((pair, row) => pair !== row + 1)).toBe(true);
		expect([...order()].sort()).toEqual([1, 2, 3]);
	});

	it("goes from the left box to the right one with Enter and adds the next pair with Enter in the right box", () => {
		load(":::match\n- →\n:::\n");
		editor!.commands.setTextSelection(startOf("matchLeft"));

		editor!.commands.insertContent("a");
		press("Enter");
		editor!.commands.insertContent("A");
		press("Enter");
		editor!.commands.insertContent("b");
		press("Enter");
		editor!.commands.insertContent("B");

		expect(markdown()).toMatch(/^:::match(\{order=2,1\})?\n- a → A\n- b → B\n:::\n$/);
	});

	it("keeps the order of the other right boxes when a pair is removed", () => {
		load(":::match{order=2,3,1}\n- a → A\n- b → B\n- →\n:::\n");
		editor!.commands.setTextSelection(startOf("matchLeft", 2));

		press("Backspace");

		expect(markdown()).toBe(":::match{order=2,1}\n- a → A\n- b → B\n:::\n");
	});

	it("ends the pairs with Enter in an empty last pair and goes on with text after them", () => {
		load("::::task\nMatch.\n\n:::match\n- a → A\n:::\n::::\n");
		editor!.commands.setTextSelection(startOf("matchRight") + 1);
		press("Enter");

		press("Enter");
		editor!.commands.insertContent("Explain.");

		expect(markdown()).toBe("::::task\nMatch.\n\n:::match\n- a → A\n:::\n\nExplain.\n::::\n");
	});
});

describe("sticky note", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const tool = (selector: string) => editor!.view.dom.querySelector<HTMLButtonElement>(`.note .block-colors ${selector}`)!;

	it("keeps a sticky note unchanged and shows it on paper of its color", () => {
		const source = ":::note{color=green align=center}\nDenk an die Einheiten!\n:::\n";

		expect(throughEditor(source)).toBe(source);
		const note = editor!.view.dom.querySelector<HTMLElement>(".note")!;
		expect([note.dataset.paper, note.dataset.align, note.querySelector(".note-body")!.textContent]).toEqual(["green", "center", "Denk an die Einheiten!"]);
		expect(tool("[data-align=center]").getAttribute("aria-pressed")).toBe("true");
	});

	it("changes the color and the alignment with its tools", () => {
		load(":::note\nHinweis\n:::\n");
		expect(tool("[data-value=yellow]").getAttribute("aria-pressed")).toBe("true");
		expect(tool("[data-align=left]").getAttribute("aria-pressed")).toBe("true");

		tool("[data-value=blue]").click();
		tool("[data-align=right]").click();
		expect(markdown()).toBe(":::note{color=blue align=right}\nHinweis\n:::\n");
		expect(editor!.view.dom.querySelector<HTMLElement>(".note")!.dataset.paper).toBe("blue");

		tool("[data-align=left]").click();
		expect(markdown()).toBe(":::note{color=blue}\nHinweis\n:::\n");
		expect(editor!.view.dom.querySelector<HTMLElement>(".note")!.dataset.align).toBeUndefined();
	});
});

describe("hint", () => {
	const hints = () => [...editor!.view.dom.querySelectorAll<HTMLElement>(".hint-block")];

	it("keeps hints unchanged and gives each the task it belongs to, numbered where a task has several", () => {
		const source = ":::hint\nVorab\n:::\n\n::::task\nEins\n\n:::hint\nA\n:::\n::::\n\n:::hint{mode=fold}\nB\n:::\n\n:::task\nZwei\n:::\n\n::::task{restart}\nDrei\n\n:::hint{mode=card}\nC\n:::\n::::\n";

		expect(throughEditor(source)).toBe(source);
		expect(hints().map(hint => [hint.dataset.mode, hint.dataset.task, hint.dataset.number])).toEqual([
			["upside", undefined, undefined],
			["upside", "1", "1"],
			["fold", "1", "2"],
			["card", "1", undefined],
		]);
	});

	it("changes the print mode with its menu", () => {
		load(":::task\nEins\n:::\n\n:::hint\nTipp\n:::\n");
		const mode = hints()[0].querySelector<HTMLSelectElement>(".hint-mode")!;
		expect(mode.value).toBe("upside");

		mode.value = "card";
		mode.dispatchEvent(new Event("change"));

		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe(":::task\nEins\n:::\n\n:::hint{mode=card}\nTipp\n:::\n");
		expect(hints()[0].dataset.mode).toBe("card");
	});
});

describe("point summary", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const values = () => [...editor!.view.dom.querySelectorAll<HTMLElement>(".score-line .score-element:is([data-kind=total], [data-kind=pass])")]
		.map(element => `${element.dataset.kind}=${element.dataset.value}`);
	const tool = (selector: string, index = 0) => editor!.view.dom.querySelectorAll<HTMLElement>(`.score .block-colors ${selector}`)[index];

	it("adds up the points of the tasks since the previous summary and the points to pass them", () => {
		const source = ":::task{points=2}\nOne\n:::\n\n:::task{points=3}\nTwo\n:::\n\n:::score\n:total and :pass\n:::\n\n:::task{points=4}\nThree\n:::\n\n:::score{pass=3}\n:total and :pass\n:::\n";

		expect(throughEditor(source)).toBe(source);
		expect(values()).toEqual(["total=5", "pass=3", "total=4", "pass=3"]);

		editor!.commands.command(({ tr }) => {
			tr.setNodeMarkup(0, undefined, { ...tr.doc.nodeAt(0)!.attrs, points: 7 });
			return true;
		});
		expect(values()).toEqual(["total=10", "pass=5", "total=4", "pass=3"]);
	});

	it("leaves out the tasks above the printed difficulty and their points until it is reset", () => {
		const source = ":::task{points=2}\nFor everyone\n:::\n\n:::task{points=3 difficulty=1}\nEasy\n:::\n\n:::task{points=4 difficulty=3}\nHard\n:::\n\n:::score\n:total and :pass\n:::\n";
		const unprinted = () => [...editor!.view.dom.querySelectorAll(".task")].map(task => task.hasAttribute("data-unprinted"));

		expect(throughEditor(source)).toBe(source);
		expect([values(), unprinted()]).toEqual([["total=9", "pass=5"], [false, false, false]]);

		printDifficulty(editor!, 2);
		expect([values(), unprinted()]).toEqual([["total=5", "pass=3"], [false, false, true]]);
		expect(editor!.can().undo()).toBe(false);

		printDifficulty(editor!, 3);
		expect([values(), unprinted()]).toEqual([["total=9", "pass=5"], [false, false, false]]);
	});

	it("adds a place where the cursor is in the summary, or at its end", () => {
		load("Before\n\n:::score\nDu hast  Punkte.\n:::\n");

		tool("[data-kind=circle]").click();
		expect(markdown()).toBe("Before\n\n:::score\nDu hast  Punkte.:circle[]\n:::\n");

		editor!.commands.setTextSelection(18);
		tool("[data-kind=total]").click();
		expect(markdown()).toBe("Before\n\n:::score\nDu hast :total Punkte.:circle[]\n:::\n");
	});

	it("adds a dragged place where it is dropped in the summary and nowhere else", () => {
		load("Before\n\n:::score\nDu hast  Punkte.\n:::\n");
		const drop = (pos: number) => {
			editor!.view.posAtCoords = () => ({ pos, inside: -1, affinity: 0 });
			const event = Object.assign(new Event("drop"), { clientX: 0, clientY: 0, dataTransfer: { getData: (type: string) => type === "application/x-blattbauer-score" ? "fill" : "" } });
			return editor!.view.someProp("handleDrop", handle => handle(editor!.view, event as unknown as DragEvent, editor!.state.doc.slice(0, 0), false));
		};

		expect(drop(3)).toBe(true);
		expect(drop(18)).toBe(true);

		expect(markdown()).toBe("Before\n\n:::score\nDu hast :field{fill} Punkte.\n:::\n");
	});

	it("changes the pass mark and the background with its tools", () => {
		load(":::score\n:pass\n:::\n");
		const pass = tool("input") as HTMLInputElement;
		expect(pass.value).toBe("50%");
		expect(tool("[data-value=header]").getAttribute("aria-pressed")).toBe("true");

		pass.value = "60 %";
		pass.dispatchEvent(new Event("change"));
		tool("[data-value=none]").click();
		expect(markdown()).toBe(":::score{pass=60% background=none}\n:pass\n:::\n");
		expect(editor!.view.dom.querySelector<HTMLElement>(".score")!.dataset.background).toBe("none");

		pass.value = "half";
		pass.dispatchEvent(new Event("change"));
		tool("[data-value=header]").click();
		expect(pass.value).toBe("60%");
		expect(markdown()).toBe(":::score{pass=60%}\n:pass\n:::\n");
	});

	it("keeps its alignment and turns its small text on and off with its tools", () => {
		expect(throughEditor(":::score{align=right}\n:total\n:::\n")).toBe(":::score{align=right}\n:total\n:::\n");
		const score = editor!.view.dom.querySelector<HTMLElement>(".score")!;
		const small = tool(".score-size");
		expect(score.dataset.align).toBe("right");
		expect(small.getAttribute("aria-pressed")).toBe("false");

		small.click();
		expect(markdown()).toBe(":::score{align=right size=small}\n:total\n:::\n");
		expect(score.dataset.size).toBe("small");
		expect(small.getAttribute("aria-pressed")).toBe("true");

		small.click();
		expect(markdown()).toBe(":::score{align=right}\n:total\n:::\n");
		expect(score.dataset.size).toBeUndefined();
	});
});

describe("grading scale", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const scale = () => editor!.view.dom.querySelector<HTMLElement>(".grading-scale")!;
	const rows = () => [...scale().querySelectorAll("tr")].map(row => `${row.cells[0].textContent} ${row.cells[1].textContent}`);

	it.each([
		["the usual Austrian thresholds", 24, [88, 75, 63, 50], [[22, 24], [18, 21], [16, 17], [12, 15], [0, 11]]],
		["the usual German thresholds", 50, [92, 81, 67, 50, 30], [[46, 50], [41, 45], [34, 40], [25, 33], [15, 24], [0, 14]]],
		["a share that is exactly a whole point", 100, [88, 75, 63, 50], [[88, 100], [75, 87], [63, 74], [50, 62], [0, 49]]],
		["grades that share their lowest point", 2, [88, 75, 63, 50], [[2, 2], [2, 1], [2, 1], [1, 1], [0, 0]]],
	])("rounds the lowest points of each grade up to whole points for %s", (_, total, thresholds, ranges) => {
		expect(gradeRanges(total, thresholds)).toEqual(ranges);
	});

	it("starts the lowest passing grade at the pass mark of the point summary", () => {
		load(":::task{points=23}\nOne\n:::\n\n:::score\n:pass\n:::\n\n::grades{scale=austria}\n");

		expect(editor!.view.dom.querySelector<HTMLElement>(".score-line [data-kind=pass]")!.dataset.value).toBe("12");
		expect(rows()[3]).toBe("4 Sufficient 12–14");
	});

	it("shows the point ranges of all tasks on the sheet and updates them when the points change", () => {
		load("::grades{scale=austria}\n\n:::task{points=20}\nOne\n:::\n\n:::task{points=4}\nTwo\n:::\n");
		expect(scale().querySelector(".grading-caption")!.textContent).toBe("Grading scale (total points: 24)");
		expect(rows()).toEqual(["1 Very good 22–24", "2 Good 18–21", "3 Satisfactory 16–17", "4 Sufficient 12–15", "5 Insufficient 0–11"]);
		expect(scale().querySelector(".grading-result")!.textContent).toBe("Grade:");

		editor!.commands.command(({ tr }) => {
			tr.setNodeMarkup(1, undefined, { ...tr.doc.nodeAt(1)!.attrs, points: 0 });
			return true;
		});
		expect(rows()).toEqual(["1 Very good 4", "2 Good 3", "3 Satisfactory –", "4 Sufficient 2", "5 Insufficient 0–1"]);
	});

	it("changes a threshold and the preset with its tools and keeps thresholds that leave the grades out of order out", () => {
		load(":::task{points=50}\nOne\n:::\n\n::grades{scale=austria}\n");
		const threshold = (index: number) => scale().querySelectorAll<HTMLInputElement>(".grading-percent input")[index];
		const preset = (value: string) => scale().querySelector<HTMLButtonElement>(`.grading-tools [data-scale=${value}]`)!;
		expect(scale().querySelectorAll(".grading-percent input")).toHaveLength(4);
		expect(preset("austria").getAttribute("aria-pressed")).toBe("true");

		threshold(0).value = "90";
		threshold(0).dispatchEvent(new Event("change"));
		expect(markdown()).toBe(":::task{points=50}\nOne\n:::\n\n::grades{scale=austria thresholds=90,75,63,50}\n");
		expect(rows()[0]).toBe("1 Very good 45–50");

		threshold(1).value = "95";
		threshold(1).dispatchEvent(new Event("change"));
		expect(threshold(1).value).toBe("75");
		threshold(0).value = "88";
		threshold(0).dispatchEvent(new Event("change"));
		expect(markdown()).toBe(":::task{points=50}\nOne\n:::\n\n::grades{scale=austria}\n");

		preset("germany").click();
		expect(markdown()).toBe(":::task{points=50}\nOne\n:::\n\n::grades{scale=germany}\n");
		expect(rows()).toEqual(["1 46–50", "2 41–45", "3 34–40", "4 25–33", "5 15–24", "6 0–14"]);
		expect(preset("germany").getAttribute("aria-pressed")).toBe("true");
	});

	it("prints its texts and half points in the language of the sheet, also after it changes", () => {
		const sheet = document.createElement("article");
		sheet.lang = "de";
		const element = sheet.appendChild(document.createElement("div"));
		editor = new Editor({ element, extensions, content: parseWorksheet(":::task{points=3.5}\nOne\n:::\n\n::grades{scale=austria}\n").content });
		expect(scale().querySelector(".grading-caption")!.textContent).toBe("Notenschlüssel (Gesamtpunkte: 3,5)");
		expect(rows()[0]).toBe("1 Sehr gut 3,5");
		expect(scale().querySelector(".grading-result")!.textContent).toBe("Note:");

		sheet.lang = "en";
		editor.view.dispatch(editor.state.tr);
		expect(scale().querySelector(".grading-caption")!.textContent).toBe("Grading scale (total points: 3.5)");
	});
});

describe("QR code", () => {
	it("changes its size with its tools and shows it for the style sheet", () => {
		load("::qr{url=\"https://example.org\"}\n");
		const qr = editor!.view.dom.querySelector<HTMLElement>(".qr")!;
		const size = (value: string) => qr.querySelector<HTMLButtonElement>(`.qr-tools [data-size=${value}]`)!;
		expect(qr.dataset.size).toBe("medium");
		expect(size("medium").getAttribute("aria-pressed")).toBe("true");

		size("large").click();
		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe("::qr{url=\"https://example.org\" size=large}\n");
		expect(qr.dataset.size).toBe("large");
		expect(size("large").getAttribute("aria-pressed")).toBe("true");
		expect(size("medium").getAttribute("aria-pressed")).toBe("false");

		size("medium").click();
		expect(serializeWorksheet({ meta: {}, content: editor!.getJSON() })).toBe("::qr{url=\"https://example.org\"}\n");
	});

	it("changes its caption, shown link and placement with its tools and shows them next to the code", () => {
		load("::qr{url=\"https://example.org\"}\n");
		const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
		const qr = editor!.view.dom.querySelector<HTMLElement>(".qr")!;
		const caption = qr.querySelector<HTMLTextAreaElement>(".qr-tools textarea")!;
		const showLink = qr.querySelector<HTMLInputElement>(".qr-tools input[type=checkbox]")!;
		const placement = (value: string) => qr.querySelector<HTMLButtonElement>(`.qr-tools [data-placement=${value}]`)!;
		const shown = qr.querySelector<HTMLElement>(".qr-caption")!;
		expect(shown.hidden).toBe(true);
		expect(placement("below").getAttribute("aria-pressed")).toBe("true");

		caption.value = "  Link 1:\r\nVideo ";
		caption.dispatchEvent(new Event("change"));
		showLink.checked = true;
		showLink.dispatchEvent(new Event("change"));
		placement("right").click();

		expect(markdown()).toBe("::qr{url=\"https://example.org\" caption=\"Link 1:&#10;Video\" link placement=right}\n");
		expect(shown.hidden).toBe(false);
		expect(shown.textContent).toBe("Link 1:\nVideohttps://example.org");
		expect(shown.querySelector("a")!.getAttribute("href")).toBe("https://example.org");
		expect(qr.dataset.placement).toBe("right");
		expect(placement("right").getAttribute("aria-pressed")).toBe("true");

		caption.value = "";
		caption.dispatchEvent(new Event("change"));
		showLink.checked = false;
		showLink.dispatchEvent(new Event("change"));
		placement("below").click();

		expect(markdown()).toBe("::qr{url=\"https://example.org\"}\n");
		expect(shown.hidden).toBe(true);
		expect(shown.querySelector("a")).toBeNull();
		expect(qr.dataset.placement).toBeUndefined();
	});

	it("keeps the caption, shown link and placement when it passes through the editor", () => {
		const source = "::qr{url=\"https://example.org\" caption=\"Say &quot;hi&quot; &amp;&#10;wave\" link placement=right size=small}\n";

		expect(throughEditor(source)).toBe(source);
	});
});

describe("empty first line", () => {
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

	it("is removed with Backspace and the cursor goes to the start of the block below", () => {
		load(":::task{points=3}\nOne\n:::\n").commands.insertContentAt(0, { type: "paragraph" });
		editor!.commands.setTextSelection(1);

		press("Backspace");

		expect(editor!.state.doc.firstChild!.type.name).toBe("task");
		expect(editor!.state.selection.$from.parent.textContent).toBe("One");
		expect(editor!.state.selection.$from.parentOffset).toBe(0);
	});

	it("stays as the only line of an empty sheet", () => {
		load("").commands.setTextSelection(1);

		press("Backspace");

		expect(editor!.state.doc.childCount).toBe(1);
	});
});

describe("Home and End", () => {
	const press = (key: string, shiftKey = false) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
	afterEach(() => vi.restoreAllMocks());

	/** jsdom has no layout, so the line on screen is given by where the caret is drawn and which position a point hits. */
	function layOut(hit: (left: number, top: number) => number, line?: DOMRect) {
		const view = editor!.view;
		const calls: { left: number; top: number }[] = [];
		view.coordsAtPos = () => ({ left: 50, right: 50, top: 20, bottom: 40 });
		view.dom.querySelector("p")!.getBoundingClientRect = () => new DOMRect(10, 0, 300, 100);
		if (line) {
			vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([line, new DOMRect(10, 60, 300, 20)] as unknown as DOMRectList);
		}
		view.posAtCoords = coords => {
			calls.push(coords);
			return { pos: hit(coords.left, coords.top), inside: -1, affinity: 0 };
		};
		return calls;
	}

	it("moves to the start and end of the line on screen across gaps and formulas", () => {
		load("[[a]] One $x$ two [[b]]\n");
		const calls = layOut(left => left < 100 ? 1 : 14);
		editor!.commands.setTextSelection(6);

		press("Home");
		expect(editor!.state.selection.from).toBe(1);
		press("End");
		expect(editor!.state.selection.from).toBe(14);
		expect(calls).toEqual([{ left: 11, top: 30 }, { left: 309, top: 30 }]);
	});

	it("extends the selection to the start or end of the line with Shift", () => {
		load("[[a]] One $x$ two [[b]]\n");
		layOut(left => left < 100 ? 1 : 14);
		editor!.commands.setTextSelection(6);

		press("End", true);
		expect([editor!.state.selection.anchor, editor!.state.selection.head]).toEqual([6, 14]);
		press("Home", true);
		expect([editor!.state.selection.anchor, editor!.state.selection.head]).toEqual([6, 1]);
	});

	it("stays in the paragraph the cursor is in", () => {
		load("First\n\nSecond\n");
		layOut(left => left < 100 ? 0 : 100);
		editor!.commands.setTextSelection(3);

		press("Home");
		expect(editor!.state.selection.from).toBe(1);
		press("End");
		expect(editor!.state.selection.from).toBe(6);
	});

	it("moves to the end of the first line of a task next to its points", () => {
		load(":::task{points=2}\nOne [[gap]] two\n:::\n");
		layOut(left => left < 100 ? 2 : left < 250 ? 11 : 1, new DOMRect(10, 20, 190, 20));
		editor!.commands.setTextSelection(4);

		press("Home");
		expect(editor!.state.selection.from).toBe(2);
		press("End");
		expect(editor!.state.selection.from, "the points float at the right end of the first line, from 250 on, outside the text").toBe(11);
	});
});

describe("self-check", () => {
	const markdown = () => serializeWorksheet({ meta: {}, content: editor!.getJSON() });
	const texts = (elements: NodeListOf<Element>) => [...elements].map(element => element.textContent);

	it("shuffles the same way for the same seed and keeps every item", () => {
		const items = [1, 2, 3, 4, 5, 6, 7, 8];

		expect(shuffled(items, 3)).toEqual(shuffled(items, 3));
		expect(shuffled(items, 3)).not.toEqual(items);
		expect([...shuffled(items, 3)].sort()).toEqual(items);
	});

	it("prints the shuffled answer = letter table and boxes whose letters spell the solution word", () => {
		load(":::selfcheck{mode=word seed=5}\n- 42 = L\n- 17 = Ö\n- 8 = W\n- 3 = E\n:::\n");
		const check = editor!.view.dom.querySelector<HTMLElement>(".self-check")!;

		expect(check.dataset.kind).toBe("word");
		expect(check.querySelector<HTMLElement>(".self-check-title")!.dataset).toMatchObject({ en: "Solution word:", de: "Lösungswort:" });
		expect(texts(check.querySelectorAll(".self-check-pair"))).toEqual(shuffled(["42L", "17Ö", "8W", "3E"], 5));
		expect(texts(check.querySelectorAll(".self-check-box")), "the boxes spell the word, which the style sheet shows only on the solution").toEqual(["L", "Ö", "W", "E"]);
	});

	it("collects the answers of all gaps once, with the extra wrong ones, and follows changes to the gaps", () => {
		load("A [[4]] and [[$\\frac{1}{2}$]] and [[4]].\n\n:::selfcheck{seed=9}\n- 13\n:::\n");
		const check = editor!.view.dom.querySelector<HTMLElement>(".self-check")!;
		const answers = () => [...check.querySelectorAll(".self-check-answer")].map(answer => answer.querySelector(".katex") ? "formula" : answer.textContent);

		expect(check.querySelector<HTMLElement>(".self-check-title")!.dataset).toMatchObject({ en: "These answers occur:", de: "Diese Antworten kommen vor:" });
		expect(answers().sort()).toEqual(["13", "4", "formula"]);
		expect(answers()).toEqual(shuffled(["4", "formula", "13"], 9));
		expect(check.querySelector<HTMLElement>(".self-check-word")!.hidden).toBe(true);

		editor!.commands.insertContentAt(1, { type: "gap", attrs: { answer: "7" } });
		expect(answers().sort()).toEqual(["13", "4", "7", "formula"]);
		expect(markdown(), "the gaps are not stored in the block").toContain(":::selfcheck{seed=9}\n- 13\n:::");
	});

	it("collects only the gaps of the chosen tasks, as the sheet numbers them", () => {
		load("Before [[0]].\n\n:::task\nAdd up\n\n[[1]]\n:::\n\n:::task\n[[2]] [[4]]\n:::\n\n:::task{restart}\nRestarted\n\n[[3]]\n:::\n\n:::selfcheck{seed=4 tasks=1}\n:::\n");
		const check = editor!.view.dom.querySelector<HTMLElement>(".self-check")!;
		const answers = () => texts(check.querySelectorAll(".self-check-answer")).sort();
		const chips = () => [...check.querySelectorAll<HTMLButtonElement>(".self-check-chips button")];
		const scope = (text: string) => [...check.querySelectorAll<HTMLButtonElement>(".self-check-scope button")].find(button => button.textContent === text)!;

		expect(answers(), "a restarted task counts as task 1 again, and gaps outside of tasks are left out").toEqual(["1", "3"]);
		expect(chips().map(chip => [chip.textContent, chip.title, chip.getAttribute("aria-pressed")])).toEqual([["12", "Add up\nRestarted", "true"], ["22", "Task 2", "false"]]);
		expect(chips()[0].disabled, "the last chosen task stays, as no tasks would be the whole sheet").toBe(true);

		chips()[1].click();
		expect(answers()).toEqual(["1", "2", "3", "4"]);
		expect(markdown()).toContain(":::selfcheck{seed=4 tasks=1-2}");

		chips()[0].click();
		expect(answers()).toEqual(["2", "4"]);
		expect(markdown()).toContain(":::selfcheck{seed=4 tasks=2}");

		scope("Whole sheet").click();
		expect(answers()).toEqual(["0", "1", "2", "3", "4"]);
		expect(markdown()).toContain(":::selfcheck{seed=4}");
		expect(check.querySelector<HTMLElement>(".self-check-chips")!.hidden).toBe(true);

		scope("Selected tasks").click();
		expect(markdown(), "choosing tasks starts with all of them").toContain(":::selfcheck{seed=4 tasks=1-2}");
	});

	it("switches its mode and edits its pairs and extra answers with its tools", () => {
		load(":::selfcheck{seed=2}\n:::\n");
		const check = editor!.view.dom.querySelector<HTMLElement>(".self-check")!;
		const input = check.querySelector<HTMLTextAreaElement>(".self-check-tools textarea")!;
		const mode = (value: string) => check.querySelector<HTMLButtonElement>(`.self-check-tools [data-mode=${value}]`)!;
		expect(mode("pool").getAttribute("aria-pressed")).toBe("true");

		input.value = " 99 \r\n\r\n12";
		input.dispatchEvent(new Event("change"));
		expect(markdown()).toBe(":::selfcheck{seed=2}\n- 99\n- 12\n:::\n");

		mode("word").click();
		input.value = "42 = L\nno letter\n17=Ö";
		input.dispatchEvent(new Event("change"));
		expect(markdown(), "a line without a letter is left out").toBe(":::selfcheck{mode=word seed=2}\n- 42 = L\n- 17 = Ö\n:::\n");
		expect(mode("word").getAttribute("aria-pressed")).toBe("true");
		expect(input.value).toBe("42 = L\n17 = Ö");
	});
});

describe("table", () => {
	const press = (key: string) => editor!.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	const firstCell = () => {
		let found = 0;
		editor!.state.doc.descendants((node, pos) => {
			found ||= node.type.name === "tableHeader" ? pos + 2 : 0;
		});
		return found;
	};

	it("stops in front of a table that opens a task on Arrow Up, so text can go before it", () => {
		load("Before.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");
		editor!.commands.setTextSelection(firstCell());
		press("ArrowUp");

		const { selection } = editor!.state;
		expect(selection.constructor.name, "the table's own Arrow Up would jump to the text before the task").toBe("GapCursor");
		expect(selection.$from.parent.type.name).toBe("task");
	});

	it("leaves Arrow Up to the table where text before it is reachable", () => {
		load(":::task\nComplete the table.\n\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");
		editor!.commands.setTextSelection(firstCell());
		press("ArrowUp");

		expect(editor!.state.selection.$from.parent.textContent).toBe("Complete the table.");
	});
});
