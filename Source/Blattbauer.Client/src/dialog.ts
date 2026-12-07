import { t } from "./i18n";

/**
 * Asks in a dialog of the page instead of the browser's own, which names the website and looks like a warning.
 * Resolves with the text of the field, or an empty string without one, and with null on Cancel or Escape.
 * The browser puts the focus back where it was when the dialog closes.
 */
function ask(message: string, action: string, value?: string): Promise<string | null> {
	const dialog = document.createElement("dialog");
	dialog.className = "ask-dialog";
	const form = dialog.appendChild(document.createElement("form"));
	const text = form.appendChild(document.createElement(value === undefined ? "p" : "label"));
	text.textContent = message;
	const input = document.createElement("input");
	if (value !== undefined) {
		input.value = value;
		input.autocomplete = "off";
		text.append(input);
	}
	const buttons = form.appendChild(document.createElement("div"));
	buttons.className = "dialog-buttons";
	const cancel = buttons.appendChild(document.createElement("button"));
	cancel.type = "button";
	cancel.textContent = t("Cancel");
	const confirm = buttons.appendChild(document.createElement("button"));
	confirm.className = "primary";
	confirm.textContent = action;
	document.body.append(dialog);
	return new Promise(resolve => {
		const close = (result: string | null) => {
			resolve(result);
			dialog.close();
			dialog.remove();
		};
		form.addEventListener("submit", event => {
			event.preventDefault();
			close(value === undefined ? "" : input.value);
		});
		cancel.addEventListener("click", () => close(null));
		dialog.addEventListener("cancel", event => {
			event.preventDefault();
			close(null);
		});
		dialog.showModal();
		if (value === undefined) {
			confirm.focus();
		} else {
			input.focus();
			input.select();
		}
	});
}

/** Resolves with whether the teacher chose the action. */
export async function confirmDialog(message: string, action: string): Promise<boolean> {
	return await ask(message, action) !== null;
}

/** Resolves with the text the teacher entered, or null when cancelled. */
export function promptDialog(label: string, action: string, value = ""): Promise<string | null> {
	return ask(label, action, value);
}
