import type { Settings } from "./git/repository";
import type { Tokens } from "./github";

const settingsKey = "blattbauer.settings";
/** The tokens of a sign-in that ends with the browser session, kept apart from the lasting settings, with the storage location they belong to. */
const tokensKey = "blattbauer.tokens";

/** Reads the connection; without "stay signed in" its tokens come from this tab's session, and are missing once the browser was closed. */
export function readSettings(): Settings | undefined {
	const stored = localStorage.getItem(settingsKey);
	if (!stored) {
		return undefined;
	}
	const settings = JSON.parse(stored) as Settings;
	if (settings.stay !== false) {
		return settings;
	}
	const { url, session, ...tokens } = JSON.parse(sessionStorage.getItem(tokensKey) ?? "{}") as Tokens & { url?: string; session?: string };
	// Only the tokens of this very sign-in: a tab that missed a sign-out, as one the browser put to sleep, keeps those of the sign-in before.
	return url === settings.url && session !== undefined && session === settings.session ? { ...settings, ...tokens } : settings;
}

/** Settings from before "stay signed in" existed stay signed in, as their tokens were kept lastingly already. */
export function storeSettings(settings: Settings) {
	const { token, refreshToken, expiresAt, session, ...lasting } = settings;
	if (settings.stay === false) {
		// A new sign-in, or none, gets a new mark, which ends the tokens of the one before in every tab's session.
		const mark = token ? session ?? crypto.randomUUID() : undefined;
		localStorage.setItem(settingsKey, JSON.stringify({ ...lasting, session: mark, token: "" }));
		sessionStorage.setItem(tokensKey, JSON.stringify({ url: settings.url, session: mark, token, refreshToken, expiresAt }));
	} else {
		localStorage.setItem(settingsKey, JSON.stringify(settings));
		sessionStorage.removeItem(tokensKey);
	}
}

/**
 * Keeps new tokens of the storage location at `url` with the stored settings, which another tab may have changed meanwhile,
 * so "stay signed in", the name and the email of the latest change stay as they are. Returns the settings as stored.
 */
export function storeTokens(url: string, tokens: Tokens): Settings | undefined {
	const settings = readSettings();
	if (settings?.url !== url) {
		return undefined;
	}
	const updated = { ...settings, ...tokens };
	storeSettings(updated);
	return updated;
}

export function forgetSettings() {
	localStorage.removeItem(settingsKey);
	sessionStorage.removeItem(tokensKey);
}

/** Forgets the tokens of this tab's session, once another tab signed out or connected another storage location. */
export const forgetSessionTokens = () => sessionStorage.removeItem(tokensKey);

/** A connection whose tokens are gone, so the copy in this browser stays closed until the teacher signs in again. */
export const isLocked = (settings: Settings) => !!settings.url && !settings.token;

/** Whether the connection came from signing in with GitHub, rather than from an access token, also once its tokens are forgotten. */
export const viaApp = (settings: Settings) => settings.via === "app" || !!settings.login || !!settings.refreshToken;

export const tokensOf = ({ token, refreshToken, expiresAt }: Tokens): Tokens => ({ token, refreshToken, expiresAt });

export type TabMessage =
	| { type: "ask"; url: string }
	| { type: "tokens"; url: string; tokens: Tokens }
	/** This browser's copy was replaced or deleted, or its sign-in ended, so other tabs must not keep writing into it nor keep its tokens. */
	| { type: "changed" };

const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("blattbauer") : undefined;
// Node's channel in the tests would otherwise keep the process alive.
(channel as { unref?: () => void } | undefined)?.unref?.();

export const tellOtherTabs = (message: TabMessage) => channel?.postMessage(message);

export function onOtherTab(handler: (message: TabMessage) => void) {
	channel?.addEventListener("message", event => handler((event as MessageEvent<TabMessage>).data));
}

/**
 * Asks the other open tabs for the tokens of the storage location at `url`, as without "stay signed in" each tab keeps them in its own session.
 * Takes the tokens that last longest, as a tab that missed a renewal still has the old ones, which GitHub ended.
 * Resolves with undefined when no tab answers in time, as after the browser was closed.
 */
export function askOtherTabs(url: string): Promise<Tokens | undefined> {
	return new Promise(resolve => {
		if (!channel) {
			resolve(undefined);
			return;
		}
		let best: Tokens | undefined;
		const listener = (event: MessageEvent<TabMessage>) => {
			const message = event.data;
			if (message.type === "tokens" && message.url === url && message.tokens.token && (message.tokens.expiresAt ?? Infinity) >= (best?.expiresAt ?? -Infinity)) {
				best = message.tokens;
			}
		};
		channel.addEventListener("message", listener);
		setTimeout(() => {
			channel.removeEventListener("message", listener);
			resolve(best);
		}, 300);
		channel.postMessage({ type: "ask", url } satisfies TabMessage);
	});
}
