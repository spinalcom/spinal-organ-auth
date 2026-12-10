import { randomBytes } from "crypto";

// One SAML login attempt: which login server, which platform, and where to send the user back.
// The IdP posts its response from another site, so the SameSite=lax session cookie of Auth does not
// come with it: the attempt is found again from the RelayState, an opaque id under the 80 bytes the
// SAML bindings allow. An attempt is used once, so a SAML response cannot be replayed through it.
export interface ISamlLoginState {
	serverId: string;
	platformId: string;
	clientUrl?: string;
	expiresAt: number;
}

export const SAML_LOGIN_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_LOGINS = 5000;

export class SamlLoginStates {
	private readonly states = new Map<string, ISamlLoginState>();

	constructor(private readonly ttlMs: number = SAML_LOGIN_STATE_TTL_MS) {}

	public create(state: Omit<ISamlLoginState, "expiresAt">, now: number = Date.now()): string {
		this._prune(now);
		const id = randomBytes(16).toString("base64url");
		this.states.set(id, { ...state, expiresAt: now + this.ttlMs });
		return id;
	}

	/** The pending attempt, still usable (the IdP response has not been accepted yet). */
	public peek(id: unknown, now: number = Date.now()): ISamlLoginState | undefined {
		if (typeof id !== "string" || id.length === 0 || id.length > 64) return undefined;
		const state = this.states.get(id);
		if (!state) return undefined;
		if (state.expiresAt <= now) {
			this.states.delete(id);
			return undefined;
		}
		return state;
	}

	/** Ends the attempt once its response is accepted: the same response cannot log in again. */
	public consume(id: unknown, now: number = Date.now()): ISamlLoginState | undefined {
		const state = this.peek(id, now);
		if (state) this.states.delete(id as string);
		return state;
	}

	private _prune(now: number): void {
		for (const [id, state] of this.states) {
			if (state.expiresAt <= now) this.states.delete(id);
		}
		// oldest first: a flood of abandoned logins cannot fill the memory
		for (const id of this.states.keys()) {
			if (this.states.size < MAX_PENDING_LOGINS) break;
			this.states.delete(id);
		}
	}
}
