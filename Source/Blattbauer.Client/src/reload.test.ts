// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, expect, it } from "vitest";
import { GitServer, token } from "./test/git-server";
import { addMissingBrowserApis, element, loadPage, until } from "./test/page";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
const repository = "reloaded-slowly";
const url = server.createRepository(repository);
server.commit(repository, "forces.md", "---\ntitle: Forces\n---\n\nPush and pull.\n");
jsdom.reconfigure({ url: `${server.origin}/library/forces` });
loadPage();
addMissingBrowserApis();
const settings = { url, token, name: "Teacher", email: "teacher@example.com" };
const { Repository } = await import("./git/repository");
await Repository.open(settings);
localStorage.setItem("blattbauer.settings", JSON.stringify(settings));
let answer!: () => void;
server.held = new Promise(resolve => answer = resolve);
await import("./main");
afterAll(() => server.stop());

const status = () => element("status").textContent;

it("shows the worksheet from the copy in this browser while GitHub is still slow to answer", async () => {
	await until(() => !("opening" in document.body.dataset), "the storage location", status);

	expect(element("file-name").textContent).toBe("Forces");
	expect(status()).toBe("Updating…");
	answer();
	await until(() => status() === "Saved on GitHub", "the sync", status);
}, 30000);
