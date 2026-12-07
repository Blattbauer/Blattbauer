import { t } from "./i18n";

/** An entry of the licenses.json that Vite writes for the bundled libraries. */
interface License {
	name: string;
	version: string;
	identifier?: string;
	text?: string;
}

const dialog = document.getElementById("licenses") as HTMLDialogElement;
const list = document.getElementById("licenses-list")!;

/** Fetches the licenses only when someone asks for them, because they are much larger than the app's own texts. */
export async function showLicenses() {
	dialog.showModal();
	if (list.childElementCount > 0) {
		return;
	}
	try {
		const licenses = await (await fetch("/licenses.json")).json() as License[];
		list.replaceChildren(...groupByLicense(licenses));
	} catch {
		list.textContent = t("Blattbauer could not load the licenses.");
	}
}

/** Most libraries share a few licenses, so the list opens with one entry per license, the most used first. */
function groupByLicense(licenses: License[]): HTMLElement[] {
	const groups = new Map<string, License[]>();
	for (const license of licenses) {
		const identifier = license.identifier ?? t("Unknown license");
		groups.set(identifier, [...groups.get(identifier) ?? [], license]);
	}
	return [...groups].sort(([, a], [, b]) => b.length - a.length).map(([identifier, libraries]) => {
		const group = document.createElement("details");
		group.className = "license-group";
		group.append(summary(identifier, libraries.length === 1 ? t("1 library") : t("{count} libraries", { count: libraries.length })), ...libraries.map(library));
		return group;
	});
}

function library(license: License): HTMLElement {
	if (!license.text) {
		return summary(license.name, license.version, "p");
	}
	const details = document.createElement("details");
	const text = document.createElement("pre");
	text.textContent = license.text;
	details.append(summary(license.name, license.version), text);
	return details;
}

function summary(name: string, detail: string, tag = "summary"): HTMLElement {
	const summary = document.createElement(tag);
	const strong = document.createElement("strong");
	strong.textContent = name;
	summary.append(strong, ` ${detail}`);
	return summary;
}
