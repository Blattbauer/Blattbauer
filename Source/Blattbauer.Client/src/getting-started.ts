import de from "./getting-started/de.md?raw";
import en from "./getting-started/en.md?raw";
import type { Language } from "./i18n";

/** The worksheet a new storage location starts with, so a first-time user sees how Blattbauer works on a real sheet. */
export function gettingStarted(language: Language): { file: string; markdown: string } {
	const markdown = (language === "de" ? de : en).replace(/\r\n/g, "\n");
	return { file: language === "de" ? "erste-schritte.md" : "first-steps.md", markdown };
}
