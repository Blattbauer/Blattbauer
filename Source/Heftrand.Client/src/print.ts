/** The CSS `content` of a footer text, with `{page}` and `{pages}` as the page counters of the printout and `{date}` as the day it is printed. */
export function footerContent(text: string, date = new Date()): string {
	const day = date.toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });
	const parts = text.replace(/\{date\}/g, day).split(/(\{pages?\})/).filter(Boolean).map(part =>
		part === "{page}" ? "counter(page)" : part === "{pages}" ? "counter(pages)" : `"${part.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ")}"`);
	return parts.length > 0 ? parts.join(" ") : "none";
}

const style = document.head.appendChild(document.createElement("style"));

/** Only the page margins of `@page` repeat on every printed page, so the footer is a style rule rather than an element. */
export function showFooter(text: string) {
	style.textContent = text ? `@page { @bottom-center { content: ${footerContent(text)}; font: 9pt system-ui, sans-serif; color: #555; } }` : "";
}
