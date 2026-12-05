// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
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

/** Lays the blocks out like the browser would: rows of 100px below each other, blocks in columns sharing the width equally, and the blocks of a task below each other right of its number. */
function layOut() {
	const place = (pos: number, left: number, right: number, top: number, height: number) => {
		(editor.view.nodeDOM(pos) as HTMLElement).getBoundingClientRect = () => new DOMRect(left, top, right - left, height);
	};
	editor.state.doc.forEach((row, rowPos, index) => {
		const top = index * rowHeight;
		place(rowPos, 0, width, top, rowHeight - 10);
		if (row.type.name === "columns") {
			const share = width / row.childCount;
			row.forEach((_, offset, column) => place(rowPos + 1 + offset, column * share, (column + 1) * share, top, rowHeight - 10));
		}
		if (row.type.name === "task") {
			const share = (rowHeight - 10) / row.childCount;
			row.forEach((_, offset, block) => place(rowPos + 1 + offset, taskIndent, width, top + block * share, share));
		}
	});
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

		expect(markdown()).toBe("::::columns\n:::task\nDo it.\n:::\n\nText.\n::::\n");
	});

	it("adds a third column to existing columns", () => {
		load(":::columns\nA\n\nB\n:::\n\nC\n");

		drag(blockAt(1), 5, 40);

		expect(markdown()).toBe(":::columns\nC\n\nA\n\nB\n:::\n");
	});

	it("adds a fourth column to existing columns", () => {
		load(":::columns\nA\n\nB\n\nC\n:::\n\nD\n");

		drag(blockAt(1), 5, 40);

		expect(markdown()).toBe(":::columns\nD\n\nA\n\nB\n\nC\n:::\n");
	});

	it("puts a block above full columns instead of making a fifth one", () => {
		load(":::columns\nA\n\nB\n\nC\n\nD\n:::\n\nE\n");

		drag(blockAt(1), 5, 20);

		expect(markdown()).toBe("E\n\n:::columns\nA\n\nB\n\nC\n\nD\n:::\n");
	});

	it("reorders blocks within full columns", () => {
		load(":::columns\nA\n\nB\n\nC\n:::\n");

		drag(blockAt(0, 0), width - 5, 40);

		expect(markdown()).toBe(":::columns\nB\n\nC\n\nA\n:::\n");
	});

	it("dissolves columns when a block is dragged out of them", () => {
		load(":::columns\nA\n\nB\n:::\n\nC\n");

		drag(blockAt(0, 1), 200, rowHeight + 70);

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

		expect(markdown()).toBe("::::task\n:::columns\n![A](/images/a.png)\n\n![B](/images/b.png)\n:::\n::::\n");
	});

	it("keeps the outer edges of a task for putting a block beside the whole task", () => {
		load(":::task\n![A](/images/a.png)\n:::\n\n![B](/images/b.png)\n");

		drag(blockAt(1), width - 10, 40);

		expect(markdown()).toBe("::::columns\n:::task\n![A](/images/a.png)\n:::\n\n![B](/images/b.png)\n::::\n");
	});

	it("puts a block that a task cannot hold above the task instead of into it", () => {
		load(":::task\nDo it.\n:::\n\n## Title\n");

		drag(blockAt(1), 280, 40);

		expect(markdown()).toBe("## Title\n\n:::task\nDo it.\n:::\n");
	});

	it("dissolves columns inside a task when a block is dragged out of them", () => {
		load("::::task\n:::columns\nA\n\nB\n:::\n::::\n\nC\n");

		drag(blockAt(0, 0, 0), 200, rowHeight + 70);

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

	it("keeps the space above a task for putting a block before the whole task", () => {
		load("Text.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n\nLast.\n");

		drag(blockAt(2), 200, rowHeight - 5);

		expect(markdown()).toBe("Text.\n\nLast.\n\n:::task\n| a | b |\n| --- | --- |\n| c | d |\n:::\n");
	});
});
