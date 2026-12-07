import { describe, expect, it } from "vitest";
import { compareVersions } from "./history";

describe("comparing versions", () => {
	it("shows a changed word within its sentence", () => {
		expect(compareVersions("# Fractions\n\nAdd the two fractions.\n", "# Fractions\n\nAdd the three fractions.\n")).toEqual({
			added: 1,
			removed: 1,
			changes: [{ parts: [{ text: "Add the " }, { text: "two", change: "removed" }, { text: "three", change: "added" }, { text: " fractions." }] }],
		});
	});

	it("counts added and removed paragraphs without their Markdown marks and fences", () => {
		const before = ":::task{points=2}\n**Old** task.\n:::\n";
		const after = ":::task{points=3}\n- [ ] New choice\n\n## Second part\n:::\n";
		expect(compareVersions(before, after)).toEqual({
			added: 2,
			removed: 1,
			changes: [
				{ parts: [{ text: "Old task.", change: "removed" }, { text: "New choice", change: "added" }] },
				{ parts: [{ text: "Second part", change: "added" }] },
			],
		});
	});

	it("names a changed figure once instead of showing its lines", () => {
		const before = "Look.\n\n:::figure\nA = (0, 0)\nB = (4, 0)\nsegment A B\n:::\n";
		const after = "Look.\n\n:::figure\nA = (0, 0)\nB = (5, 0)\nsegment A B \"c\"\n:::\n";
		expect(compareVersions(before, after)).toEqual({ added: 1, removed: 1, changes: [{ figure: true }] });
	});

	it("finds nothing to show when only the layout changed", () => {
		expect(compareVersions(":::task{points=2}\nDo it.\n:::\n", ":::task{points=4}\nDo it.\n:::\n")).toEqual({ added: 0, removed: 0, changes: [] });
	});

	it("shows a table row as its cells", () => {
		expect(compareVersions("| A | B |\n| --- | --- |\n", "| A | B |\n| --- | --- |\n| 1 | 2 |\n").changes).toEqual([{ parts: [{ text: "1 · 2", change: "added" }] }]);
	});
});
