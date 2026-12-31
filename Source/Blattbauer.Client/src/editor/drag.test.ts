// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { addMissingBrowserApis } from "../test/page";
import { enableDrag, type DragItem } from "./drag";
import { extensions } from "./extensions";

addMissingBrowserApis();

let editor: Editor;
afterEach(() => editor.destroy());

const rowHeight = 100;
const width = 400;
const taskIndent = 40;

function load(source: string) {
	editor = new Editor({ element: document.createElement("div"), extensions, content: parseWorksheet(source).content });
}

const markdown = () => serializeWorksheet({ meta: {}, content: editor.getJSON() });

/** Columns whose columns each hold one paragraph of the given text. */
const columns = (...texts: string[]) => `::::columns\n${texts.map(text => `:::column\n${text}\n:::`).join("\n\n")}\n::::\n`;

/**
 * Lays the blocks out like the browser would: rows of 100px below each other, columns sharing the width equally with their blocks below each other,
 * and the blocks of a task or styled box below each other right of its number or icon.
 */
function layOut() {
	const place = (pos: number, left: number, right: number, top: number, height: number) => {
		(editor.view.nodeDOM(pos) as HTMLElement).getBoundingClientRect = () => new DOMRect(left, top, right - left, height);
	};
	const placeRow = (row: PmNode, rowPos: number, start: number, top: number, height: number) => {
		place(rowPos, start, width, top, height);
		if (row.type.name === "columns") {
			const share = (width - start) / row.childCount;
			row.forEach((column, columnOffset, columnIndex) => {
				const left = start + columnIndex * share;
				const columnPos = rowPos + 1 + columnOffset;
				const blockHeight = height / column.childCount;
				place(columnPos, left, left + share, top, height);
				column.forEach((_, offset, block) => place(columnPos + 1 + offset, left, left + share, top + block * blockHeight, blockHeight));
			});
		}
		if (row.type.name === "task" || row.type.name === "box") {
			const share = height / row.childCount;
			row.forEach((block, offset, index) => placeRow(block, rowPos + 1 + offset, taskIndent, top + index * share, share));
		}
	};
	editor.state.doc.forEach((row, rowPos, index) => placeRow(row, rowPos, 0, index * rowHeight, rowHeight - 10));
}

function blockAt(...path: number[]): DragItem {
	let pos = 0;
	let parent = editor.state.doc;
	for (const [depth, index] of path.entries()) {
		pos += depth > 0 ? 1 : 0;
		for (let child = 0; child < index; child++) {
			pos += parent.child(child).nodeSize;
		}
		parent = parent.child(index);
	}
	return { node: parent, pos, label: parent.type.name };
}

function drag(item: DragItem, x: number, y: number) {
	layOut();
	const handle = document.createElement("button");
	enableDrag(handle, editor, document.createElement("div"), () => item);
	handle.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: -50, clientY: -50 }));
	window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
	window.dispatchEvent(new MouseEvent("pointerup", { clientX: x, clientY: y }));
}

describe("dragging blocks", () => {
	it("moves a block below the lower half of another one", () => {
		load("First.\n\nSecond.\n\nThird.\n");

		drag(blockAt(0), 200, rowHeight + 70);

		expect(markdown()).toBe("Second.\n\nFirst.\n\nThird.\n");
	});

	it("puts a block beside another one when dropped on its outer edge", () => {
		load("Text.\n\n:::task\nDo it.\n:::\n");

		drag(blockAt(0), width - 10, rowHeight + 40);

		expect(markdown()).toBe(":::::columns\n::::column\n:::task\nDo it.\n:::\n::::\n\n::::column\nText.\n::::\n:::::\n");
	});

	it("adds a third column to existing columns", () => {
		load(columns("A", "B") + "\nC\n");

		drag(blockAt(1), 5, 40);

		expect(markdown()).toBe(columns("C", "A", "B"));
	});

	it("adds a fourth column to existing columns", () => {
		load(columns("A", "B", "C") + "\nD\n");

		drag(blockAt(1), 5, 40);

		expect(markdown()).toBe(columns("D", "A", "B", "C"));
	});

	it("puts a block into a column of full columns instead of making a fifth one", () => {
		load(columns("A", "B", "C", "D") + "\nE\n");

		drag(blockAt(1), 5, 20);

		expect(markdown()).toBe(columns("E\n\nA", "B", "C", "D"));
	});

	it("keeps the space above columns for putting a block before the whole columns", () => {
		load("Top.\n\n" + columns("A", "B") + "\nE\n");

		drag(blockAt(2), 100, rowHeight - 5);

		expect(markdown()).toBe("Top.\n\nE\n\n" + columns("A", "B"));
	});

	it("stacks a block below a block of a column when dropped on its lower half between the edges", () => {
		load(columns("A", "B") + "\nC\n");

		drag(blockAt(1), 100, 70);

		expect(markdown()).toBe(columns("A\n\nC", "B"));
	});

	it("moves a block within its column and to another column, which keeps the column it leaves while it holds other blocks", () => {
		load(columns("A\n\nB", "C"));

		drag(blockAt(0, 0, 0), 100, 70);
		expect(markdown()).toBe(columns("B\n\nA", "C"));

		drag(blockAt(0, 0, 1), 300, 70);
		expect(markdown()).toBe(columns("B", "C\n\nA"));
	});

	it("reorders blocks within full columns", () => {
		load(columns("A", "B", "C"));

		drag(blockAt(0, 0, 0), width - 5, 40);

		expect(markdown()).toBe(columns("B", "C", "A"));
	});

	it("dissolves columns when a block is dragged out of them", () => {
		load(columns("A", "B") + "\nC\n");

		drag(blockAt(0, 1, 0), 200, rowHeight + 70);

		expect(markdown()).toBe("A\n\nC\n\nB\n");
	});

	it("inserts a new block from the menu where it is dropped", () => {
		load("First.\n\nSecond.\n");
		const heading = editor.schema.nodeFromJSON({ type: "heading", attrs: { level: 2 } });

		drag({ node: heading, label: "Heading" }, 200, rowHeight + 20);

		expect(editor.getJSON().content!.map(block => block.type)).toEqual(["paragraph", "heading", "paragraph"]);
		expect(editor.state.selection.$from.parent.type.name).toBe("heading");
	});

	it("leaves the worksheet alone when a block is dropped onto itself", () => {
		load("First.\n\nSecond.\n");

		drag(blockAt(0), 200, 40);

		expect(markdown()).toBe("First.\n\nSecond.\n");
	});

	it("puts a block beside a block of a task when dropped on its edge inside the task", () => {
		load(":::task\n![A](/images/a.png)\n:::\n\n![B](/images/b.png)\n");

		drag(blockAt(1), 280, 40);

		expect(markdown()).toBe(":::::task\n::::columns\n:::column\n![A](/images/a.png)\n:::\n\n:::column\n![B](/images/b.png)\n:::\n::::\n:::::\n");
	});

	it("keeps the outer edges of a task for putting a block beside the whole task", () => {
		load(":::task\n![A](/images/a.png)\n:::\n\n![B](/images/b.png)\n");

		drag(blockAt(1), width - 10, 40);

		expect(markdown()).toBe(":::::columns\n::::column\n:::task\n![A](/images/a.png)\n:::\n::::\n\n::::column\n![B](/images/b.png)\n::::\n:::::\n");
	});

	it("puts a block that a task cannot hold above the task instead of into it", () => {
		load(":::task\nDo it.\n:::\n\n## Title\n");

		drag(blockAt(1), 280, 40);

		expect(markdown()).toBe("## Title\n\n:::task\nDo it.\n:::\n");
	});

	it("dissolves columns inside a task when a block is dragged out of them", () => {
		load(`:::::task\n${columns("A", "B")}:::::\n\nC\n`);

		drag(blockAt(0, 0, 0, 0), 200, rowHeight + 70);

		expect(markdown()).toBe(":::task\nB\n:::\n\nC\n\nA\n");
	});

	it("puts a block in front of a table that opens a task when dropped on the table's upper half", () => {
		load("Text.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");

		drag(blockAt(0), 200, rowHeight + 20);

		expect(markdown()).toBe(":::task\nText.\n\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");
	});

	it("puts a new block from the menu below a block of a task when dropped on its lower half", () => {
		load(":::task\nFirst.\n\nSecond.\n:::\n");

		drag({ node: editor.schema.nodeFromJSON({ type: "paragraph", content: [{ type: "text", text: "New." }] }), label: "Text" }, 200, 30);

		expect(markdown()).toBe(":::task\nFirst.\n\nNew.\n\nSecond.\n:::\n");
	});

	it("puts a block into a styled box below one of its blocks, or beside it when dropped on its edge inside the box", () => {
		load(":::block{background=blue}\nAbove.\n\nBelow.\n:::\n\n![B](/images/b.png)\n");
		drag(blockAt(1), 200, 30);
		expect(markdown()).toBe(":::block{background=blue}\nAbove.\n\n![B](/images/b.png)\n\nBelow.\n:::\n");
		editor.destroy();

		load(":::block{background=blue}\nAbove.\n\nBelow.\n:::\n\n![B](/images/b.png)\n");
		drag(blockAt(1), 280, 70);
		expect(markdown()).toBe(`:::::block{background=blue}\nAbove.\n\n${columns("Below.", "![B](/images/b.png)")}:::::\n`);
	});

	it("stacks picked blocks of a styled box in one of its columns", () => {
		load(`:::::block{background=blue}\n${columns("Sketch", "Construct")}\nHow\n\n![A](/images/a.png)\n:::::\n`);
		const picked = blockAt(0, 1);

		drag({ ...picked, others: [{ ...blockAt(0, 2), pos: blockAt(0, 2).pos! }] }, 260, 25);

		expect(markdown()).toBe(`:::::block{background=blue}\n${columns("Sketch", "Construct\n\nHow\n\n![A](/images/a.png)")}:::::\n`);
	});

	it("removes a styled box whose blocks are all dragged out of it", () => {
		load(`:::::block{background=blue}\n${columns("A", "B")}:::::\n\nC\n`);

		drag({ ...blockAt(0, 0, 0, 0), others: [{ ...blockAt(0, 0, 1, 0), pos: blockAt(0, 0, 1, 0).pos! }] }, 200, rowHeight + 70);

		expect(markdown()).toBe("C\n\nA\n\nB\n");
	});

	it("puts no columns into columns through a styled box, and none into a box that holds blocks the box cannot hold", () => {
		const box = `:::::block{background=blue}\n${columns("A", "B")}:::::\n`;
		load(box + "\nC\n");
		drag(blockAt(1), width - 10, 70);
		expect(markdown()).toBe(box + "\nC\n");
		editor.destroy();

		const sheet = ":::block{background=blue}\nText.\n:::\n\n" + columns("- A", "B");
		load(sheet);
		drag(blockAt(1), 200, 30);
		expect(markdown()).toBe(columns("- A", "B") + "\n:::block{background=blue}\nText.\n:::\n");
	});

	it("keeps the outer edges of a styled box for putting a block beside the whole box", () => {
		load(":::block{background=blue}\nText.\n:::\n\n![B](/images/b.png)\n");

		drag(blockAt(1), width - 10, 40);

		expect(markdown()).toBe(":::::columns\n::::column\n:::block{background=blue}\nText.\n:::\n::::\n\n::::column\n![B](/images/b.png)\n::::\n:::::\n");
	});

	it("keeps the space above a task for putting a block before the whole task", () => {
		load("Text.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n\nLast.\n");

		drag(blockAt(2), 200, rowHeight - 5);

		expect(markdown()).toBe("Text.\n\nLast.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");
	});
});

describe("dragging picked blocks", () => {
	const together = (...items: DragItem[]): DragItem => ({ ...items[0], others: items.slice(1).map(item => ({ pos: item.pos!, node: item.node })) });

	it("moves picked blocks together in the order of the worksheet", () => {
		load("A\n\nB\n\nC\n\nD\n");

		drag(together(blockAt(2), blockAt(0)), 200, 3 * rowHeight + 70);

		expect(markdown()).toBe("B\n\nD\n\nA\n\nC\n");
	});

	it("puts picked blocks beside a block in one column", () => {
		load("A\n\nB\n\nC\n");

		drag(together(blockAt(0), blockAt(1)), width - 10, 2 * rowHeight + 40);

		expect(markdown()).toBe(columns("C", "A\n\nB"));
	});

	it("takes along the columns whose blocks are all picked", () => {
		load(columns("A", "B") + "\nC\n");

		drag(together(blockAt(0, 0, 0), blockAt(0, 1, 0)), 200, rowHeight + 70);

		expect(markdown()).toBe("C\n\nA\n\nB\n");
	});

	it("puts picked blocks above or below a row only if the worksheet can hold them all", () => {
		load(":::task\nDo.\n\n1. a\n2. b\n:::\n\nZ\n\nW\n");
		const subtasks = blockAt(0, 1);

		drag(together(subtasks, blockAt(1)), 200, 2 * rowHeight + 70);

		expect(markdown()).toBe(":::task\nDo.\n\n1. a\n2. b\n:::\n\nZ\n\nW\n");
	});

	it("leaves the worksheet alone when picked blocks are dropped onto one of them", () => {
		load("A\n\nB\n\nC\n");

		drag(together(blockAt(0), blockAt(2)), 200, 2 * rowHeight + 20);

		expect(markdown()).toBe("A\n\nB\n\nC\n");
	});
});
