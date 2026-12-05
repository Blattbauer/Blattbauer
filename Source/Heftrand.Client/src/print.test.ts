// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { footerContent, headerPage, type HeaderLook, showFooter, solutionCopy } from "./print";

describe("solution copy", () => {
	it("copies the sheet in solution mode with the ticked answers and without its ids", () => {
		const sheet = document.createElement("article");
		sheet.className = "sheet";
		sheet.innerHTML = `<header id="sheet-header" data-title="Fractions"></header><input type="checkbox"><input type="checkbox">`;
		sheet.querySelectorAll("input")[1].checked = true;

		const copy = solutionCopy(sheet);

		expect([copy.className, copy.dataset.mode]).toEqual(["sheet print-copy", "solution"]);
		expect([...copy.querySelectorAll("input")].map(input => input.checked)).toEqual([false, true]);
		expect(copy.querySelector("header")!.outerHTML).toBe("<header data-title=\"Fractions\"></header>");
	});
});

describe("header", () => {
	const look: HeaderLook = { title: "Fractions", subtitle: "Grade 6", solution: "", fill: "", font: "system-ui, sans-serif", ink: "#1d2733", muted: "#6b7785", accent: "#2f6fdb" };
	/** Ten pixels per character, so a line of 180mm holds 68 of them. */
	const measure = (text: string) => text.length * 10;
	const image = (rule: string) => new DOMParser().parseFromString(decodeURIComponent(rule.match(/data:image\/svg\+xml,([^"]*)/)![1]), "image/svg+xml").documentElement;
	const texts = (rule: string) => [...image(rule).querySelectorAll("text")].map(text => text.textContent);

	it("prints each sheet on pages of its own name, whose top margin shows its header", () => {
		const rule = headerPage("sheet-2", look, measure);

		expect(rule).toContain("[data-page=\"sheet-2\"] { page: sheet-2; }");
		expect(rule).toContain("@page sheet-2 { margin-top: calc(15mm + 62px + 1rem); @top-center { content: url(\"data:image/svg+xml,");
		expect(texts(rule)).toEqual(["Fractions", "Grade 6"]);
		expect(image(rule).querySelector("rect")!.getAttribute("fill")).toBe("#2f6fdb");
	});

	it("draws a colored header as a band with white text", () => {
		const rule = headerPage("sheet-1", { ...look, fill: "#2e7d32" }, measure);

		expect(rule).toContain("margin-top: calc(15mm + 71.2px + 1rem)");
		expect(image(rule).querySelector("rect")!.getAttribute("fill")).toBe("#2e7d32");
		expect([...image(rule).querySelectorAll("text")].map(text => text.getAttribute("fill"))).toEqual(["white", "rgb(255 255 255 / 0.85)"]);
	});

	it("labels a solution and leaves room for the label", () => {
		const title = "x".repeat(60);

		const rule = headerPage("sheet-1", { ...look, title, solution: "Lösung" }, measure);

		expect(texts(rule)).toEqual([`${"x".repeat(55)}…`, "Grade 6", "Lösung"]);
		expect(texts(headerPage("sheet-1", { ...look, title }, measure))[0]).toBe(title);
	});

	it("gives the pages of a sheet their own footer when it has one", () => {
		expect(headerPage("sheet-1", look, measure)).not.toContain("@bottom-center");
		expect(headerPage("sheet-1", look, measure, "Blatt 2, Seite {page}")).toMatch(/\} @bottom-center \{ content: "Blatt 2, Seite " counter\(page\);[^}]*\} \}$/);
	});

	it("keeps text that looks like markup as text", () => {
		expect(texts(headerPage("sheet-1", { ...look, title: "<b>A & B</b>", subtitle: "\"quoted\"" }, measure))).toEqual(["<b>A & B</b>", "\"quoted\""]);
	});
});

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
