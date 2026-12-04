// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { footerContent, showFooter } from "./print";

describe("footer", () => {
	it.each([
		["Seite {page} / {pages}", "\"Seite \" counter(page) \" / \" counter(pages)"],
		["{page}", "counter(page)"],
		["Provided by \"Ms. Example\" \\ school", "\"Provided by \\\"Ms. Example\\\" \\\\ school\""],
		["{pagesize} stays text", "\"{pagesize} stays text\""],
		["", "none"],
	])("prints %j with the page counters as %s", (text, content) => {
		expect(footerContent(text)).toBe(content);
	});

	it("prints the day of printing for {date}, in the date format of the browser", () => {
		const content = footerContent("Stand: {date} · {page}", new Date(2026, 11, 3));

		expect(content).toMatch(/^"Stand: [^"]*" counter\(page\)$/);
		expect(content).toContain("2026");
		expect(content.match(/\d+/g)).toEqual(expect.arrayContaining(["03", "12", "2026"]));
		expect(content).not.toContain("{date}");
	});

	it("adds the footer to the page margins only when there is one", () => {
		showFooter("{page} / {pages}");
		const rules = [...document.head.querySelectorAll("style")].map(style => style.textContent).join("");
		expect(rules).toContain("@bottom-center { content: counter(page) \" / \" counter(pages);");

		showFooter("");
		expect([...document.head.querySelectorAll("style")].map(style => style.textContent).join("")).not.toContain("@page");
	});
});
