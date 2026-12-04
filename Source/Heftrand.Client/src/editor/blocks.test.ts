// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "../format/markdown";
import { blockAt, deleteBlock, duplicateBlock, isStyleable, selectedBlock, setBlockStyle, styleOf, type Block } from "./blocks";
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

		setBlockStyle(editor, selectFirst(), { border: "line", background: null });
		expect(markdown()).toBe(":::block{border=line}\nRemember this.\n:::\n");

		const box = selectFirst();
		expect(styleOf(box)).toEqual({ border: "line", background: null });
		setBlockStyle(editor, box, { border: null, background: null });
		expect(markdown()).toBe("Remember this.\n");
	});

	it("styles a task in place and keeps it selected", () => {
		load(":::task{points=2}\nDo it.\n:::\n");

		setBlockStyle(editor, selectFirst(), { border: "dashed", background: "yellow" });

		expect(markdown()).toBe(":::task{points=2 border=dashed background=yellow}\nDo it.\n:::\n");
		expect(selectedBlock(editor)?.node.type.name).toBe("task");
	});

	it("finds blocks inside columns but offers no style for the columns themselves", () => {
		load("::::columns\n:::task\nLeft\n:::\n\nRight\n::::\n");
		const right = editor.view.dom.querySelector(".columns > p")!;

		const block = blockAt(editor, right.firstChild!)!;

		expect(block.node.type.name).toBe("paragraph");
		expect(isStyleable(block)).toBe(true);
		expect(isStyleable(selectFirst())).toBe(false);
	});

	it("duplicates a block right after it and selects the copy", () => {
		load(":::task{points=1}\nDo it.\n:::\n\nAfter.\n");

		duplicateBlock(editor, selectFirst());

		expect(markdown()).toBe(":::task{points=1}\nDo it.\n:::\n\n:::task{points=1}\nDo it.\n:::\n\nAfter.\n");
		expect(editor.state.selection.from).toBe(editor.state.doc.child(0).nodeSize);
	});

	it("turns columns back into a single block when the other one is deleted", () => {
		load("::::columns\n:::task\nLeft\n:::\n\nRight\n::::\n");
		const right = blockAt(editor, editor.view.dom.querySelector(".columns > p")!.firstChild!)!;

		deleteBlock(editor, right);

		expect(markdown()).toBe(":::task\nLeft\n:::\n");
	});
});
