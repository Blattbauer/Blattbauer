import { embeddedFont, sheetFont } from "./fonts";
import { type Language, sheetLanguage, t } from "./i18n";

/** The CSS `content` of a footer text, with `{page}` and `{pages}` as the page counters of the printout and `{date}` as the day it is printed. */
export function footerContent(text: string, date = new Date()): string {
	const day = date.toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });
	const parts = text.replace(/\{date\}/g, day).split(/(\{pages?\})/).filter(Boolean).map(part =>
		part === "{page}" ? "counter(page)" : part === "{pages}" ? "counter(pages)" : `"${part.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ")}"`);
	return parts.length > 0 ? parts.join(" ") : "none";
}

/** A print-only copy of the sheet, for printing the worksheet and its solution, or both groups, in one job. Clones lose the checked state of inputs and must not repeat ids, so both are fixed here. */
export function printCopy(sheet: HTMLElement, mode: string): HTMLElement {
	const copy = sheet.cloneNode(true) as HTMLElement;
	const inputs = sheet.querySelectorAll("input");
	copy.querySelectorAll("input").forEach((input, index) => input.checked = inputs[index].checked);
	copy.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
	copy.classList.add("print-copy");
	copy.dataset.mode = mode;
	return copy;
}

/** The label of a hint card, such as "Tipp 2 zu Aufgabe 3"; the number only where a task has several hints, the task only after the first one. */
export function hintCardLabel(task: string | undefined, number: string | undefined, to: Language): string {
	const text = task ? number ? "Hint {number} on task {task}" : "Hint on task {task}" : number ? "Hint {number}" : "Hint";
	return t(text, { task: task ?? "", number: number ?? "" }, to);
}

/** Hints on cards print after their sheet, on cards to cut out, labelled in the language of the sheet with the task number the sheet shows. */
export function showHintCards(sheets: HTMLElement[]) {
	for (const sheet of sheets) {
		const hints = [...sheet.querySelectorAll<HTMLElement>(".hint-block[data-mode=card]")];
		if (hints.length === 0) {
			continue;
		}
		const cards = sheet.appendChild(document.createElement("div"));
		cards.className = "hint-cards";
		cards.append(...hints.map(hint => {
			const card = document.createElement("div");
			card.className = "hint-card";
			const label = card.appendChild(document.createElement("strong"));
			label.textContent = hintCardLabel(hint.dataset.task, hint.dataset.number, sheetLanguage(sheet.lang));
			card.append(...[...hint.querySelector(".hint-body")!.childNodes].map(node => node.cloneNode(true)));
			return card;
		}));
	}
}

const style =document.head.appendChild(document.createElement("style"));

const footerBox = (text: string) => `@bottom-center { content: ${footerContent(text)}; font: 9pt "Atkinson Hyperlegible Next", system-ui, sans-serif; color: #555; }`;

/** Only the page margins of `@page` repeat on every printed page, so the footer is a style rule rather than an element. */
export function showFooter(text: string) {
	style.textContent = text ? `@page { ${footerBox(text)} }` : "";
}

/** What the printed header of a sheet shows, with the colors and the font of the page. */
export interface HeaderLook {
	title: string;
	subtitle: string;
	/** The label of a solution sheet or a group, empty on a plain worksheet. */
	solution: string;
	/** The word before the line students write their name on, empty without a name line. */
	name: string;
	/** The points total below the subtitle, empty without one. */
	total: string;
	/** The background of a colored header, empty for the plain header with a line below. */
	fill: string;
	font: string;
	/** The `@font-face` rules of the font with its data, as an image cannot load the fonts of the page. */
	fontFaces?: string;
	ink: string;
	muted: string;
	accent: string;
}

export type Measure = (text: string, font: string) => number;

const rem = 16;
/** A4 less the page margins of 15mm, in CSS pixels. */
const width = 180 / 25.4 * 96;
/** The writing line of the name line and its gap to the word, as on screen. */
const nameLine = 10 * rem;
const nameGap = 0.4 * rem;

/** Shortens a text with an ellipsis like `text-overflow`, which an image does not have. */
function fit(text: string, font: string, room: number, measure: Measure): string {
	if (measure(text, font) <= room) {
		return text;
	}
	let length = text.length;
	while (length > 0 && measure(`${text.slice(0, length)}…`, font) > room) {
		length--;
	}
	return `${text.slice(0, length)}…`;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The page rule that draws the header of a sheet into the top margin of each of its pages, as an image that looks like the header on screen, and its own footer if it has one. */
export function headerPage(name: string, look: HeaderLook, measure: Measure, footer = ""): string {
	const colored = look.fill !== "";
	const totalHeight = look.total ? 1.5 * rem : 0;
	const height = (colored ? 4.45 * rem : 3.75 * rem + 2) + totalHeight;
	const inset = colored ? rem : 0;
	const top = colored ? 0.6 * rem : 0;
	const ink = colored ? "white" : look.ink;
	const muted = colored ? "rgb(255 255 255 / 0.85)" : look.muted;
	const labelWidth = measure(look.solution, `600 ${rem}px ${look.font}`) + 1.2 * rem + 4;
	const room = width - 2 * inset - (look.solution ? Math.max(7 * rem, labelWidth + rem) : 0);
	const titleFont = `600 ${1.6 * rem}px ${look.font}`;
	const subtitleFont = `${rem}px ${look.font}`;
	const nameWidth = look.name ? measure(look.name, subtitleFont) + nameGap + nameLine + rem : 0;
	const parts = [
		colored ? `<rect width="${width}" height="${height}" rx="8" fill="${escape(look.fill)}"/>` : `<rect y="${height - 2}" width="${width}" height="2" fill="${escape(look.accent)}"/>`,
		`<text x="${inset}" y="${top + rem}" font-size="${1.6 * rem}" font-weight="600" fill="${ink}">${escape(fit(look.title, titleFont, room, measure))}</text>`,
		`<text x="${inset}" y="${top + 2.625 * rem}" font-size="${rem}" fill="${muted}">${escape(fit(look.subtitle, subtitleFont, room - nameWidth, measure))}</text>`,
	];
	if (look.total) {
		parts.push(`<text x="${inset}" y="${top + 4.25 * rem}" font-size="${0.85 * rem}" fill="${muted}">${escape(look.total)}</text>`);
	}
	if (look.name) {
		const right = width - inset - (look.solution ? labelWidth + rem : 0);
		parts.push(
			`<text x="${right - nameLine - nameGap}" y="${top + 2.625 * rem}" text-anchor="end" font-size="${rem}" fill="${ink}">${escape(look.name)}</text>`,
			colored
				? `<rect x="${right - nameLine}" y="${top + 1.875 * rem}" width="${nameLine}" height="${1.5 * rem}" rx="4" fill="white"/>`
				: `<rect x="${right - nameLine}" y="${top + 3.075 * rem}" width="${nameLine}" height="1.5" fill="${ink}"/>`,
		);
	}
	if (look.solution) {
		const labelHeight = 1.33 * rem + 0.3 * rem + 4;
		const middle = (colored ? height : height - 2) / 2;
		const left = width - inset - labelWidth;
		parts.push(
			`<rect x="${left + 1}" y="${middle - labelHeight / 2 + 1}" width="${labelWidth - 2}" height="${labelHeight - 2}" rx="5" fill="none" stroke="${ink}" stroke-width="2"/>`,
			`<text x="${left + labelWidth / 2}" y="${middle}" text-anchor="middle" font-size="${rem}" font-weight="600" fill="${ink}">${escape(look.solution)}</text>`,
		);
	}
	const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escape(look.font)}" dominant-baseline="central">${look.fontFaces ? `<style>${look.fontFaces}</style>` : ""}${parts.join("")}</svg>`;
	return `[data-page="${name}"] { page: ${name}; }
@page ${name} { margin-top: calc(15mm + ${height}px + 1rem); @top-center { content: url("data:image/svg+xml,${encodeURIComponent(image)}"); vertical-align: top; padding-top: 15mm; width: 180mm; }${footer ? ` ${footerBox(footer)}` : ""} }`;
}

let context: CanvasRenderingContext2D | null | undefined;

function measureText(text: string, font: string): number {
	if (context === undefined) {
		context = document.createElement("canvas").getContext("2d");
	}
	if (!context) {
		return 0;
	}
	context.font = font;
	return context.measureText(text).width;
}

const headers = document.head.appendChild(document.createElement("style"));

/** Chrome repeats only one fixed element on all printed pages, so each sheet prints on pages of its own name, whose margin repeats its own header. */
export function showHeaders(sheets: HTMLElement[], footers: string[] = []) {
	const root = getComputedStyle(document.documentElement);
	const variable = (name: string) => root.getPropertyValue(name).trim();
	headers.textContent = sheets.map((sheet, index) => {
		const header = sheet.querySelector<HTMLElement>(".sheet-header")!;
		const solution = sheet.closest<HTMLElement>("[data-mode]")?.dataset.mode === "solution";
		sheet.dataset.page = `sheet-${index + 1}`;
		return headerPage(sheet.dataset.page, {
			title: header.dataset.title ?? "",
			subtitle: header.dataset.subtitle ?? "",
			solution: [
				sheet.dataset.group ?? "",
				solution ? header.querySelector(".solution-label")?.textContent ?? "" : "",
			].filter(Boolean).join(" · "),
			// Nobody writes their name on a solution.
			name: solution ? "" : header.querySelector(".name-line")?.textContent ?? "",
			total: header.querySelector(".points-total:not([hidden])")?.textContent ?? "",
			fill: header.dataset.color ? getComputedStyle(header).getPropertyValue("--text-color").trim() : "",
			font: getComputedStyle(header).fontFamily,
			fontFaces: embeddedFont(sheetFont(sheet.dataset.font)),
			ink: variable("--ink"),
			muted: variable("--muted"),
			accent: variable("--sheet-accent"),
		}, measureText, footers[index]);
	}).join("\n");
}
