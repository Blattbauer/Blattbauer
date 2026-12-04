/** The CSS `content` of a footer text, with `{page}` and `{pages}` as the page counters of the printout. */
export function footerContent(text: string): string {
	const parts = text.split(/(\{pages?\})/).filter(Boolean).map(part =>
		part === "{page}" ? "counter(page)" : part === "{pages}" ? "counter(pages)" : `"${part.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ")}"`);
	return parts.length > 0 ? parts.join(" ") : "none";
}

const style = document.head.appendChild(document.createElement("style"));

/** Only the page margins of `@page` repeat on every printed page, so the footer is a style rule rather than an element. */
export function showFooter(text: string) {
	style.textContent = text ? `@page { @bottom-center { content: ${footerContent(text)}; font: 9pt system-ui, sans-serif; color: #555; } }` : "";
}
