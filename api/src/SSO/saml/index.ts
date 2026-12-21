import { AuthenticateCallback, AuthenticateOptions, Authenticator } from "passport";
import type * as passport from "passport";
import * as express from "express";
import { MultiSamlStrategy } from "@node-saml/passport-saml";
import type { Profile, VerifiedCallback } from "@node-saml/passport-saml";
import type { StrategyOptionsCallback } from "@node-saml/passport-saml/lib/types";
import { ISAMLAuthenticationInfo } from "../../routes/loginServer/loginServer.model";
import loginService from "../../routes/loginServer/loginServerService";
import { PlatformService } from "../../routes/platform/platformServices";
import { CONNECTION_METHODS } from "../../constant";
import { buildSamlOptions } from "./samlOptions";
import { ISamlLoginState, SamlLoginStates } from "./samlLoginState";

type SamlRequest = express.Request & { samlLogin?: { id: string; state: ISamlLoginState } };

class SpinalPassportSaml extends Authenticator {
	private static _instance: SpinalPassportSaml;
	public readonly loginStates = new SamlLoginStates();

	private constructor() {
		super();
		this.serializeUser((user, done) => done(null, user));
		this.deserializeUser((user, done) => done(null, user));
		this.useMultiSamlStrategy();
	}

	static getInstance(): SpinalPassportSaml {
		if (!this._instance) this._instance = new SpinalPassportSaml();
		return this._instance;
	}

	public useMultiSamlStrategy() {
		this.use(
			"saml",
			new MultiSamlStrategy(
				{
					passReqToCallback: true,
					getSamlOptions: this._getSamlOptions.bind(this),
				},
				this._verifyWithRequest.bind(this),
				// single logout is not used: a logout request from the IdP is accepted without effect
				// (_req untyped: @node-saml/passport-saml types use @types/express 4)
				(_req: unknown, _profile: Profile | null, done: VerifiedCallback) => done(null, {}),
			) as unknown as passport.Strategy, // @node-saml/passport-saml types use @types/express 4
		);
	}

	public auth(strategy: string | string[], options: AuthenticateOptions, callback?: AuthenticateCallback) {
		return this.authenticate(strategy, options, callback);
	}

	/**
	 * Starts a login: records the attempt and sends its id to the IdP as RelayState. Any RelayState
	 * sent by the browser is replaced, so the IdP only ever echoes an id this server created.
	 */
	public async startLogin(req: express.Request, { serverId, platformId }: { serverId: string; platformId: string }): Promise<void> {
		const server = await this._getSamlServer(serverId);
		if (!server) throw new Error("SAML_SERVER_NOT_FOUND");

		const platforms = await loginService.getPlatformsUsingServer(serverId);
		const platformUsesServer = platforms.some((platform) => platform.info?.clientId?.get() === platformId);
		if (!platformUsesServer) throw new Error("SAML_SERVER_NOT_ALLOWED_FOR_PLATFORM");

		const clientUrl = (req as any).session?.loginClientUrl;
		const state = { serverId, platformId, ...(typeof clientUrl === "string" && clientUrl ? { clientUrl } : {}) };
		const id = this.loginStates.create(state);
		(req as SamlRequest).samlLogin = { id, state: this.loginStates.peek(id)! };
		// Express 5: req.query is a getter that parses the URL again on each read, so an added key is
		// lost; give the request a fixed copy of its query that carries the RelayState
		Object.defineProperty(req, "query", { value: { ...req.query, RelayState: id }, writable: true, configurable: true, enumerable: true });
	}

	private _getSamlOptions(req: express.Request, done: StrategyOptionsCallback) {
		const samlRequest = req as SamlRequest;
		if (!samlRequest.samlLogin) {
			const id = req.body?.RelayState;
			const state = this.loginStates.peek(id);
			// unknown, expired or already used attempt, or a login started by the IdP itself
			if (!state) return done(new Error("SAML_LOGIN_EXPIRED"));
			samlRequest.samlLogin = { id, state };
		}

		this._getSamlServer(samlRequest.samlLogin.state.serverId)
			.then((server) => {
				if (!server) throw new Error("SAML_SERVER_NOT_FOUND");
				done(null, buildSamlOptions(server.authentication_info));
			})
			.catch((error) => done(error));
	}

	private async _verifyWithRequest(req: express.Request, profile: Profile | null, done: VerifiedCallback) {
		try {
			const login = (req as SamlRequest).samlLogin;
			if (!login || !profile) throw new Error("SAML_LOGIN_EXPIRED");

			const server = await this._getSamlServer(login.state.serverId);
			if (!server) throw new Error("SAML_SERVER_NOT_FOUND");
			// the signature proves the IdP certificate; the issuer must also be the IdP of this server
			const expectedIssuer = server.authentication_info?.serverEntityId?.trim();
			if (expectedIssuer && profile.issuer !== expectedIssuer) throw new Error("SAML_UNEXPECTED_ISSUER");

			if (!this.loginStates.consume(login.id)) throw new Error("SAML_LOGIN_EXPIRED");

			const platformNode = await PlatformService.getInstance().getPlateformByClientId(login.state.platformId);
			if (!platformNode) throw new Error("PLATFORM_NOT_FOUND");
			const platform = PlatformService.getInstance()._formatPlatform(platformNode);

			done(null, { user: this.extractDataFromProfile(profile, req.body?.SAMLResponse), platform, clientUrl: login.state.clientUrl });
		} catch (error: any) {
			done(error);
		}
	}

	private async _getSamlServer(serverId: string): Promise<{ authentication_info: ISAMLAuthenticationInfo } | undefined> {
		if (typeof serverId !== "string" || !serverId) return undefined;
		const [serverNode] = await loginService.getLoginServer(serverId);
		if (!serverNode) return undefined;
		const server = loginService.formatServerNode(serverNode);
		if (server.authentication_method !== CONNECTION_METHODS.saml) return undefined;
		return server;
	}

	private extractDataFromProfile(profile: Profile, samlResponse?: string) {
		const data: { [key: string]: any } = {
			nameID: profile.nameID,
			issuer: profile.issuer,
			SAMLResponse: samlResponse,
		};

		const attributes = (profile as any)?.attributes || {};
		for (const key in attributes) {
			if (Object.prototype.hasOwnProperty.call(attributes, key)) {
				const keySplitted = key.split("/");
				data[keySplitted[keySplitted.length - 1]] = attributes[key];
			}
		}

		return data;
	}
}

export default SpinalPassportSaml.getInstance();
