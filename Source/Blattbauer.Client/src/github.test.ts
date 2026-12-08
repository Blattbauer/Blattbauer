// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInRefused, accepts, account, comeBack, finishSignIn, installUrl, refresh, rememberReturn, repositories, revoke, signedIn, signInUrl } from "./github";

const app = { clientId: "Iv23client", slug: "blattbauer" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
	vi.restoreAllMocks();
	sessionStorage.clear();
	history.replaceState(null, "", "/");
});

/** Answers GitHub's API from a table of paths, and records what was asked. */
function fakeApi(answers: Record<string, unknown>) {
	return vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
		const url = String(input);
		const path = url.replace("/github-app/api", "");
		return path in answers ? json(answers[path]) : new Response(null, { status: 404 });
	});
}

describe("signing in", () => {
	it("asks GitHub for a code with a state and a PKCE challenge of the verifier kept in this tab, and for the account every time", async () => {
		const url = new URL(await signInUrl(app, false, "connect"));
		const { state, verifier } = JSON.parse(sessionStorage.getItem("blattbauer.signInRequest")!);
		const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
			.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

		expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: "Iv23client",
			redirect_uri: `${location.origin}/`,
			state,
			code_challenge: challenge,
			code_challenge_method: "S256",
			prompt: "select_account",
		});
		expect(state).not.toBe(verifier);
	});

	it("puts back the address the teacher left for GitHub and hands over GitHub's answer", () => {
		history.replaceState(null, "", "/library/Fractions");
		rememberReturn();
		history.replaceState(null, "", "/?code=abc&state=xyz");

		const answer = comeBack();

		expect(answer?.get("code")).toBe("abc");
		expect(location.pathname + location.search).toBe("/library/Fractions");
		expect(comeBack(), "an address without an answer from GitHub").toBeUndefined();
	});

	it("comes back after installing the app on a storage location", () => {
		history.replaceState(null, "", "/?installation_id=7&setup_action=install");

		expect(comeBack()?.get("installation_id")).toBe("7");
		expect(location.pathname + location.search).toBe("/");
	});

	it("swaps the code for a token that lasts eight hours, keeping it in this tab with whether to stay signed in and why the teacher signed in", async () => {
		await signInUrl(app, true, "again");
		const { state, verifier } = JSON.parse(sessionStorage.getItem("blattbauer.signInRequest")!);
		const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ access_token: "ghu_1", expires_in: 28800, refresh_token: "ghr_1" }));

		await finishSignIn(new URLSearchParams({ code: "abc", state }));

		const [url, init] = fetched.mock.calls[0];
		expect(url).toBe("/github-app/token");
		expect(Object.fromEntries(init!.body as URLSearchParams)).toEqual({ code: "abc", code_verifier: verifier, redirect_uri: `${location.origin}/` });
		expect(signedIn()).toMatchObject({ token: "ghu_1", refreshToken: "ghr_1", stay: true, purpose: "again" });
		expect(signedIn()!.expiresAt! - Date.now()).toBeGreaterThan(28700 * 1000);
		expect(sessionStorage.getItem("blattbauer.signInRequest"), "a code can be swapped only once").toBeNull();
	});

	it("refuses a code that was not asked for in this tab, and a cancelled sign-in", async () => {
		const fetched = vi.spyOn(globalThis, "fetch");
		await signInUrl(app, false, "connect");

		await expect(finishSignIn(new URLSearchParams({ code: "abc", state: "forged" }))).rejects.toThrow("Signing in with GitHub was cancelled.");
		await expect(finishSignIn(new URLSearchParams({ error: "access_denied", state: "any" }))).rejects.toThrow("Signing in with GitHub was cancelled.");
		expect(fetched).not.toHaveBeenCalled();
		expect(signedIn()).toBeNull();
	});

	it("renews a token, and tells the teacher to sign in again when GitHub refuses", async () => {
		const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ access_token: "ghu_2", expires_in: 28800, refresh_token: "ghr_2" }));

		await expect(refresh("ghr_1")).resolves.toMatchObject({ token: "ghu_2", refreshToken: "ghr_2" });
		expect(Object.fromEntries(fetched.mock.calls[0][1]!.body as URLSearchParams)).toEqual({ refresh_token: "ghr_1" });

		fetched.mockResolvedValueOnce(json({ error: "bad_refresh_token", error_description: "The refresh token passed is incorrect or expired." }));
		const refused = refresh("ghr_1");
		await expect(refused).rejects.toThrow("GitHub did not sign you in (The refresh token passed is incorrect or expired.). Sign in with GitHub again.");
		await expect(refused).rejects.toBeInstanceOf(SignInRefused);

		fetched.mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }));
		const failed = refresh("ghr_1");
		await expect(failed, "a failing server does not end the sign-in").rejects.toThrow();
		await expect(failed).rejects.not.toBeInstanceOf(SignInRefused);

		fetched.mockResolvedValueOnce(json({ error: "incorrect_client_credentials" }));
		await expect(refresh("ghr_1"), "a misconfigured server does not end the sign-in either").rejects.not.toBeInstanceOf(SignInRefused);
	});

	it("ends the token at GitHub on signing out, and goes on when the server cannot be reached", async () => {
		const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 204 }));

		await revoke("ghu_1");

		expect(fetched.mock.calls[0][0]).toBe("/github-app/revoke");
		expect(Object.fromEntries(fetched.mock.calls[0][1]!.body as URLSearchParams)).toEqual({ token: "ghu_1" });
		fetched.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await expect(revoke("ghu_1")).resolves.toBeUndefined();
	});
});

describe("the GitHub account", () => {
	it("takes the name and public email of the account", async () => {
		fakeApi({ "/user": { id: 42, login: "teacher", name: "Ada Teacher", email: "ada@example.com" } });

		await expect(account("ghu_1")).resolves.toEqual({ id: 42, login: "teacher", name: "Ada Teacher", email: "ada@example.com" });
	});

	it("falls back to the login and GitHub's private address, which still links each version to the account", async () => {
		const fetched = fakeApi({ "/user": { id: 42, login: "teacher", name: null, email: null } });

		await expect(account("ghu_1")).resolves.toEqual({ id: 42, login: "teacher", name: "teacher", email: "42+teacher@users.noreply.github.com" });
		expect(fetched.mock.calls[0][0], "through the Blattbauer server, which a school's web filter lets through").toBe("/github-app/api/user");
		expect(new Headers(fetched.mock.calls[0][1]!.headers).get("X-GitHub-Token")).toBe("ghu_1");
	});

	it("tells whether GitHub still accepts a token, and when GitHub could not be asked", async () => {
		const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ login: "teacher" }));
		await expect(accepts("ghu_1")).resolves.toBe(true);

		fetched.mockResolvedValueOnce(json({ message: "Bad credentials" }, 403));
		await expect(accepts("ghu_old")).resolves.toBe(false);
		fetched.mockResolvedValueOnce(json({ message: "API rate limit exceeded" }, 403));
		await expect(accepts("ghu_1"), "too many requests say nothing about the token").resolves.toBeUndefined();
		fetched.mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }));
		await expect(accepts("ghu_1"), "a failing server says nothing about the token").resolves.toBeUndefined();
		fetched.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await expect(accepts("ghu_1")).resolves.toBeUndefined();
	});

	it("lists the repositories of every installation of the app that the teacher may write to", async () => {
		fakeApi({
			"/user/installations?per_page=100": { installations: [{ id: 1 }, { id: 2 }] },
			"/user/installations/1/repositories?per_page=100": { repositories: [{ html_url: "https://github.com/teacher/worksheets", permissions: { push: true } }] },
			"/user/installations/2/repositories?per_page=100": {
				repositories: [
					{ html_url: "https://github.com/school/maths", permissions: { push: true } },
					{ html_url: "https://github.com/school/archive", permissions: { push: false } },
				],
			},
		});

		await expect(repositories("ghu_1")).resolves.toEqual(["https://github.com/school/maths", "https://github.com/teacher/worksheets"]);
	});

	it("reads every page of a long list, as for an organization that gave access to all its repositories", async () => {
		const page = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ html_url: `https://github.com/school/r${String(from + index).padStart(3, "0")}`, permissions: { push: true } }));
		fakeApi({
			"/user/installations?per_page=100": { installations: [{ id: 1 }] },
			"/user/installations/1/repositories?per_page=100": { repositories: page(0, 100) },
			"/user/installations/1/repositories?per_page=100&page=2": { repositories: page(100, 5) },
		});

		const urls = await repositories("ghu_1");

		expect(urls).toHaveLength(105);
		expect(urls.at(-1)).toBe("https://github.com/school/r104");
	});

	it("installs the app with the teacher's own account pre-selected", () => {
		expect(installUrl(app, { id: 42, login: "teacher", name: "teacher", email: "" })).toBe("https://github.com/apps/blattbauer/installations/new?suggested_target_id=42");
	});
});
