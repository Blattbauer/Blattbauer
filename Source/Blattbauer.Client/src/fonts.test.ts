// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { embeddedFont, sheetFont } from "./fonts";

describe("fonts", () => {
	it("sets a worksheet in its font, or in the default for none or one Blattbauer does not have", () => {
		expect([sheetFont("andika"), sheetFont("playpen"), sheetFont(undefined), sheetFont("comic"), sheetFont("toString")])
			.toEqual(["Andika", "Playpen Sans", "Atkinson Hyperlegible Next", "Atkinson Hyperlegible Next", "Atkinson Hyperlegible Next"]);
	});

	it("registers the faces of every font for Latin and Latin Extended", () => {
		const faces = [...document.querySelectorAll("style")].map(style => style.textContent).join("\n");

		expect(faces.match(/@font-face/g)).toHaveLength(8);
		expect(faces).toContain("font-family: \"Playpen Sans\"; font-weight: 100 800;");
	});

	it("has nothing to embed before the faces of a font are loaded", () => {
		expect(embeddedFont("Andika")).toBe("");
	});
});
