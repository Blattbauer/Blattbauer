// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { footerField, packageBlocks } from "./footer-field";
import { t } from "./i18n";

describe("footer field", () => {
	let menu: HTMLElement;
	let input: HTMLInputElement;
	const field = () => menu.querySelector<HTMLElement>(".footer-field")!;
	const preview = () => menu.querySelector(".footer-preview")!.textContent;
	const marks = () => [...field().querySelectorAll<HTMLElement>(".footer-block")].map(mark => mark.textContent);
	const button = (label: string) => [...menu.querySelectorAll<HTMLButtonElement>(".footer-blocks button")].find(button => button.textContent === `+ ${label}`)!;

	beforeEach(() => {
		menu = document.createElement("div");
		menu.setAttribute("popover", "");
		input = document.createElement("input");
		input.value = "Blatt {worksheet} · Seite {page} von {pages}";
		menu.append(input);
		document.body.replaceChildren(menu);
		footerField(input, packageBlocks());
	});

	it("shows the codes of the text as named blocks and the footer with examples at the bottom of a page", () => {
		expect([input.hidden, field().textContent, marks()]).toEqual([true, `Blatt ${t("sheet number")} · Seite ${t("page number")} von ${t("number of pages")}`, [t("sheet number"), t("page number"), t("number of pages")]]);
		expect(preview()).toBe("Blatt 2 · Seite 3 von 12");
	});

	it("inserts a block where the cursor is and saves its code in the text", () => {
		const changed = vi.fn();
		input.addEventListener("change", changed);
		const range = document.createRange();
		range.setStart(field().firstChild!, "Blatt".length);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);

		button(t("number of sheets")).click();

		expect(input.value).toBe("Blatt{worksheets} {worksheet} · Seite {page} von {pages}");
		expect([changed.mock.calls.length, preview()]).toEqual([1, "Blatt5 2 · Seite 3 von 12"]);
	});

	it("adds a block at the end when the cursor is not in the field", () => {
		getSelection()!.removeAllRanges();

		button(t("date of printing")).click();

		expect(input.value).toBe("Blatt {worksheet} · Seite {page} von {pages}{date}");
	});

	it("removes a block that is clicked and keeps typed text as it is", () => {
		const typed = vi.fn();
		input.addEventListener("input", typed);
		field().querySelector<HTMLElement>("[data-block=worksheet]")!.click();
		field().append(" (Kopie)");
		field().dispatchEvent(new Event("input"));

		expect(input.value).toBe("Blatt · Seite {page} von {pages} (Kopie)");
		expect(typed).toHaveBeenCalledTimes(2);
	});

	it("shows a text set from outside when the menu opens", () => {
		input.value = "{date}";
		menu.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));

		expect([marks(), preview()]).toEqual([[t("date of printing")], new Date().toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" })]);
	});
});
