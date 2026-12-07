// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { confirmDialog, promptDialog } from "./dialog";
import { addMissingBrowserApis, fire } from "./test/page";

addMissingBrowserApis();

const dialog = () => document.querySelector<HTMLDialogElement>("dialog.ask-dialog");
const button = (selector: string) => dialog()!.querySelector<HTMLButtonElement>(selector)!;

describe("prompt dialog", () => {
	it("asks with the suggested name selected and resolves with the edited name", async () => {
		const answer = promptDialog("Name of the copy", "Copy", "Forces (copy)");
		const input = dialog()!.querySelector("input")!;

		expect(dialog()!.open).toBe(true);
		expect(dialog()!.querySelector("label")!.firstChild!.textContent).toBe("Name of the copy");
		expect(document.activeElement).toBe(input);
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Forces (copy)".length]);
		expect(button(".primary").textContent).toBe("Copy");

		input.value = "Forces 7";
		fire(input, "input");
		button(".primary").click();

		await expect(answer).resolves.toBe("Forces 7");
		expect(dialog()).toBeNull();
	});

	it("resolves with null on Cancel", async () => {
		const answer = promptDialog("Name of the new worksheet", "Create");
		button("button:not(.primary)").click();

		await expect(answer).resolves.toBeNull();
		expect(dialog()).toBeNull();
	});

	it("resolves with null on Escape", async () => {
		const answer = promptDialog("Name of the new worksheet", "Create");
		dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));

		await expect(answer).resolves.toBeNull();
		expect(dialog()).toBeNull();
	});
});

describe("confirm dialog", () => {
	it("focuses the action, so Enter chooses it, and resolves with true", async () => {
		const answer = confirmDialog("Delete Levers?", "Delete");

		expect(dialog()!.querySelector("p")!.textContent).toBe("Delete Levers?");
		expect(dialog()!.querySelector("input")).toBeNull();
		expect(document.activeElement).toBe(button(".primary"));

		button(".primary").click();

		await expect(answer).resolves.toBe(true);
	});

	it("resolves with false on Escape", async () => {
		const answer = confirmDialog("Delete Levers?", "Delete");
		dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));

		await expect(answer).resolves.toBe(false);
	});
});
