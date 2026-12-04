// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitServer, token } from "./test/git-server";
import { fire, loadPage, press } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
jsdom.reconfigure({ url: `${server.origin}/` });
loadPage();
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, value?: string) {
	this.open = false;
	this.returnValue = value ?? "";
};
const repository = "worksheets";
const url = server.createRepository(repository);
localStorage.setItem("heftrand.settings", JSON.stringify({ url, token, name: "Teacher", email: "teacher@example.com" }));
await import("./main");
afterAll(() => server.stop());

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = () => element("status").textContent;
const form = element<HTMLFormElement>("details");
const details = {
	get folder() {
		return form.elements.namedItem("folder") as HTMLInputElement;
	},
	get grade() {
		return form.elements.namedItem("grade") as HTMLSelectElement;
	},
	get description() {
		return form.elements.namedItem("description") as HTMLTextAreaElement;
	},
	querySelector: <T extends Element>(selector: string) => form.querySelector<T>(selector),
};

async function until(condition: () => boolean | undefined, what: string) {
	for (let waited = 0; !condition(); waited += 50) {
		if (waited > 20000) {
			throw new Error(`Timed out waiting for ${what}. Status: ${status()}`);
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}

async function saveAndSync() {
	const shortcut = press(document.body, "s", { ctrlKey: true });
	expect(shortcut.defaultPrevented).toBe(true);
	await until(() => status() === "Synced", "the sync");
}

function type(input: HTMLElement, text: string) {
	if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
		throw new Error("Only text fields can be typed into.");
	}
	input.value = text;
	fire(input, "input");
}

beforeAll(async () => {
	await until(() => status()?.startsWith("Connected"), "the connection");
});

describe("first worksheet", () => {
	it("invites to start writing in an empty repository", () => {
		expect(status()).toBe("Connected. Start writing your first worksheet");
		expect(element("file-name").textContent).toBe("No worksheet");
	});

	it("saves what is written before a worksheet was created, named after its title", async () => {
		type(element("title"), "Adding fractions");
		await until(() => status() === "Saved in this browser", "the save");

		expect(element("file-name").textContent).toBe("Adding fractions");

		await saveAndSync();

		expect(server.branches(repository)).toEqual(["main"]);
		expect(server.show(repository, "adding-fractions.md")).toBe("---\ntitle: Adding fractions\n---\n\n\n");
	});

	it("writes the details into the front matter", async () => {
		details.grade.value = "6";
		fire(details.grade, "change");
		details.querySelector<HTMLInputElement>("input[name=difficulty][value='2']")!.click();
		const topic = element<HTMLInputElement>("topic-input");
		topic.value = "Fractions";
		press(topic, "Enter");
		type(details.description, "Before the test.");
		await saveAndSync();

		expect(server.show(repository, "adding-fractions.md")).toBe(
			"---\ntitle: Adding fractions\ngrade: 6\ndifficulty: 2\ntopics:\n  - Fractions\ndescription: Before the test.\n---\n\n\n");
	});

	it("moves the worksheet into the folder typed in the details", async () => {
		details.folder.value = "Mathematics / Grade 6";
		fire(details.folder, "change");
		await until(() => server.show(repository, "Mathematics/Grade 6/adding-fractions.md") !== undefined, "the move");

		expect(server.show(repository, "adding-fractions.md")).toBeUndefined();
		expect(details.folder.value).toBe("Mathematics/Grade 6");
	});
});

describe("library", () => {
	it("finds worksheets from another device after a sync and opens them", async () => {
		server.commit(repository, "Physics/forces.md", "---\ntitle: Forces\ngrade: 8\n---\n\nPush and pull.\n");
		await saveAndSync();
		element("file-button").click();
		await until(() => document.querySelectorAll("#library-list li").length === 2, "the library");

		const filter = [...document.querySelectorAll<HTMLButtonElement>(".filter-group button")].find(button => button.textContent === "8")!;
		filter.click();
		expect([...document.querySelectorAll("#library-list strong")].map(title => title.textContent)).toEqual(["Forces"]);

		document.querySelector<HTMLButtonElement>("#library-list button")!.click();
		await until(() => element("file-name").textContent === "Forces", "opening the worksheet");

		expect(element("library").hidden).toBe(true);
		expect(element<HTMLInputElement>("title").value).toBe("Forces");
		expect(details.folder.value).toBe("Physics");
		expect(details.grade.value).toBe("8");
		expect(document.querySelector(".ProseMirror")!.textContent).toBe("Push and pull.");
	});

	it("creates a new worksheet in the folder of the open one", async () => {
		window.prompt = () => "Levers";
		element("new-file").click();
		await until(() => server.show(repository, "Physics/levers.md") !== undefined, "the new worksheet");

		expect(element("file-name").textContent).toBe("Levers");
	});
});

describe("repository dialog", () => {
	const form = element("settings").querySelector("form")!;
	const connect = form.querySelector<HTMLButtonElement>("button[value=save]")!;
	const error = element("settings-error");

	function submit(changes: Record<string, string>) {
		element("open-settings").click();
		for (const [name, value] of Object.entries(changes)) {
			(form.elements.namedItem(name) as HTMLInputElement).value = value;
		}
		form.requestSubmit(connect);
	}

	it("keeps the dialog open and the settings unchanged when the token is wrong", async () => {
		submit({ token: "wrong" });
		await until(() => error.textContent?.startsWith("GitHub refused access"), "the check");

		expect(element<HTMLDialogElement>("settings").open).toBe(true);
		expect(JSON.parse(localStorage.getItem("heftrand.settings")!).token).toBe(token);
	});

	it("explains an address without a repository", async () => {
		submit({ token, url: "https://github.com/test/missing" });
		await until(() => error.textContent?.startsWith("GitHub knows no repository"), "the check");

		expect(element<HTMLDialogElement>("settings").open).toBe(true);
	});

	it("stores the settings and connects once the check passes", async () => {
		const other = server.createRepository("other");
		submit({ token, url: other });
		await until(() => status() === "Connected. Start writing your first worksheet", "the new connection");

		expect(element<HTMLDialogElement>("settings").open).toBe(false);
		expect(JSON.parse(localStorage.getItem("heftrand.settings")!).url).toBe(other);
	});
});
