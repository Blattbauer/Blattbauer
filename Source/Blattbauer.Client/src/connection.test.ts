// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { askOtherTabs, forgetSettings, isLocked, readSettings, storeSettings, storeTokens, viaApp } from "./connection";

const signIn = { url: "https://github.com/teacher/worksheets", name: "Ada", email: "ada@example.com", token: "ghu_1", refreshToken: "ghr_1", expiresAt: 1, login: "teacher" };
const stored = () => JSON.parse(localStorage.getItem("blattbauer.settings")!);

afterEach(() => {
	localStorage.clear();
	sessionStorage.clear();
});

describe("keeping the connection", () => {
	it("keeps the tokens only in this browser session without “stay signed in”, so a shared computer forgets them when the browser closes", () => {
		storeSettings({ ...signIn, stay: false });

		expect(stored()).toEqual({ url: signIn.url, name: "Ada", email: "ada@example.com", login: "teacher", stay: false, session: expect.any(String), token: "" });
		expect(readSettings()).toEqual({ ...signIn, stay: false, session: expect.any(String) });

		sessionStorage.clear();
		expect(isLocked(readSettings()!), "after the browser was closed").toBe(true);
	});

	it("keeps the tokens lastingly with “stay signed in”, and moves them there when it is turned on later", () => {
		storeSettings({ ...signIn, stay: false });
		storeSettings({ ...signIn, stay: true });

		expect(stored()).toEqual({ ...signIn, stay: true });
		expect(sessionStorage.getItem("blattbauer.tokens")).toBeNull();
		expect(isLocked(readSettings()!)).toBe(false);
	});

	it("keeps connections from before “stay signed in” signed in, as their tokens were lasting already", () => {
		localStorage.setItem("blattbauer.settings", JSON.stringify({ url: signIn.url, name: "Ada", email: "a@b.c", token: "github_pat_1" }));

		expect(readSettings()!.token).toBe("github_pat_1");
		expect(viaApp(readSettings()!)).toBe(false);
	});

	it("tells a GitHub sign-in from an access token, also for sign-ins from before the login was kept", () => {
		expect(viaApp(signIn)).toBe(true);
		expect(viaApp({ ...signIn, login: undefined })).toBe(true);
		expect(viaApp({ url: signIn.url, name: "Ada", email: "a@b.c", token: "github_pat_1" })).toBe(false);
		expect(isLocked({ url: "", name: "Blattbauer", email: "", token: "" }), "the trial has no sign-in to lose").toBe(false);
	});

	it("uses the tokens of this session only for the storage location they belong to", () => {
		storeSettings({ ...signIn, stay: false });
		localStorage.setItem("blattbauer.settings", JSON.stringify({ url: "https://github.com/other/worksheets", name: "Ben", email: "b@c.d", login: "other", stay: false, token: "" }));

		expect(isLocked(readSettings()!), "the tokens of a sign-out in another tab must not open someone else's copy").toBe(true);
	});

	it("keeps renewed tokens with the stored settings, which another tab may have changed meanwhile", () => {
		storeSettings({ ...signIn, stay: false });
		storeSettings({ ...readSettings()!, name: "Ada Lovelace", stay: true });

		const stored = storeTokens(signIn.url, { token: "ghu_2", refreshToken: "ghr_2", expiresAt: 2 });

		expect(stored).toMatchObject({ name: "Ada Lovelace", stay: true, token: "ghu_2", refreshToken: "ghr_2" });
		expect(readSettings()).toEqual(stored);
		expect(storeTokens("https://github.com/other/worksheets", { token: "ghu_3" }), "tokens of another storage location are not kept").toBeUndefined();
	});

	it("does not open the copy with the tokens of a sign-in that ended in another tab, as in a tab the browser put to sleep", () => {
		storeSettings({ ...signIn, stay: false });
		const asleep = sessionStorage.getItem("blattbauer.tokens")!;

		storeSettings({ ...readSettings()!, token: "", refreshToken: undefined, expiresAt: undefined });
		sessionStorage.setItem("blattbauer.tokens", asleep);

		expect(isLocked(readSettings()!)).toBe(true);
	});

	it("forgets the connection with its tokens", () => {
		storeSettings({ ...signIn, stay: false });

		forgetSettings();

		expect(readSettings()).toBeUndefined();
		expect(sessionStorage.getItem("blattbauer.tokens")).toBeNull();
	});
});

describe("other tabs", () => {
	it("gets the tokens of this browser session from another open tab", async () => {
		const otherTab = new BroadcastChannel("blattbauer");
		otherTab.onmessage = event => {
			if (event.data.type === "ask" && event.data.url === signIn.url) {
				otherTab.postMessage({ type: "tokens", url: signIn.url, tokens: { token: "ghu_1", refreshToken: "ghr_1", expiresAt: 1 } });
			}
		};

		await expect(askOtherTabs(signIn.url)).resolves.toEqual({ token: "ghu_1", refreshToken: "ghr_1", expiresAt: 1 });
		otherTab.close();
	});

	it("takes the newest tokens when several tabs answer, as a tab that missed a renewal has the ended ones", async () => {
		const tabs = [1, 2].map(() => new BroadcastChannel("blattbauer"));
		tabs.forEach((tab, index) => tab.onmessage = event => {
			if (event.data.type === "ask") {
				tab.postMessage({ type: "tokens", url: signIn.url, tokens: { token: `ghu_${index}`, refreshToken: `ghr_${index}`, expiresAt: index } });
			}
		});

		await expect(askOtherTabs(signIn.url)).resolves.toEqual({ token: "ghu_1", refreshToken: "ghr_1", expiresAt: 1 });
		tabs.forEach(tab => tab.close());
	});

	it("gives up when no other tab answers, as after the browser was closed", async () => {
		await expect(askOtherTabs(signIn.url)).resolves.toBeUndefined();
	});
});
