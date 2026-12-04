export type Language = "en" | "de";

const languageKey = "heftrand.language";

/** Texts are keyed by their English wording, so a missing translation shows the English text. */
const german: Record<string, string> = {
	"Library: find and open worksheets": "Bibliothek: Arbeitsblätter finden und öffnen",
	"No worksheet": "Kein Arbeitsblatt",
	"Undo (Ctrl+Z)": "Rückgängig (Strg+Z)",
	"Redo (Ctrl+Y)": "Wiederholen (Strg+Y)",
	"Folder, grade, difficulty, topics and description": "Ordner, Klasse, Schwierigkeit, Themen und Beschreibung",
	"Version history": "Versionsverlauf",
	"Show the solution": "Lösung anzeigen",
	"More": "Mehr",
	"Undo": "Rückgängig",
	"Redo": "Wiederholen",
	"Ctrl+Z": "Strg+Z",
	"Ctrl+Y": "Strg+Y",
	"Solution": "Lösung",
	"Print or save as PDF": "Drucken oder als PDF speichern",
	"Settings": "Einstellungen",
	"Language": "Sprache",
	"Repository connection…": "Repository-Verbindung…",
	"Library": "Bibliothek",
	"Search titles, descriptions and topics": "Titel, Beschreibungen und Themen durchsuchen",
	"Create a worksheet": "Arbeitsblatt erstellen",
	"Create a worksheet in {folder}": "Arbeitsblatt in {folder} erstellen",
	"New worksheet": "Neues Arbeitsblatt",
	"New in {folder}": "Neu in {folder}",
	"Close (Esc)": "Schließen (Esc)",
	"Folders": "Ordner",
	"All worksheets": "Alle Arbeitsblätter",
	"No worksheets yet. Create one with New.": "Noch keine Arbeitsblätter. Erstelle eines mit „Neues Arbeitsblatt“.",
	"No worksheet matches these filters.": "Kein Arbeitsblatt passt zu diesen Filtern.",
	"Grade {grade}": "Klasse {grade}",
	"Reset filters": "Filter zurücksetzen",
	"Sort by": "Sortieren nach",
	"Last changed": "Zuletzt geändert",
	"Changed": "Geändert",
	"Open": "Geöffnet",
	"Without folder": "Ohne Ordner",
	"Copy {title} under a new name": "{title} unter neuem Namen kopieren",
	"Delete {title}": "{title} löschen",
	"Delete {title}? Heftrand cannot restore it; only the history of the repository on GitHub keeps it.": "{title} löschen? Heftrand kann es nicht wiederherstellen; nur der Verlauf des Repositorys auf GitHub behält es.",
	"Save a new version and sync it (Ctrl+S)": "Neue Version speichern und synchronisieren (Strg+S)",
	"Sync now": "Jetzt synchronisieren",
	"Try again": "Erneut versuchen",
	"Connect a repository": "Repository verbinden",
	"Not synced": "Nicht synchronisiert",
	"No saved versions yet": "Noch keine gespeicherten Versionen",
	"Restore the version from {date}": "Die Version vom {date} wiederherstellen",
	"Yesterday": "Gestern",
	"Restore the version from {date}? Your current version stays in the history.": "Die Version vom {date} wiederherstellen? Deine aktuelle Version bleibt im Verlauf.",
	"Text format": "Textformat",
	"Bold (Ctrl+B)": "Fett (Strg+B)",
	"Italic (Ctrl+I)": "Kursiv (Strg+I)",
	"Underline (Ctrl+U)": "Unterstrichen (Strg+U)",
	"Highlight": "Hervorheben",
	"Align left": "Linksbündig",
	"Center": "Zentriert",
	"Align right": "Rechtsbündig",
	"Text size": "Schriftgröße",
	"Size": "Größe",
	"Small": "Klein",
	"Normal": "Normal",
	"Large": "Groß",
	"Text color": "Textfarbe",
	"Color": "Farbe",
	"Default": "Standard",
	"Formula": "Formel",
	"Address of the link": "Adresse des Links",
	"The link can be clicked in the PDF.": "Der Link lässt sich im PDF anklicken.",
	"Gap": "Lücke",
	"Answer circle": "Ankreuzkreis",
	"Circle to tick, for example in a table": "Kreis zum Ankreuzen, zum Beispiel in einer Tabelle",
	"Answer line": "Antwortlinie",
	"Line to write on, up to the end of the line": "Linie zum Schreiben, bis zum Ende der Zeile",
	"Blocks": "Blöcke",
	"Heading": "Überschrift",
	"Info text": "Infotext",
	"Task": "Aufgabe",
	"Multiple choice": "Multiple Choice",
	"Subtasks a), b), c)": "Teilaufgaben a), b), c)",
	"Subtasks": "Teilaufgaben",
	"Bullet list": "Aufzählung",
	"Timeline with dates or times": "Zeitleiste mit Daten oder Uhrzeiten",
	"Timeline": "Zeitleiste",
	"Date or time": "Datum oder Uhrzeit",
	"Event": "Ereignis",
	"Sticky note for a hint": "Klebezettel für einen Hinweis",
	"Sticky note": "Klebezettel",
	"Point summary with the total points": "Punkteübersicht mit der Gesamtpunktzahl",
	"Point summary": "Punkteübersicht",
	"You scored {field} out of {total} points (passed with {pass} points).": "Du hast {field} von {total} Punkten erreicht (bestanden bei {pass} Punkten).",
	"{circle} passed {circle} not passed Date/initials: {fill}": "{circle} bestanden {circle} nicht bestanden Datum/Kürzel: {fill}",
	"Total points": "Gesamtpunkte",
	"Points to pass": "Punkte zum Bestehen",
	"Field": "Feld",
	"Field to the end of the line": "Feld bis zum Zeilenende",
	"Circle": "Kreis",
	"Drag into the text or click to add": "In den Text ziehen oder zum Einfügen klicken",
	"Pass at": "Bestanden ab",
	"Small text": "Kleine Schrift",
	"Points or percent of the total, for example 50%": "Punkte oder Prozent der Gesamtpunkte, zum Beispiel 50%",
	"Header": "Wie die Kopfzeile",
	"Writing lines": "Schreiblinien",
	"Grid": "Kästchen",
	"Millimetre paper": "Millimeterpapier",
	"Empty space": "Freier Platz",
	"Empty space, for example for a drawing": "Freier Platz, zum Beispiel für eine Zeichnung",
	"Table": "Tabelle",
	"QR code": "QR-Code",
	"Image": "Bild",
	"Page break": "Seitenumbruch",
	"Border": "Rahmen",
	"None": "Ohne",
	"Line": "Linie",
	"Dashed": "Gestrichelt",
	"Bold": "Dick",
	"Speech bubble": "Sprechblase",
	"Icon": "Symbol",
	"Idea": "Idee",
	"Question": "Frage",
	"Warning": "Achtung",
	"Background": "Hintergrund",
	"Pattern": "Muster",
	"Stripes": "Streifen",
	"Dots": "Punkte",
	"Gray": "Grau",
	"Yellow": "Gelb",
	"Blue": "Blau",
	"Green": "Grün",
	"Pink": "Rosa",
	"Red": "Rot",
	"Orange": "Orange",
	"Purple": "Lila",
	"Title": "Titel",
	"Subheadline, for example Mathematics · Numbers · Grade 7": "Unterzeile, zum Beispiel Mathematik · Zahlen · 7. Klasse",
	"Select this block": "Diesen Block auswählen",
	"Border and background": "Rahmen und Hintergrund",
	"Points": "Punkte",
	"Put beside the previous block": "Neben den vorherigen Block stellen",
	"Text after the points": "Text nach den Punkten",
	"Duplicate": "Duplizieren",
	"Delete": "Löschen",
	"Highlight the first row": "Erste Zeile hervorheben",
	"Shade every other row": "Jede zweite Zeile hinterlegen",
	"Hide the cell borders": "Zellrahmen ausblenden",
	"Center the cells vertically": "Zellen vertikal zentrieren",
	"Align column left": "Spalte linksbündig",
	"Center column": "Spalte zentrieren",
	"Align column right": "Spalte rechtsbündig",
	"Add row below": "Zeile darunter einfügen",
	"Add column to the right": "Spalte rechts einfügen",
	"Delete row": "Zeile löschen",
	"Delete column": "Spalte löschen",
	"Details": "Details",
	"Folder": "Ordner",
	"Mathematics/Grade 6": "Mathematik/Klasse 6",
	"Separate subfolders with /. Moving a worksheet starts a new version history.": "Unterordner mit / trennen. Wird ein Arbeitsblatt verschoben, beginnt ein neuer Versionsverlauf.",
	"Subject": "Fach",
	"Mathematics": "Mathematik",
	"Grade": "Klasse",
	"Not set": "Keine Angabe",
	"Difficulty": "Schwierigkeit",
	"Easy": "Leicht",
	"Medium": "Mittel",
	"Hard": "Schwer",
	"Topics": "Themen",
	"Add a topic": "Thema hinzufügen",
	"Remove {topic}": "{topic} entfernen",
	"Description": "Beschreibung",
	"Filing": "Ablage",
	"More about the folder": "Mehr zum Ordner",
	"Classification": "Einordnung",
	"More about the language": "Mehr zur Sprache",
	"Printed words are hyphenated by the rules of this language. New point summaries start with texts in this language, or in the language of Heftrand when it is not set.": "Gedruckte Wörter werden nach den Regeln dieser Sprache getrennt. Neue Punkteübersichten beginnen mit Texten in dieser Sprache, oder in der Sprache von Heftrand, wenn keine angegeben ist.",
	"What is the worksheet for?": "Wofür ist das Arbeitsblatt gedacht?",
	"Print": "Druck",
	"Header color": "Farbe der Kopfzeile",
	"No color": "Keine Farbe",
	"Footer": "Fußzeile",
	"Page {page} of {pages}": "Seite {page} von {pages}",
	"page number": "Seitenzahl",
	"number of pages": "Seitenanzahl",
	"date of printing": "Druckdatum",
	"Repository connection": "Repository-Verbindung",
	"Heftrand keeps your worksheets in a GitHub repository of your own and a copy of it in this browser.": "Heftrand speichert deine Arbeitsblätter in einem eigenen GitHub-Repository und eine Kopie davon in diesem Browser.",
	"Repository address": "Adresse des Repositorys",
	"The address of a repository on GitHub, for example https://github.com/you/worksheets": "Die Adresse eines Repositorys auf GitHub, zum Beispiel https://github.com/du/arbeitsblaetter",
	"Access token": "Zugriffstoken",
	"A fine-grained personal access token with read and write access to the contents of this repository only.": "Ein „fine-grained personal access token“ mit Lese- und Schreibzugriff nur auf die Inhalte dieses Repositorys.",
	"Your name": "Dein Name",
	"Your email": "Deine E-Mail-Adresse",
	"Cancel": "Abbrechen",
	"Connect": "Verbinden",
	"Rows": "Zeilen",
	"Height": "Höhe",
	"Height (cm)": "Höhe (cm)",
	"Drag to resize": "Ziehen, um die Größe zu ändern",
	"Drag to change the widths of the columns": "Ziehen, um die Breiten der Spalten zu ändern",
	"Link for the QR code": "Link für den QR-Code",
	"Students scan the code to open the link.": "Die Schülerinnen und Schüler scannen den Code, um den Link zu öffnen.",
	"This link is too long for a QR code.": "Dieser Link ist zu lang für einen QR-Code.",
	"Correct answer": "Richtige Antwort",
	"Formula (LaTeX)": "Formel (LaTeX)",
	"Answer for the gap": "Antwort für die Lücke",
	"Students see a blank line. The answer appears on the solution sheet. Formulas go between $ signs.": "Die Schülerinnen und Schüler sehen eine leere Linie. Die Antwort steht auf dem Lösungsblatt. Formeln stehen zwischen $-Zeichen.",
	"Width in cm": "Breite in cm",
	"Not supported by Heftrand yet, kept as it is": "Wird von Heftrand noch nicht unterstützt und bleibt unverändert",
	"Preview": "Vorschau",
	"Done": "Fertig",
	"Unsaved changes": "Ungespeicherte Änderungen",
	"Saved in this browser": "In diesem Browser gespeichert",
	"Saved as a new version": "Als neue Version gespeichert",
	"Offline: changes will sync later": "Offline: Änderungen werden später synchronisiert",
	"Saving failed: {error}": "Speichern fehlgeschlagen: {error}",
	"Syncing…": "Synchronisiere…",
	"Synced": "Synchronisiert",
	"Sync failed: {error}": "Synchronisieren fehlgeschlagen: {error}",
	"Name of the new worksheet": "Name des neuen Arbeitsblatts",
	"Name of the new worksheet in {folder}": "Name des neuen Arbeitsblatts in {folder}",
	"Name of the copy": "Name der Kopie",
	"{title} (copy)": "{title} (Kopie)",
	"Opening repository…": "Öffne Repository…",
	"Connected. Start writing your first worksheet": "Verbunden. Schreibe dein erstes Arbeitsblatt",
	"Could not open the repository: {error}": "Das Repository konnte nicht geöffnet werden: {error}",
	"Connect a repository to add images": "Verbinde ein Repository, um Bilder einzufügen",
	"Connect a repository to start": "Verbinde ein Repository, um zu beginnen",
	"Checking the connection…": "Verbindung wird geprüft…",
	"You are offline. Connect to the internet to check the repository.": "Du bist offline. Verbinde dich mit dem Internet, um das Repository zu prüfen.",
	"GitHub refused access. Check that the token is valid and has Contents: Read and write on this repository.": "GitHub hat den Zugriff verweigert. Prüfe, ob das Token gültig ist und für dieses Repository „Contents: Read and write“ hat.",
	"GitHub knows no repository at this address, or the token has no access to it.": "GitHub kennt unter dieser Adresse kein Repository, oder das Token hat keinen Zugriff darauf.",
};

function storedLanguage(): Language {
	const stored = localStorage.getItem(languageKey);
	if (stored === "en" || stored === "de") {
		return stored;
	}
	return navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
}

export let language: Language = storedLanguage();

export function setLanguage(next: Language) {
	language = next;
	localStorage.setItem(languageKey, next);
}

/** The language of texts Heftrand puts onto a worksheet: the worksheet's own language if Heftrand has texts in it, the language of the interface otherwise. */
export function sheetLanguage(worksheetLanguage: unknown): Language {
	const code = typeof worksheetLanguage === "string" ? worksheetLanguage.toLowerCase().split(/[-_]/)[0] : "";
	return code === "de" || code === "en" ? code : language;
}

/** Looks up the text in the chosen language, or the given one, and fills in `{name}` placeholders that have a value. */
export function t(text: string, values: Record<string, string | number> = {}, to: Language = language): string {
	return ((to === "de" && german[text]) || text).replace(/\{(\w+)\}/g, (placeholder, name: string) => name in values ? String(values[name]) : placeholder);
}

/** Today only the time, then "Yesterday", then the day. */
export function shortDate(date: Date): string {
	const day = (offset: number) => new Date(Date.now() - offset * 86400000).toDateString();
	if (date.toDateString() === day(0)) {
		return date.toLocaleTimeString(undefined, { timeStyle: "short" });
	}
	if (date.toDateString() === day(1)) {
		return t("Yesterday");
	}
	return date.toLocaleDateString(undefined, date.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { dateStyle: "medium" });
}

export const translatedAttributes =["title", "placeholder", "aria-label", "data-empty"];

/** Translates the fixed texts and hints of the page once, before the editor and user content are added. */
export function translatePage(root: HTMLElement) {
	document.documentElement.lang = language;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = node.nodeValue!.trim();
		if (text) {
			node.nodeValue = node.nodeValue!.replace(text, t(text));
		}
	}
	for (const element of root.querySelectorAll<HTMLElement>(translatedAttributes.map(name => `[${name}]`).join())) {
		for (const name of translatedAttributes) {
			const value = element.getAttribute(name);
			if (value) {
				element.setAttribute(name, t(value));
			}
		}
	}
}
