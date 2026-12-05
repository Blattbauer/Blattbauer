import { describe, expect, it } from "vitest";
import { inPackageOrder, parsePackage, serializePackage } from "./package";

describe("package file", () => {
	it("keeps the title and the order in the front matter and the description below", () => {
		const pack = { title: "Bruchrechnen", description: "Für die 6. Klasse.\n\nMit Test am Ende.", order: ["basics.md", "test.md"] };

		const source = serializePackage(pack);

		expect(source).toBe("---\ntitle: Bruchrechnen\norder:\n  - basics.md\n  - test.md\n---\n\nFür die 6. Klasse.\n\nMit Test am Ende.\n");
		expect(parsePackage(source)).toEqual(pack);
	});

	it("leaves out what is not set", () => {
		expect(serializePackage({ title: "", description: "", order: ["a.md"] })).toBe("---\norder:\n  - a.md\n---\n");
		expect(serializePackage({ title: "", description: "Only text.", order: [] })).toBe("Only text.\n");
		expect(parsePackage("Only text.\n")).toEqual({ title: "", description: "Only text.", order: [] });
	});

	it("reads a broken or unusual front matter as an empty package", () => {
		expect(parsePackage("---\ntitle: [\n---\n")).toEqual({ title: "", description: "", order: [] });
		expect(parsePackage("---\ntitle: 7\norder: basics.md\n---\n")).toEqual({ title: "", description: "", order: [] });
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
