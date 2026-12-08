import { t } from "./i18n";

/** The Blattbauer GitHub App as the server knows it, which signs teachers in without copying an access token. */
export interface GitHubApp {
	clientId: string;
	slug: string;
}

export interface Tokens {
	token: string;
	refreshToken?: string;
	/** When the token ends, in milliseconds since 1970; tokens of apps that turned expiry off have none. */
	expiresAt?: number;
}

export interface Account {
	id: number;
	login: string;
	name: string;
	email: string;
}

/**
 * Why the teacher went to GitHub: to connect for the first time, to sign in again where the sign-in ended, or to choose a storage location with another account.
 * Signing in again goes straight back to the worksheets when the storage location can still be reached.
 */
export type Purpose = "connect" | "again" | "choose";

/** A sign-in that waits in this tab until the teacher has chosen the storage location. */
export interface SignIn extends Tokens {
	stay: boolean;
	purpose: Purpose;
	/** The sign-in of the current connection, whose tokens may be renewed meanwhile, so they are taken from the connection when used. */
	kept?: boolean;
}

/** GitHub refused to renew the sign-in, as after six months or once it was revoked; other failures leave the sign-in as it is. */
export class SignInRefused extends Error {}

const requestKey = "blattbauer.signInRequest";
const signedInKey = "blattbauer.signedIn";
const returnKey = "blattbauer.signInReturn";
const redirectUri = () => `${location.origin}/`;

/** Returns undefined where the server has no app registered, so only an access token is offered. Rejects when the server cannot be reached or fails. */
export async function loadApp(): Promise<GitHubApp | undefined> {
	const response = await fetch("/github-app");
	if (response.status === 404) {
		return undefined;
	}
	if (!response.ok) {
		throw new Error(`Blattbauer: ${response.status}`);
	}
	return await response.json() as GitHubApp;
}

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Prepares GitHub's page to authorize Blattbauer.
 * The state and the PKCE verifier stay in this tab, so a code that comes back without being asked for here, or is caught on the way, is no use.
 * GitHub asks for the account every time, so on a shared computer nobody ends up in the account of whoever was signed in to GitHub before.
 */
export async function signInUrl(app: GitHubApp, stay: boolean, purpose: Purpose): Promise<string> {
	const state = random();
	const verifier = random();
	sessionStorage.setItem(requestKey, JSON.stringify({ state, verifier, stay, purpose }));
	const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
	return `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: app.clientId, redirect_uri: redirectUri(), state, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account" })}`;
}

/**
 * Pre-selects the teacher's own account on the page that installs the app. GitHub does not document `suggested_target_id`, so it may ignore it.
 * The repository cannot be pre-selected: its id is unknown until the app is installed on it.
 */
export const installUrl = (app: GitHubApp, account: Account) =>
	`https://github.com/apps/${app.slug}/installations/new?suggested_target_id=${account.id}`;

/** GitHub sends the teacher back to the start page, so the address is remembered to open the same worksheet afterwards. */
export function rememberReturn() {
	sessionStorage.setItem(returnKey, location.pathname);
}

/** Takes GitHub's answer after signing in or installing out of the address and puts back the address the teacher left from. */
export function comeBack(): URLSearchParams | undefined {
	const answer = new URLSearchParams(location.search);
	if (!answer.has("state") && !answer.has("installation_id")) {
		return undefined;
	}
	history.replaceState(null, "", sessionStorage.getItem(returnKey) ?? "/");
	sessionStorage.removeItem(returnKey);
	return answer;
}

/** Swaps the code GitHub sent back for a token, which stays in this tab until the teacher has chosen the storage location. */
export async function finishSignIn(answer: URLSearchParams): Promise<void> {
	const request = JSON.parse(sessionStorage.getItem(requestKey) ?? "null") as { state: string; verifier: string; stay: boolean; purpose: Purpose } | null;
	sessionStorage.removeItem(requestKey);
	const code = answer.get("code");
	if (!code || answer.get("state") !== request?.state) {
		throw new Error(t("Signing in with GitHub was cancelled."));
	}
	const tokens = await requestToken({ code, code_verifier: request.verifier, redirect_uri: redirectUri() });
	sessionStorage.setItem(signedInKey, JSON.stringify({ ...tokens, stay: request.stay, purpose: request.purpose } satisfies SignIn));
}

export const signedIn = () => JSON.parse(sessionStorage.getItem(signedInKey) ?? "null") as SignIn | null;
/** Lists the storage locations with the sign-in of an existing connection, without going to GitHub again. */
export const keepSignIn = (signIn: SignIn) => sessionStorage.setItem(signedInKey, JSON.stringify(signIn));
export const forgetSignIn = () => sessionStorage.removeItem(signedInKey);

/** Renews a token, which GitHub lets last eight hours; the refresh token lasts six months and is replaced too. */
export const refresh = (refreshToken: string) => requestToken({ refresh_token: refreshToken });

/** Ends the token at GitHub when the teacher signs out. A failure is of no concern, as the browser forgets the token anyway. */
export async function revoke(token: string): Promise<void> {
	await fetch("/github-app/revoke", { method: "POST", body: new URLSearchParams({ token }) }).catch(() => undefined);
}

async function requestToken(fields: Record<string, string>): Promise<Tokens> {
	const response = await fetch("/github-app/token", { method: "POST", body: new URLSearchParams(fields) });
	const answer = await response.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; error?: string };
	if (!response.ok || !answer.access_token) {
		const message = t("GitHub did not sign you in ({error}). Sign in with GitHub again.", { error: answer.error_description ?? answer.error ?? response.status });
		// GitHub refuses a refresh token after six months or once revoked; other errors, such as a misconfigured server, leave the sign-in as it is.
		throw answer.error === "bad_refresh_token" ? new SignInRefused(message) : new Error(message);
	}
	return { token: answer.access_token, refreshToken: answer.refresh_token, expiresAt: answer.expires_in ? Date.now() + answer.expires_in * 1000 : undefined };
}

/** Reads GitHub's API through the Blattbauer server, so a school's web filter only has to let Blattbauer through. */
async function get<T>(token: string, path: string): Promise<T> {
	const response = await fetch(`/github-app/api${path}`, { headers: { "X-GitHub-Token": token } });
	if (!response.ok) {
		throw new Error(`GitHub: ${response.status}`);
	}
	return await response.json() as T;
}

/** The app may not read the email addresses, so a private one falls back to the address GitHub keeps for this, which still links each version to the account. */
export async function account(token: string): Promise<Account> {
	const user = await get<{ id: number; login: string; name: string | null; email: string | null }>(token, "/user");
	return { id: user.id, login: user.login, name: user.name || user.login, email: user.email || `${user.id}+${user.login}@users.noreply.github.com` };
}

/** Whether GitHub still accepts the token, as it refuses one that expired or was revoked; undefined when GitHub could not be asked. */
export async function accepts(token: string): Promise<boolean | undefined> {
	const response = await fetch("/github-app/api/user", { headers: { "X-GitHub-Token": token } }).catch(() => undefined);
	if (response?.ok) {
		return true;
	}
	// The server reports GitHub's 401 as 403, which GitHub also answers for other reasons, such as too many requests.
	const answer = await response?.json().catch(() => ({})) as { message?: string } | undefined;
	return answer?.message === "Bad credentials" ? false : undefined;
}

/**
 * The addresses of the repositories with the app that the teacher may write to, which are the only ones Blattbauer can save into.
 * GitHub also lists those with the app installed by someone else where the teacher may only read.
 */
export async function repositories(token: string): Promise<string[]> {
	const installations = await all<{ id: number }>(token, "/user/installations", "installations");
	const lists = await Promise.all(installations.map(installation =>
		all<{ html_url: string; permissions?: { push?: boolean } }>(token, `/user/installations/${installation.id}/repositories`, "repositories")));
	return lists.flat().filter(repository => repository.permissions?.push).map(repository => repository.html_url).sort();
}

/** Reads every page of a list, as GitHub gives at most 100 entries at a time, as for an organization that gave access to all its repositories. */
async function all<T>(token: string, path: string, key: string): Promise<T[]> {
	const entries: T[] = [];
	for (let page = 1; ; page++) {
		const list = (await get<Record<string, T[] | undefined>>(token, `${path}?per_page=100${page > 1 ? `&page=${page}` : ""}`))[key] ?? [];
		entries.push(...list);
		if (list.length < 100) {
			return entries;
		}
	}
}
