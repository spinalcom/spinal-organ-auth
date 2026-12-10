import { LoginAttemptState, LoginSecurityConfig, normalizeLoginAttemptState, registerFailedLogin } from "../routes/authUser/loginAttemptPolicy";

// Failed client secrets on POST /platforms/renewPlatformToken, a route reachable without a token.
// Two counters for each failure:
// - per client id and IP: a client is locked from that IP after PLATFORM_SECRET_MAX_ATTEMPTS failures,
//   so an attacker on another IP cannot lock the real BOS out;
// - per IP: PLATFORM_SECRET_MAX_ATTEMPTS x IP_ATTEMPTS_FACTOR failures, so trying many client ids
//   from one IP is limited too (and so is the number of failure logs it can write).
// The counters live in memory: they are per process and restart with Auth.

export const DEFAULT_PLATFORM_SECRET_MAX_ATTEMPTS = 10;
export const DEFAULT_PLATFORM_SECRET_LOCK_DURATION_MINUTES = 15;
const IP_ATTEMPTS_FACTOR = 5;
const MAX_TRACKED_KEYS = 10_000;

function getPositiveInteger(value: string | undefined, fallback: number): number {
	const parsedValue = Number.parseInt(value || "", 10);
	return Number.isInteger(parsedValue) && parsedValue > 0 ? parsedValue : fallback;
}

export function getPlatformSecretSecurityConfig(environment: NodeJS.ProcessEnv = process.env): LoginSecurityConfig {
	const maxAttempts = getPositiveInteger(environment.PLATFORM_SECRET_MAX_ATTEMPTS, DEFAULT_PLATFORM_SECRET_MAX_ATTEMPTS);
	const lockDurationMinutes = getPositiveInteger(environment.PLATFORM_SECRET_LOCK_DURATION_MINUTES, DEFAULT_PLATFORM_SECRET_LOCK_DURATION_MINUTES);
	return { maxAttempts, lockDurationMs: lockDurationMinutes * 60 * 1000 };
}

export class PlatformSecretAttempts {
	private readonly states = new Map<string, LoginAttemptState>();

	constructor(private readonly getConfig: () => LoginSecurityConfig = () => getPlatformSecretSecurityConfig()) {}

	/** Seconds before this client id may try again from this IP, 0 when it is not locked. */
	public retryAfterSeconds(clientId: string, ip: string, now: number = Date.now()): number {
		const lockedUntil = Math.max(this._state(this._pairKey(clientId, ip), now).lockedUntil, this._state(this._ipKey(ip), now).lockedUntil);
		return lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0;
	}

	public registerFailure(clientId: string, ip: string, now: number = Date.now()): void {
		const config = this.getConfig();
		this._update(this._pairKey(clientId, ip), registerFailedLogin(this._state(this._pairKey(clientId, ip), now), config, now), now);
		const ipConfig = { ...config, maxAttempts: config.maxAttempts * IP_ATTEMPTS_FACTOR };
		this._update(this._ipKey(ip), registerFailedLogin(this._state(this._ipKey(ip), now), ipConfig, now), now);
	}

	/** A valid secret clears the counter of this client id from this IP (not the IP counter). */
	public registerSuccess(clientId: string, ip: string): void {
		this.states.delete(this._pairKey(clientId, ip));
	}

	private _pairKey(clientId: string, ip: string): string {
		return `client:${clientId}|ip:${ip}`;
	}

	private _ipKey(ip: string): string {
		return `ip:${ip}`;
	}

	private _state(key: string, now: number): LoginAttemptState {
		return normalizeLoginAttemptState(this.states.get(key) || {}, now);
	}

	private _update(key: string, state: LoginAttemptState, now: number): void {
		this.states.delete(key);
		if (this.states.size >= MAX_TRACKED_KEYS) this._prune(now);
		this.states.set(key, state);
	}

	// drops the expired locks first, then the oldest entries, so random client ids cannot fill the memory
	private _prune(now: number): void {
		for (const [key, state] of this.states) {
			if (state.lockedUntil > 0 && state.lockedUntil <= now) this.states.delete(key);
		}
		for (const key of this.states.keys()) {
			if (this.states.size < MAX_TRACKED_KEYS) break;
			this.states.delete(key);
		}
	}
}
