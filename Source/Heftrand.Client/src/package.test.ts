import { describe, expect, it } from "vitest";
import { inPackageOrder, parsePackage, serializePackage, sheetFooter } from "./package";

describe("package file", () => {
	const empty = { title: "", description: "", language: "", color: "", footer: "", order: [] };

	it("keeps the title, the look of the cover, the footer and the order in the front matter and the description below", () => {
		const pack = { title: "Bruchrechnen", description: "Für die 6. Klasse.\n\nMit Test am Ende.", language: "de", color: "blue", footer: "Blatt {worksheet}", order: ["basics.md", "test.md"] };

		const source = serializePackage(pack);

		expect(source).toBe("---\ntitle: Bruchrechnen\nlanguage: de\ncolor: blue\nfooter: Blatt {worksheet}\norder:\n  - basics.md\n  - test.md\n---\n\nFür die 6. Klasse.\n\nMit Test am Ende.\n");
		expect(parsePackage(source)).toEqual(pack);
	});

	it("leaves out what is not set", () => {
		expect(serializePackage({ ...empty, order: ["a.md"] })).toBe("---\norder:\n  - a.md\n---\n");
		expect(serializePackage({ ...empty, description: "Only text." })).toBe("Only text.\n");
		expect(parsePackage("Only text.\n")).toEqual({ ...empty, description: "Only text." });
	});

	it("reads a broken or unusual front matter as an empty package", () => {
		expect(parsePackage("---\ntitle: [\n---\n")).toEqual(empty);
		expect(parsePackage("---\ntitle: 7\norder: basics.md\n---\n")).toEqual(empty);
	});

	it("numbers the worksheets in the footer", () => {
		expect(sheetFooter("Blatt {worksheet} von {worksheets}, Seite {page}", 2, 5)).toBe("Blatt 2 von 5, Seite {page}");
	});
});

describe("package order", () => {
	const worksheets = [
		{ file: "Fractions/adding.md", title: "Adding" },
		{ file: "Fractions/basics.md", title: "Basics" },
		{ file: "Fractions/test.md", title: "Test" },
		{ file: "Fractions/another.md", title: "Another" },
	];

	it("puts the worksheets in the order of the package, the others after them by title, and skips names that are gone", () => {
		expect(inPackageOrder(worksheets, ["test.md", "gone.md", "basics.md"]).map(worksheet => worksheet.title)).toEqual(["Test", "Basics", "Adding", "Another"]);
	});
});
