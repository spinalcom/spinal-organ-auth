import { ValidateInResponseTo } from "@node-saml/passport-saml";
import type { PassportSamlConfig } from "@node-saml/passport-saml";
import { ISAMLAuthenticationInfo } from "../../routes/loginServer/loginServer.model";

// Options of @node-saml/passport-saml 5 for one SAML login server.
// Strict by default: the IdP must sign the whole response AND the assertion, and the assertion must
// be addressed to this service provider (audience = issuer unless set). An IdP that signs only the
// assertion (default of Entra ID / Azure AD and ADFS) is accepted by setting wantAuthnResponseSigned
// to false on its login server, which is the level of passport-saml 3.

function readBoolean(value: unknown, fallback: boolean): boolean {
	if (typeof value === "boolean") return value;
	if (typeof value === "string") {
		const normalized = value.trim().toLowerCase();
		if (["true", "1", "yes"].includes(normalized)) return true;
		if (["false", "0", "no"].includes(normalized)) return false;
	}
	return fallback;
}

function readText(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

export function buildSamlOptions(serverInfo: Partial<ISAMLAuthenticationInfo> | undefined): PassportSamlConfig {
	const entryPoint = readText(serverInfo?.entryPoint);
	const issuer = readText(serverInfo?.issuer);
	const callbackUrl = readText(serverInfo?.callbackUrl);
	const idpCert = readText(serverInfo?.cert);
	if (!entryPoint || !issuer || !callbackUrl || !idpCert) throw new Error("INVALID_SAML_SERVER_CONFIG");

	return {
		entryPoint,
		issuer,
		callbackUrl,
		idpCert,
		audience: readText(serverInfo?.audience) || issuer,
		wantAuthnResponseSigned: readBoolean(serverInfo?.wantAuthnResponseSigned, true),
		wantAssertionsSigned: readBoolean(serverInfo?.wantAssertionsSigned, true),
		// the login attempt is tied to the response through the one-time RelayState (samlLoginState)
		validateInResponseTo: ValidateInResponseTo.never,
		forceAuthn: true,
		disableRequestedAuthnContext: true,
	};
}
