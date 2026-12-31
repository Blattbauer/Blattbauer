// @vitest-environment jsdom
import "fake-indexeddb/auto";
import type { Editor } from "@tiptap/core";
import { afterAll, expect, it } from "vitest";
import { addressOf, fileInAddress } from "./address";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, element, loadPage, until } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const repository = "reloaded";
const url = server.createRepository(repository);
server.commit(repository, "Physics/forces.md", "---\ntitle: Forces\n---\n\nPush and pull.\n");
server.commit(repository, "Physics/Grade 8/levers.md", "---\ntitle: Levers\n---\n\nLift the stone.\n");
jsdom.reconfigure({ url: `${server.origin}/library/Physics/Grade%208/levers` });
loadPage();
addMissingBrowserApis();
sessionStorage.setItem("blattbauer.position", JSON.stringify({ file: "Physics/Grade 8/levers.md", block: 0, offset: 120, from: 6, to: 9 }));
localStorage.setItem("blattbauer.settings", JSON.stringify({ url, token, name: "Teacher", email: "teacher@example.com" }));
await import("./main");
afterAll(() => server.stop());

it("opens the worksheet named in the address again after a reload, with the cursor where it was", async () => {
	const title = document.getElementById("title") as HTMLInputElement;
	for (let waited = 0; sessionStorage.getItem("blattbauer.position") !== null; waited += 50) {
		expect(waited, `the position, but the title is "${title.value}"`).toBeLessThan(20000);
		await new Promise(resolve => setTimeout(resolve, 50));
	}

	expect(title.value).toBe("Levers");
	expect(location.pathname).toBe("/library/Physics/Grade%208/levers");
	const { state } = (document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
	expect(state.doc.textBetween(state.selection.from, state.selection.to)).toBe("the");
	await until(() => element("status").textContent === "Saved on GitHub", "the sync after showing the worksheet", () => element("status").textContent);
}, 30000);

it("keeps the worksheet in the path, without its .md and with each folder encoded on its own", () => {
	expect(addressOf("Mathematik/Klasse 6/lp4-geometrie-m6-gn.md")).toBe("/library/Mathematik/Klasse%206/lp4-geometrie-m6-gn");
	expect(addressOf("Bruch & Zahl/50%.md")).toBe("/library/Bruch%20%26%20Zahl/50%25");
	expect(addressOf(undefined)).toBe("/");
});

it("reads the worksheet back from the path", () => {
	expect(fileInAddress(addressOf("Bruch & Zahl/Übung 1.md"))).toBe("Bruch & Zahl/Übung 1.md");
	expect(fileInAddress("/")).toBeUndefined();
	expect(fileInAddress("/library/")).toBeUndefined();
	expect(fileInAddress("/library/50%")).toBeUndefined();
});
