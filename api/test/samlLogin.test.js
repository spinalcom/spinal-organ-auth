const assert = require("assert").strict;
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { SignedXml } = require("xml-crypto");

const spinalPassportSaml = require("../src/SSO/saml").default;
const { RegisterSamlRoutes } = require("../src/SSO/saml/routes");
const { SamlLoginStates } = require("../src/SSO/saml/samlLoginState");
const { buildSamlOptions } = require("../src/SSO/saml/samlOptions");
const loginService = require("../src/routes/loginServer/loginServerService").default;
const { PlatformService } = require("../src/routes/platform/platformServices");
const ssoUtils = require("../src/SSO/utils");
const responseUtils = require("../src/utilities/formatResponseHtml");

const SP_ISSUER = "https://auth.test/sp";
const IDP_ISSUER = "https://idp.test";
const CALLBACK_URL = "http://127.0.0.1/callback";

function makeIdpKeys() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saml-idp-"));
	try {
		execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem"), "-days", "1", "-subj", "/CN=idp.test"], { stdio: "ignore" });
		return { privateKey: fs.readFileSync(path.join(dir, "key.pem"), "utf8"), cert: fs.readFileSync(path.join(dir, "cert.pem"), "utf8") };
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

function samlResponse({ issuer = IDP_ISSUER, audience = SP_ISSUER, nameId = "alice@test" } = {}) {
	const now = Date.now();
	const iso = (offsetMs) => new Date(now + offsetMs).toISOString();
	return `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_response1" Version="2.0" IssueInstant="${iso(0)}" Destination="${CALLBACK_URL}">`
		+ `<saml:Issuer>${issuer}</saml:Issuer>`
		+ `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>`
		+ `<saml:Assertion ID="_assertion1" Version="2.0" IssueInstant="${iso(0)}">`
		+ `<saml:Issuer>${issuer}</saml:Issuer>`
		+ `<saml:Subject><saml:NameID>${nameId}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="${iso(300_000)}" Recipient="${CALLBACK_URL}"/></saml:SubjectConfirmation></saml:Subject>`
		+ `<saml:Conditions NotBefore="${iso(-60_000)}" NotOnOrAfter="${iso(300_000)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>`
		+ `<saml:AuthnStatement AuthnInstant="${iso(0)}" SessionIndex="_session1"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`
		+ `<saml:AttributeStatement><saml:Attribute Name="http://schemas.microsoft.com/ws/2008/06/identity/claims/groups"><saml:AttributeValue>Admins</saml:AttributeValue></saml:Attribute></saml:AttributeStatement>`
		+ `</saml:Assertion></samlp:Response>`;
}

function sign(xml, privateKey, element) {
	const signature = new SignedXml({
		privateKey,
		canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
		signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
	});
	const xpath = `//*[local-name(.)='${element}']`;
	signature.addReference({
		xpath,
		transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
		digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
	});
	signature.computeSignature(xml, { location: { reference: `${xpath}/*[local-name(.)='Issuer']`, action: "after" } });
	return signature.getSignedXml();
}

describe("SAML login with @node-saml/passport-saml 5", function () {
	this.timeout(20_000);
	const keys = makeIdpKeys();
	const originals = {};
	let serverInfo, server, baseUrl, delivered;

	before(async () => {
		originals.getLoginServer = loginService.getLoginServer;
		originals.getPlatformsUsingServer = loginService.getPlatformsUsingServer;
		originals.formatServerNode = loginService.formatServerNode;
		originals.getPlateformByClientId = PlatformService.getInstance().getPlateformByClientId;
		originals._formatPlatform = PlatformService.getInstance()._formatPlatform;
		originals.convertSSOData = ssoUtils.convertSSOData;
		originals.sendResponseToClientUrl = responseUtils.sendResponseToClientUrl;

		loginService.getLoginServer = async (id) => (id === "server-1" ? [{ id }] : []);
		loginService.formatServerNode = () => ({ authentication_method: "saml", authentication_info: serverInfo });
		loginService.getPlatformsUsingServer = async () => [{ info: { clientId: { get: () => "platform-client" } } }];
		PlatformService.getInstance().getPlateformByClientId = async (id) => (id === "platform-client" ? { id } : undefined);
		PlatformService.getInstance()._formatPlatform = () => ({ id: "platform-1", clientId: "platform-client", url: "https://bos.test" });
		ssoUtils.convertSSOData = async (user) => ({ token: `token-for-${user.nameID}`, user });
		responseUtils.sendResponseToClientUrl = async (res, platform, apiUrl, data, clientUrl) => {
			delivered = { platform, apiUrl, data, clientUrl };
			return res.redirect(`${clientUrl}/login`);
		};

		const app = express();
		app.use(express.urlencoded({ extended: true }));
		app.use((req, _res, next) => {
			req.session = { loginClientUrl: "https://portal.test" };
			next();
		});
		RegisterSamlRoutes(app);
		server = app.listen(0, "127.0.0.1");
		await new Promise((resolve) => server.once("listening", resolve));
		baseUrl = `http://127.0.0.1:${server.address().port}`;
	});

	after(async () => {
		Object.assign(loginService, {
			getLoginServer: originals.getLoginServer,
			getPlatformsUsingServer: originals.getPlatformsUsingServer,
			formatServerNode: originals.formatServerNode,
		});
		PlatformService.getInstance().getPlateformByClientId = originals.getPlateformByClientId;
		PlatformService.getInstance()._formatPlatform = originals._formatPlatform;
		ssoUtils.convertSSOData = originals.convertSSOData;
		responseUtils.sendResponseToClientUrl = originals.sendResponseToClientUrl;
		await new Promise((resolve) => server.close(resolve));
	});

	beforeEach(() => {
		delivered = undefined;
		serverInfo = { issuer: SP_ISSUER, entryPoint: "https://idp.test/sso", callbackUrl: CALLBACK_URL, cert: keys.cert, serverEntityId: IDP_ISSUER };
	});

	async function startLogin() {
		const response = await fetch(`${baseUrl}/saml/login?platformId=platform-client&serverId=server-1&RelayState=from-the-browser`, { redirect: "manual" });
		assert.equal(response.status, 302);
		const location = new URL(response.headers.get("location"));
		assert.equal(location.origin + location.pathname, "https://idp.test/sso");
		assert.ok(location.searchParams.get("SAMLRequest"));
		return location.searchParams.get("RelayState");
	}

	function postResponse(xml, relayState) {
		return fetch(`${baseUrl}/callback`, {
			method: "POST",
			redirect: "manual",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ SAMLResponse: Buffer.from(xml).toString("base64"), RelayState: relayState }),
		});
	}

	const signedBoth = () => sign(sign(samlResponse(), keys.privateKey, "Assertion"), keys.privateKey, "Response");

	it("sends a short server-made RelayState to the IdP, never the one of the browser", async () => {
		const relayState = await startLogin();
		assert.ok(relayState && relayState !== "from-the-browser");
		assert.ok(Buffer.byteLength(relayState) <= 80);
	});

	it("logs in with a response and an assertion both signed, and sends the user back to the portal of the login", async () => {
		const relayState = await startLogin();
		const response = await postResponse(signedBoth(), relayState);
		assert.equal(response.status, 302);
		assert.equal(response.headers.get("location"), "https://portal.test/login");
		assert.equal(delivered.clientUrl, "https://portal.test");
		assert.equal(delivered.data.user.nameID, "alice@test");
		assert.equal(delivered.data.user.groups, "Admins");
		assert.equal(delivered.platform.clientId, "platform-client");
	});

	it("refuses to use the same login twice (replay)", async () => {
		const relayState = await startLogin();
		const xml = signedBoth();
		assert.equal((await postResponse(xml, relayState)).status, 302);
		const replay = await postResponse(xml, relayState);
		assert.equal(replay.status, 400);
		assert.match((await replay.json()).message, /expired or was already used/);
	});

	it("refuses a response without a login started by Auth", async () => {
		const response = await postResponse(signedBoth(), "unknown-state");
		assert.equal(response.status, 400);
		assert.equal(delivered, undefined);
	});

	it("refuses by default a response where only the assertion is signed", async () => {
		const relayState = await startLogin();
		const response = await postResponse(sign(samlResponse(), keys.privateKey, "Assertion"), relayState);
		assert.equal(response.status, 400);
		assert.equal(delivered, undefined);
	});

	it("accepts an assertion-only signature when the server sets wantAuthnResponseSigned to false (Entra ID, ADFS)", async () => {
		serverInfo.wantAuthnResponseSigned = "false";
		const relayState = await startLogin();
		const response = await postResponse(sign(samlResponse(), keys.privateKey, "Assertion"), relayState);
		assert.equal(response.status, 302);
	});

	it("refuses an unsigned response and one signed by another key", async () => {
		const other = makeIdpKeys();
		for (const xml of [samlResponse(), sign(sign(samlResponse(), other.privateKey, "Assertion"), other.privateKey, "Response")]) {
			const relayState = await startLogin();
			assert.equal((await postResponse(xml, relayState)).status, 400);
		}
		assert.equal(delivered, undefined);
	});

	it("refuses an assertion for another audience", async () => {
		const relayState = await startLogin();
		const xml = sign(sign(samlResponse({ audience: "https://other.test/sp" }), keys.privateKey, "Assertion"), keys.privateKey, "Response");
		assert.equal((await postResponse(xml, relayState)).status, 400);
	});

	it("refuses a response from another IdP entity than the one of the server", async () => {
		const relayState = await startLogin();
		const xml = sign(sign(samlResponse({ issuer: "https://other-idp.test" }), keys.privateKey, "Assertion"), keys.privateKey, "Response");
		const response = await postResponse(xml, relayState);
		assert.equal(response.status, 400);
		assert.match((await response.json()).message, /identity provider of this server/);
	});

	it("does not start a login on a server that the platform does not use", async () => {
		loginService.getPlatformsUsingServer = async () => [];
		try {
			const response = await fetch(`${baseUrl}/saml/login?platformId=platform-client&serverId=server-1`, { redirect: "manual" });
			assert.equal(response.status, 302);
			assert.match(response.headers.get("location"), /^\/login\/platform-client\?error=true/);
		} finally {
			loginService.getPlatformsUsingServer = async () => [{ info: { clientId: { get: () => "platform-client" } } }];
		}
	});
});

describe("SAML options and login states", () => {
	const base = { issuer: SP_ISSUER, entryPoint: "https://idp.test/sso", callbackUrl: CALLBACK_URL, cert: "MIIC" };

	it("is strict by default and maps cert to idpCert", () => {
		const options = buildSamlOptions(base);
		assert.equal(options.idpCert, "MIIC");
		assert.equal(options.audience, SP_ISSUER);
		assert.equal(options.wantAuthnResponseSigned, true);
		assert.equal(options.wantAssertionsSigned, true);
	});

	it("reads the per-server settings saved as text by the admin UI", () => {
		const options = buildSamlOptions({ ...base, audience: "urn:sp", wantAuthnResponseSigned: "false", wantAssertionsSigned: "true" });
		assert.equal(options.audience, "urn:sp");
		assert.equal(options.wantAuthnResponseSigned, false);
		assert.equal(options.wantAssertionsSigned, true);
	});

	it("refuses an incomplete server, the IdP certificate included", () => {
		assert.throws(() => buildSamlOptions({ ...base, cert: "" }), /INVALID_SAML_SERVER_CONFIG/);
		assert.throws(() => buildSamlOptions(undefined), /INVALID_SAML_SERVER_CONFIG/);
	});

	it("keeps a login for a limited time and only once", () => {
		const states = new SamlLoginStates(1000);
		const id = states.create({ serverId: "s", platformId: "p" }, 0);
		assert.ok(states.peek(id, 500));
		assert.equal(states.peek(id, 1000), undefined);
		const second = states.create({ serverId: "s", platformId: "p" }, 0);
		assert.ok(states.consume(second, 10));
		assert.equal(states.consume(second, 20), undefined);
		assert.equal(states.peek("x".repeat(65)), undefined);
	});
});
