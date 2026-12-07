import { describe, expect, it } from "vitest";
import { parseWorksheet, serializeWorksheet } from "./format/markdown";
import { gettingStarted } from "./getting-started";

describe("getting started worksheet", () => {
	it.each(["de", "en"] as const)("is written in the worksheet format, so Blattbauer saves it back unchanged (%s)", language => {
		const { markdown } = gettingStarted(language);

		expect(serializeWorksheet(parseWorksheet(markdown))).toBe(markdown);
	});
});
