// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { footerContent, headerPage, type HeaderLook, hintCardLabel, printCopy, showFooter, showHintCards } from "./print";

describe("hint cards", () => {
	it("collects the hints on cards after their sheet, labelled with their task in the language of the sheet", () => {
		const sheet = document.createElement("article");
		sheet.lang = "de";
		sheet.innerHTML = `<div class="hint-block" data-mode="card" data-task="3"><select class="hint-mode"></select><div class="hint-body"><p>Kürze zuerst.</p></div></div>`
			+ `<div class="hint-block" data-mode="upside" data-task="3"><div class="hint-body"><p>Oben</p></div></div>`
			+ `<div class="hint-block" data-mode="card" data-task="4" data-number="2"><div class="hint-body"><p>Zeichne.</p></div></div>`;

		showHintCards([sheet, document.createElement("article")]);

		expect(sheet.lastElementChild!.className).toBe("hint-cards");
		expect([...sheet.querySelectorAll(".hint-card")].map(card => card.innerHTML))
			.toEqual(["<strong>Tipp zu Aufgabe 3</strong><p>Kürze zuerst.</p>", "<strong>Tipp 2 zu Aufgabe 4</strong><p>Zeichne.</p>"]);
	});

	it("labels hints before the first task without a task", () => {
		expect([hintCardLabel(undefined, undefined, "en"), hintCardLabel(undefined, "2", "de"), hintCardLabel("1", "2", "en")]).toEqual(["Hint", "Tipp 2", "Hint 2 on task 1"]);
	});
});

describe("solution copy", () => {
	it("copies the sheet in solution mode with the ticked answers and without its ids", () => {
		const sheet = document.createElement("article");
		sheet.className = "sheet";
		sheet.innerHTML = `<header id="sheet-header" data-title="Fractions"></header><input type="checkbox"><input type="checkbox">`;
		sheet.querySelectorAll("input")[1].checked = true;

		const copy = printCopy(sheet, "solution");

		expect([copy.className, copy.dataset.mode]).toEqual(["sheet print-copy", "solution"]);
		expect([...copy.querySelectorAll("input")].map(input => input.checked)).toEqual([false, true]);
		expect(copy.querySelector("header")!.outerHTML).toBe("<header data-title=\"Fractions\"></header>");
	});
});

describe("header", () => {
	const look: HeaderLook = { title: "Fractions", subtitle: "Grade 6", solution: "", name: "", total: "", fill: "", font: "system-ui, sans-serif", ink: "#1d2733", muted: "#6b7785", accent: "#2f6fdb" };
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

	it("carries the faces of its font, as an image cannot load the fonts of the page", () => {
		const fontFaces = "@font-face { font-family: \"Andika\"; src: url(\"data:font/woff2;base64,AAAA\") format(\"woff2\"); }";

		expect(image(headerPage("sheet-1", { ...look, fontFaces }, measure)).querySelector("style")!.textContent).toBe(fontFaces);
		expect(image(headerPage("sheet-1", look, measure)).querySelector("style")).toBeNull();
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

	it("draws the name line right of the subtitle, on its line, and leaves room for it", () => {
		const subtitle = "x".repeat(60);
		const line = (rule: string) => image(rule).querySelector("rect[height='1.5'], rect[rx='4']")!;
		const end = (rule: string) => Number(line(rule).getAttribute("x")) + Number(line(rule).getAttribute("width"));
		const heights = (rule: string) => [...image(rule).querySelectorAll("text")].slice(1, 3).map(text => text.getAttribute("y"));
		const width = 180 / 25.4 * 96;

		const plain = headerPage("sheet-1", { ...look, subtitle, name: "Name:" }, measure);
		const colored = headerPage("sheet-1", { ...look, name: "Name:", fill: "#2e7d32" }, measure);
		const labelled = headerPage("sheet-1", { ...look, name: "Name:", solution: "Gruppe A" }, measure);

		expect(texts(plain)).toEqual(["Fractions", `${"x".repeat(43)}…`, "Name:"]);
		const [subtitleHeight, nameHeight] = heights(colored);
		expect(nameHeight).toBe(subtitleHeight);
		expect([line(plain).getAttribute("fill"), end(plain)]).toEqual(["#1d2733", width]);
		expect([line(colored).getAttribute("fill"), end(colored)]).toEqual(["white", width - 16]);
		expect(Number(line(colored).getAttribute("y")) + Number(line(colored).getAttribute("height")) / 2, "a colored header has a white field to write in, centred on the word").toBe(Number(nameHeight));
		expect(texts(labelled)).toEqual(["Fractions", "Grade 6", "Name:", "Gruppe A"]);
		expect(end(labelled)).toBeLessThan(Number(image(labelled).querySelector("rect[rx='5']")!.getAttribute("x")));
	});

	it("draws the points total below the subtitle and makes the header taller for it", () => {
		const rule = headerPage("sheet-1", { ...look, total: "Gesamt: 12 Punkte" }, measure);
		const totalY = Number(image(rule).querySelectorAll("text")[2].getAttribute("y"));
		const subtitleY = Number(image(rule).querySelectorAll("text")[1].getAttribute("y"));

		expect(texts(rule)).toEqual(["Fractions", "Grade 6", "Gesamt: 12 Punkte"]);
		expect(totalY).toBeGreaterThan(subtitleY);
		expect(rule).toContain("margin-top: calc(15mm + 86px + 1rem)");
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
