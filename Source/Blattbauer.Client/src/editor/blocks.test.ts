// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addTaskTitle, alignBlock, alignableAtCursor, alignOf, blockAt, blockAtCursor, deletableAtCursor, deleteBlock, duplicateBlock, hasPoints, hasTitle, isAlignable, isStyleable, pickedBlocks, selectedBlock, setBlockStyle, styleOf, toggleBlockPoints, togglePickedBlock, toggleTaskRestart, type Block } from "./blocks";
import { canPutBesidePrevious, putBesidePrevious } from "./drag";
import { extensions } from "./extensions";

let editor: Editor;
afterEach(() => editor.destroy());

function load(source: string) {
	editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
}

const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });

/** Selects the first top-level block like the handle does. */
function selectFirst(): Block {
	editor.commands.setNodeSelection(0);
	return selectedBlock(editor)!;
}

describe("block tools", () => {
	it("wraps text in a styled block and unwraps it once the style is gone", () => {
		load("Remember this.\n");

		setBlockStyle(editor, selectFirst(), { border: "line", background: null, pattern: null, icon: null, align: null });
		expect(markdown()).toBe(":::block{border=line}\nRemember this.\n:::\n");

		const box = selectFirst();
		expect(styleOf(box)).toEqual({ border: "line", background: null, pattern: null, icon: null, align: null });
		setBlockStyle(editor, box, { border: null, background: null, pattern: null, icon: null, align: null });
		expect(markdown()).toBe("Remember this.\n");
	});

	it("puts a pattern on text and keeps the box while it has a pattern", () => {
		load("Remember this.\n");

		setBlockStyle(editor, selectFirst(), { border: null, background: null, pattern: "dots", icon: null, align: null });
		expect(markdown()).toBe(":::block{pattern=dots}\nRemember this.\n:::\n");
		expect(editor.view.dom.querySelector<HTMLElement>(".box")!.dataset.pattern).toBe("dots");

		setBlockStyle(editor, selectFirst(), { border: null, background: null, pattern: null, icon: null, align: null });
		expect(markdown()).toBe("Remember this.\n");
	});

	it("aligns the text the cursor is in and keeps the cursor on it", () => {
		const columns = "::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n";
		load("Before.\n\n" + columns);
		editor.commands.setTextSelection(4);

		alignBlock(editor, blockAtCursor(editor)!, "center");
		expect(markdown()).toBe(":::block{align=center}\nBefore.\n:::\n\n" + columns);
		expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.from + 4)).toBe("ore.");
		expect(styleOf(blockAtCursor(editor)!).align).toBe("center");

		alignBlock(editor, blockAtCursor(editor)!, "left");
		expect(markdown()).toBe("Before.\n\n" + columns);
		expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.from + 4)).toBe("ore.");

		editor.commands.setTextSelection(21);
		alignBlock(editor, blockAtCursor(editor)!, "right");
		expect(markdown()).toBe("Before.\n\n:::::columns\n::::column\nLeft\n::::\n\n::::column\n:::block{align=right}\nRight\n:::\n::::\n:::::\n");
	});

	it("aligns a whole task and keeps its other style", () => {
		load(":::task{background=blue}\nDo it.\n:::\n");
		editor.commands.setTextSelection(3);

		alignBlock(editor, blockAtCursor(editor)!, "right");

		expect(markdown()).toBe(":::task{background=blue align=right}\nDo it.\n:::\n");
		expect(editor.view.dom.querySelector<HTMLElement>(".task")!.dataset.align).toBe("right");
	});

	it("aligns the line of a task the cursor is in on its own, but the whole task from its other blocks or when it is selected", () => {
		load(":::task\nGiven is\n\n$7^4$\n\n1. Name the base.\n:::\n");
		editor.commands.setTextSelection(12);

		alignBlock(editor, alignableAtCursor(editor)!, "center");
		expect(markdown()).toBe("::::task\nGiven is\n\n:::block{align=center}\n$7^4$\n:::\n\n1. Name the base.\n::::\n");
		expect(isStyleable(editor, alignableAtCursor(editor)!)).toBe(false);
		expect(alignOf(alignableAtCursor(editor)!)).toBe("center");

		alignBlock(editor, alignableAtCursor(editor)!, "left");
		expect(markdown()).toBe(":::task\nGiven is\n\n$7^4$\n\n1. Name the base.\n:::\n");
		expect(editor.state.selection.from).toBe(12);

		editor.commands.setTextSelection(18);
		alignBlock(editor, alignableAtCursor(editor)!, "right");
		expect(markdown()).toBe(":::task{align=right}\nGiven is\n\n$7^4$\n\n1. Name the base.\n:::\n");

		editor.commands.setNodeSelection(0);
		alignBlock(editor, alignableAtCursor(editor)!, "left");
		expect(markdown()).toBe(":::task\nGiven is\n\n$7^4$\n\n1. Name the base.\n:::\n");
	});

	it("aligns a line in a column of a task on its own", () => {
		load(":::::task\n::::columns\n:::column\nLeft\n:::\n\n:::column\n$7^4$\n:::\n::::\n:::::\n");
		editor.commands.setTextSelection(12);

		alignBlock(editor, alignableAtCursor(editor)!, "center");

		expect(markdown()).toBe("::::::task\n:::::columns\n::::column\nLeft\n::::\n\n::::column\n:::block{align=center}\n$7^4$\n:::\n::::\n:::::\n::::::\n");
	});

	it("aligns a point summary without offering it a border or background", () => {
		load(":::score{background=none}\n:total\n:::\n");
		editor.commands.setTextSelection(2);
		const score = blockAtCursor(editor)!;
		expect([isStyleable(editor, score), isAlignable(score), alignOf(score)]).toEqual([false, true, "left"]);

		alignBlock(editor, score, "center");
		expect(markdown()).toBe(":::score{background=none align=center}\n:total\n:::\n");
		expect(alignOf(blockAtCursor(editor)!)).toBe("center");
		expect(editor.state.selection.from).toBe(2);

		alignBlock(editor, selectFirst(), "left");
		expect(markdown()).toBe(":::score{background=none}\n:total\n:::\n");
		expect(selectedBlock(editor)?.node.type.name).toBe("score");
	});

	it("styles a task in place and keeps it selected", () => {
		load(":::task{points=2}\nDo it.\n:::\n");

		setBlockStyle(editor, selectFirst(), { border: "dashed", background: "yellow", pattern: null, icon: null, align: null });

		expect(markdown()).toBe(":::task{points=2 border=dashed background=yellow}\nDo it.\n:::\n");
		expect(selectedBlock(editor)?.node.type.name).toBe("task");
	});

	it("finds blocks inside columns but offers no style for the columns themselves", () => {
		load(":::::columns\n::::column\n:::task\nLeft\n:::\n::::\n\n::::column\nRight\n::::\n:::::\n");
		const right = editor.view.dom.querySelector(".column > p")!;

		const block = blockAt(editor, right.firstChild!)!;

		expect(block.node.type.name).toBe("paragraph");
		expect(isStyleable(editor, block)).toBe(true);
		expect(isStyleable(editor, selectFirst())).toBe(false);
	});

	it("turns the points of a task on and off and keeps its style and the selection", () => {
		localStorage.clear();
		load(":::task{border=line}\nDo it.\n:::\n");
		const task = editor.view.dom.querySelector<HTMLElement>(".task")!;
		expect(hasPoints(selectFirst())).toBe(false);
		expect(task.dataset.points).toBe("0");

		toggleBlockPoints(editor, selectFirst());
		expect(markdown()).toBe(":::task{points=1 label=P border=line}\nDo it.\n:::\n");
		expect(hasPoints(selectFirst())).toBe(true);
		expect(task.dataset.points).toBe("1");

		toggleBlockPoints(editor, selectFirst());
		expect(markdown()).toBe(":::task{border=line}\nDo it.\n:::\n");
		expect(selectedBlock(editor)?.node.type.name).toBe("task");
	});

	it("keeps a text cursor in the task when its points or numbering change", () => {
		load(":::task\nDo it.\n:::\n");
		editor.commands.setTextSelection(4);

		toggleBlockPoints(editor, blockAtCursor(editor)!);
		toggleTaskRestart(editor, blockAtCursor(editor)!);

		expect(markdown()).toBe(":::task{restart points=1 label=P}\nDo it.\n:::\n");
		expect(editor.state.selection.toJSON()).toEqual({ type: "text", anchor: 4, head: 4 });
	});

	it("adds an empty title line at the start of a task with the cursor in it", () => {
		load(":::task{points=2 label=P}\nDo it.\n:::\n");
		editor.commands.setTextSelection(4);
		expect(hasTitle(blockAtCursor(editor)!)).toBe(false);

		addTaskTitle(editor, blockAtCursor(editor)!);

		const title = editor.view.dom.querySelector<HTMLElement>(".task-body > .task-title:first-child")!;
		expect(title.dataset.placeholder).toBe("Title of the task");
		expect(editor.state.selection.$from.parent.type.name).toBe("taskTitle");
		expect(hasTitle(blockAtCursor(editor)!)).toBe(true);
		editor.commands.insertContent("Koordinaten ablesen");
		expect(markdown()).toBe(":::task{points=2 label=P title=\"Koordinaten ablesen\"}\nDo it.\n:::\n");
	});

	it("restarts the numbering at a task and keeps it through the Markdown", () => {
		load(":::task\nFirst.\n:::\n\n:::task{points=2 label=P}\nSecond.\n:::\n");
		const second = () => editor.view.dom.querySelectorAll<HTMLElement>(".task")[1];
		const block = () => {
			editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
			return selectedBlock(editor)!;
		};

		toggleTaskRestart(editor, block());
		expect(markdown()).toBe(":::task\nFirst.\n:::\n\n:::task{restart points=2 label=P}\nSecond.\n:::\n");
		expect(second().hasAttribute("data-restart")).toBe(true);
		expect(parseWorksheet(markdown()).content.content![1].attrs!.restart).toBe(true);
		expect(selectedBlock(editor)?.node.attrs.restart).toBe(true);

		toggleTaskRestart(editor, block());
		expect(markdown()).toBe(":::task\nFirst.\n:::\n\n:::task{points=2 label=P}\nSecond.\n:::\n");
		expect(second().hasAttribute("data-restart")).toBe(false);
	});

	it("starts the points of the next task with the text typed last after the points", () => {
		localStorage.clear();
		load(":::task{points=4 label=P}\nFirst.\n:::\n\n:::task\nSecond.\n:::\n");
		const label = editor.view.dom.querySelector<HTMLInputElement>(".task-points-label")!;
		expect(label.value).toBe("P");

		label.value = " Pkt. ";
		label.dispatchEvent(new Event("change"));
		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
		toggleBlockPoints(editor, selectedBlock(editor)!);

		expect(markdown()).toBe(":::task{points=4 label=Pkt.}\nFirst.\n:::\n\n:::task{points=1 label=Pkt.}\nSecond.\n:::\n");
	});

	it("shows a task with points as a blank, the points and their text", () => {
		load(":::task{points=4 label=\"Punkte\"}\nDo it.\n:::\n");
		const header = editor.view.dom.querySelector(".task-header")!;

		expect(header.querySelector(".task-score")).not.toBeNull();
		expect(header.querySelector<HTMLInputElement>(".task-points")!.value).toBe("4");
		expect(header.querySelector<HTMLInputElement>(".task-points-label")!.value).toBe("Punkte");
		expect(header.textContent).toBe("Points / 4 Punkte");
	});

	it("names the points on screen instead of leaving a bare P to explain them", () => {
		load(":::task{points=4 label=P}\nDo it.\n:::\n");
		const header = editor.view.dom.querySelector(".task-header")!;

		expect(header.querySelector(".task-points-caption")!.textContent).toBe("Points");
		expect(header.querySelector<HTMLInputElement>(".task-points")!.title).toBe("Points for this task");
		expect(header.querySelector<HTMLInputElement>(".task-points-label")!.placeholder).toBe("Pts.");
		expect(header.querySelector(".task-points-print")!.textContent).toBe("4 P");
	});

	it("turns the points of a task without points on from the hint where they appear and focuses them", () => {
		localStorage.clear();
		editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions, content: parseWorksheet(":::task\nDo it.\n:::\n").content });
		const add = editor.view.dom.querySelector<HTMLButtonElement>(".task-points-add")!;
		expect(add.textContent).toBe("Points");

		add.click();

		expect(markdown()).toBe(":::task{points=1 label=P}\nDo it.\n:::\n");
		expect(document.activeElement).toBe(editor.view.dom.querySelector(".task-points"));
		editor.view.dom.parentElement!.remove();
	});

	it("prints the points and their text as text, without the width of the fields", () => {
		load(":::task{points=2 label=P}\nDo it.\n:::\n\n:::task{points=3}\nDo it.\n:::\n");
		const printed = () => [...editor.view.dom.querySelectorAll(".task-points-print")].map(text => text.textContent);
		expect(printed()).toEqual(["2 P", "3"]);

		const label = editor.view.dom.querySelector<HTMLInputElement>(".task-points-label")!;
		label.value = "Pkt.";
		label.dispatchEvent(new Event("change"));
		expect(printed()).toEqual(["2 Pkt.", "3"]);
	});

	it("keeps the points a worksheet already has", () => {
		load(":::task{points=3}\nDo it.\n:::\n");

		expect(hasPoints(selectFirst())).toBe(true);
		expect(markdown()).toBe(":::task{points=3}\nDo it.\n:::\n");
	});

	it("duplicates a block right after it and selects the copy", () => {
		load(":::task{points=1}\nDo it.\n:::\n\nAfter.\n");

		duplicateBlock(editor, selectFirst());

		expect(markdown()).toBe(":::task{points=1}\nDo it.\n:::\n\n:::task{points=1}\nDo it.\n:::\n\nAfter.\n");
		expect(editor.state.selection.from).toBe(editor.state.doc.child(0).nodeSize);
	});

	it("turns columns back into a single block when the other one is deleted", () => {
		load(":::::columns\n::::column\n:::task\nLeft\n:::\n::::\n\n::::column\nRight\n::::\n:::::\n");
		const right = blockAt(editor, editor.view.dom.querySelector(".column > p")!.firstChild!)!;

		deleteBlock(editor, right);

		expect(markdown()).toBe(":::task\nLeft\n:::\n");
	});

	it("keeps a column while it holds other blocks and turns the blocks of the last column back into blocks of the worksheet", () => {
		load("::::columns\n:::column\nA\n\nB\n:::\n\n:::column\nC\n:::\n::::\n");
		const find = (text: string) => blockAt(editor, [...editor.view.dom.querySelectorAll(".column > p")].find(p => p.textContent === text)!.firstChild!)!;

		deleteBlock(editor, find("B"));
		expect(markdown()).toBe("::::columns\n:::column\nA\n:::\n\n:::column\nC\n:::\n::::\n");

		editor.commands.insertContentAt(find("A").pos + find("A").node.nodeSize, { type: "paragraph", content: [{ type: "text", text: "B" }] });
		deleteBlock(editor, find("C"));
		expect(markdown()).toBe("A\n\nB\n");
	});

	/** Deletes from the text like the delete button does, and returns the text the cursor is in then. */
	function deleteFrom(text: string): string {
		editor.state.doc.descendants((node, pos) => void (node.text === text && editor.commands.setTextSelection(pos + 1)));
		deleteBlock(editor, deletableAtCursor(editor)!);
		return editor.state.selection.$from.parent.textContent;
	}

	it("deletes the subtask the cursor is in and goes on to the one beside it, up to the list itself", () => {
		load(":::task\nLook.\n\n1. One\n2. Two\n3. Three\n:::\n\nAfter.\n");

		expect(deleteFrom("One")).toBe("Two");
		expect(markdown()).toBe(":::task\nLook.\n\n1. Two\n2. Three\n:::\n\nAfter.\n");
		expect(deleteFrom("Three")).toBe("Two");
		expect(markdown()).toBe(":::task\nLook.\n\n1. Two\n:::\n\nAfter.\n");
		expect(deleteFrom("Two")).toBe("Look.");
		expect(markdown()).toBe(":::task\nLook.\n:::\n\nAfter.\n");
	});

	it("deletes the answer the cursor is in, also below a subtask, whose text and other answers stay", () => {
		load(":::task\nLook.\n\n1. One\n\n   - [ ] Yes\n   - [x] No\n2. Two\n:::\n");

		expect(deleteFrom("No")).toBe("Yes");
		expect(markdown()).toBe(":::task\nLook.\n\n1. One\n   - [ ] Yes\n2. Two\n:::\n");
		expect(deleteFrom("Yes")).toBe("One");
		expect(markdown()).toBe(":::task\nLook.\n\n1. One\n2. Two\n:::\n");
	});

	it("deletes the blocks of a column in a task one by one and stays in the task when the columns are gone", () => {
		load(":::::task\nLook.\n\n::::columns\n:::column\n1. Angle\n:::\n\n:::column\nguessed\n\nmeasured\n:::\n::::\n:::::\n\nAfter.\n");

		expect(deleteFrom("guessed")).toBe("measured");
		expect(markdown()).toBe(":::::task\nLook.\n\n::::columns\n:::column\n1. Angle\n:::\n\n:::column\nmeasured\n:::\n::::\n:::::\n\nAfter.\n");
		expect(deleteFrom("measured")).toBe("Angle");
		expect(markdown()).toBe(":::task\nLook.\n\n1. Angle\n:::\n\nAfter.\n");
	});

	it("takes the column of its only subtask along", () => {
		load(":::::task\nLook.\n\n::::columns\n:::column\n1. Angle\n:::\n\n:::column\nguessed\n:::\n::::\n:::::\n\nAfter.\n");

		expect(deleteFrom("Angle")).toBe("guessed");
		expect(markdown()).toBe(":::task\nLook.\n\nguessed\n:::\n\nAfter.\n");
	});

	it("deletes the blocks in the columns of a styled box one by one and keeps the box", () => {
		load(":::::block{border=line}\n::::columns\n:::column\nSketch\n:::\n\n:::column\nConstruct\n\nPrecisely\n:::\n::::\n:::::\n\nAfter.\n");

		expect(deleteFrom("Construct")).toBe("Precisely");
		expect(deleteFrom("Precisely")).toBe("Sketch");
		expect(markdown()).toBe(":::block{border=line}\nSketch\n:::\n\nAfter.\n");
	});

	it("deletes the whole task from its title or its question, and one of its other blocks from that block", () => {
		const source = ":::task{title=Angles}\nLook.\n\nMeasure.\n:::\n\nAfter.\n";
		load(source);

		expect(deleteFrom("Measure.")).toBe("Look.");
		expect(markdown()).toBe(source.replace("Measure.\n", "").replace("Look.\n\n", "Look.\n"));
		expect(deleteFrom("Look.")).toBe("After.");
		expect(markdown()).toBe("After.\n");

		editor.commands.setContent(parseWorksheet(source).content);
		deleteFrom("Angles");
		expect(markdown()).toBe("After.\n");
	});

	it("deletes only the image selected in a subtask", () => {
		load(":::task\nLook.\n\n1. One\n\n   ![A](/images/a.png)\n2. Two\n:::\n");
		editor.state.doc.descendants((node, pos) => void (node.type.name === "image" && editor.commands.setNodeSelection(pos)));

		deleteBlock(editor, deletableAtCursor(editor)!);

		expect(markdown()).toBe(":::task\nLook.\n\n1. One\n2. Two\n:::\n");
	});

	it("finds and selects blocks inside a task but offers no style for them", () => {
		load(":::task\nLook.\n\n![A](/images/a.png)\n:::\n");
		const look = blockAt(editor, editor.view.dom.querySelector(".task-body > p")!.firstChild!)!;

		editor.commands.setNodeSelection(look.pos);

		expect(selectedBlock(editor)?.node.textContent).toBe("Look.");
		expect(isStyleable(editor, selectedBlock(editor)!)).toBe(false);
		expect(isStyleable(editor, selectFirst())).toBe(true);
	});

	it("finds and selects the blocks of a styled box, which take no style of their own, but a box with a single block as a whole", () => {
		load(":::block{border=line}\n## Note\n\nText.\n:::\n\n:::block{border=line}\nFramed.\n:::\n");
		const find = (text: string) => blockAt(editor, [...editor.view.dom.querySelectorAll(".box > *")].find(block => block.textContent === text)!.firstChild!)!;

		expect(find("Text.").node.type.name).toBe("paragraph");
		expect(find("Framed.").node.type.name).toBe("box");
		expect(blockAt(editor, editor.view.dom.querySelector(".box")!)?.node.type.name).toBe("box");
		editor.commands.setNodeSelection(find("Text.").pos);
		expect(selectedBlock(editor)?.node.textContent).toBe("Text.");
		expect(isStyleable(editor, selectedBlock(editor)!)).toBe(false);
		expect(isStyleable(editor, selectFirst())).toBe(true);
	});

	it("puts a block of a styled box beside the previous one, and turns the columns back into blocks of the box when one is deleted", () => {
		load(":::block{border=line}\n## Note\n\nSketch\n\nConstruct\n:::\n");
		const find = (text: string) => blockAt(editor, [...editor.view.dom.querySelectorAll(".box p")].find(block => block.textContent === text)!.firstChild!)!;

		putBesidePrevious(editor, find("Construct"));
		expect(markdown()).toBe(":::::block{border=line}\n## Note\n\n::::columns\n:::column\nSketch\n:::\n\n:::column\nConstruct\n:::\n::::\n:::::\n");
		expect(selectedBlock(editor)?.node.textContent).toBe("Construct");

		deleteBlock(editor, find("Sketch"));
		expect(markdown()).toBe(":::block{border=line}\n## Note\n\nConstruct\n:::\n");
	});

	it("puts no block of a styled box in a column beside another, as columns do not nest", () => {
		load(":::::columns\n::::column\n:::block{border=line}\nA\n\nB\n:::\n::::\n\n::::column\nC\n::::\n:::::\n");
		const b = blockAt(editor, [...editor.view.dom.querySelectorAll(".box > p")][1].firstChild!)!;

		expect(b.node.textContent).toBe("B");
		expect(canPutBesidePrevious(editor, b)).toBe(false);
	});

	it("treats the title of a task as part of the task, which is neither dragged nor put beside on its own", () => {
		load(":::task{title=Lesen}\nLook.\n:::\n");

		expect(blockAt(editor, editor.view.dom.querySelector(".task-title")!.firstChild!)?.node.type.name).toBe("task");
		editor.commands.setNodeSelection(1 + editor.state.doc.child(0).child(0).nodeSize);
		expect(selectedBlock(editor)?.node.textContent).toBe("Look.");
		expect(canPutBesidePrevious(editor, selectedBlock(editor)!)).toBe(false);
	});

	it("gives a table a style by wrapping it in a styled block, without offering to align it", () => {
		load("| x |\n| --- |\n| 1 |\n");
		const table = selectFirst();

		setBlockStyle(editor, table, { border: "dashed", background: null, pattern: null, icon: null, align: null });

		expect(isStyleable(editor, table)).toBe(true);
		expect(isAlignable(table)).toBe(false);
		expect(markdown()).toBe(":::block{border=dashed}\n| x |\n| --- |\n| 1 |\n:::\n");
	});

	it("puts the selected block beside the previous one and keeps it selected", () => {
		load("First.\n\nSecond.\n");
		editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);

		putBesidePrevious(editor, selectedBlock(editor)!);

		expect(markdown()).toBe("::::columns\n:::column\nFirst.\n:::\n\n:::column\nSecond.\n:::\n::::\n");
		expect(selectedBlock(editor)?.node.textContent).toBe("Second.");
	});

	it("puts a block of a task beside the previous block of the task", () => {
		load(":::task\nLook.\n\n![A](/images/a.png)\n\n![B](/images/b.png)\n:::\n");
		const task = editor.state.doc.child(0);
		editor.commands.setNodeSelection(1 + task.child(0).nodeSize + task.child(1).nodeSize);

		putBesidePrevious(editor, selectedBlock(editor)!);

		expect(markdown()).toBe(":::::task\nLook.\n\n::::columns\n:::column\n![A](/images/a.png)\n:::\n\n:::column\n![B](/images/b.png)\n:::\n::::\n:::::\n");
	});

	it("adds the selected block as a new column to the columns before it, up to four columns", () => {
		const columns = (...texts: string[]) => `::::columns\n${texts.map(text => `:::column\n${text}\n:::`).join("\n\n")}\n::::\n`;
		load(columns("A", "B", "C") + "\nD\n\nE\n");
		const next = () => editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);

		next();
		putBesidePrevious(editor, selectedBlock(editor)!);
		next();

		expect(markdown()).toBe(columns("A", "B", "C", "D") + "\nE\n");
		expect(canPutBesidePrevious(editor, selectedBlock(editor)!)).toBe(false);
	});

	it("puts no block beside the previous one at the start, inside columns or next to a page break", () => {
		load("::::columns\n:::column\nA\n:::\n\n:::column\nB\n:::\n::::\n\n::pagebreak\n\nC\n");

		expect(canPutBesidePrevious(editor, selectFirst())).toBe(false);
		editor.commands.setNodeSelection(1 + editor.state.doc.child(0).child(0).nodeSize + 1);
		expect(selectedBlock(editor)?.node.textContent).toBe("B");
		expect(canPutBesidePrevious(editor, selectedBlock(editor)!)).toBe(false);
		editor.commands.setNodeSelection(editor.state.doc.content.size - editor.state.doc.lastChild!.nodeSize);
		expect(canPutBesidePrevious(editor, selectedBlock(editor)!)).toBe(false);
	});

	it("picks blocks with Ctrl+click in addition to the selected one and lets go of them on the next plain selection", () => {
		load("A\n\nB\n\nC\n");
		const ctrlClick = (index: number) => editor.view.dom.children[index].dispatchEvent(new MouseEvent("mousedown", { button: 0, ctrlKey: true, bubbles: true }));
		selectFirst();

		ctrlClick(2);
		expect(pickedBlocks(editor).map(block => block.node.textContent)).toEqual(["A", "C"]);
		ctrlClick(0);
		expect(pickedBlocks(editor).map(block => block.node.textContent)).toEqual(["C"]);
		ctrlClick(2);
		ctrlClick(1);
		expect(pickedBlocks(editor).map(block => block.node.textContent)).toEqual(["B"]);

		selectFirst();
		expect(pickedBlocks(editor)).toEqual([]);
	});

	it("keeps picked blocks when a plugin appends the trailing paragraph and lets go of them on an edit", () => {
		load(":::task\nDo it.\n:::\n");

		togglePickedBlock(editor, { pos: 0, node: editor.state.doc.child(0) });
		expect(pickedBlocks(editor).map(block => block.node.type.name)).toEqual(["task"]);

		editor.commands.insertContentAt(editor.state.doc.content.size, "More.");
		expect(pickedBlocks(editor)).toEqual([]);
	});

	it("never picks a block together with a block inside it", () => {
		load(":::task\nDo it.\n:::\n\nAfter.\n");
		togglePickedBlock(editor, { pos: 1, node: editor.state.doc.child(0).child(0) });

		togglePickedBlock(editor, { pos: 0, node: editor.state.doc.child(0) });

		expect(pickedBlocks(editor).map(block => block.node.type.name)).toEqual(["task"]);
	});
});
