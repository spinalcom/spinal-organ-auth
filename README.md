# Spinal Organ Auth

Spinal Organ Auth is the authentication and authorization layer for SpinalCOM applications.
It centralizes user and application authentication, access management, and token handling for secure service-to-service and end-user workflows.

## Overview

This module is designed to manage:

- User authentication
- Application authentication
- Access control and authorization
- Token issuance and validation
- Permission and role-based access management

It includes both a user interface for managing authentication and authorization, and an API for integrating these capabilities into SpinalCOM applications.

## Usage

Clone the repository:

```bash
git clone https://github.com/spinalcom/spinal-organ-auth.git
cd spinal-organ-auth
```

Install dependencies from the repository root:

```bash
npm run install
```

Alternatively, install dependencies separately in the `api` and `vue-client` folders:

```bash
cd api && npm i
cd ../vue-client && npm i
```

Build the interface and API from the repository root:

```bash
npm run build
```

Alternatively, run the same build command in both the `api` and `vue-client` folders.

Copy the documented template, then replace every environment-specific value:

```bash
cp api/.env.example api/.env
```

`api/.env.example` is the source of truth for every variable. Keep `api/.env`
outside source control and use a secret manager in production.

Example configuration:

```dotenv
# Hub info
ORGAN_NAME="Spinal-organ-auth"
SPINAL_USER_ID="admin"
SPINALHUB_IP="127.0.0.1"
SPINAL_PASSWORD="change-me"
SPINALHUB_PORT="7777"
SPINAL_DTWIN_PATH=""

# Auth info
TOKEN_SECRET=""
SESSION_SECRET=""
MAX_LOGIN_ATTEMPTS="5"
ACCOUNT_LOCK_DURATION_MINUTES="15"
TOKEN_BOS_ADMIN=""
BOS_ADMIN_TOKEN_TTL_MINUTES="1440"
BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES="10"
CODE_TOKEN_TTL_MINUTES="10"
USER_TOKEN_TTL_MINUTES="1440"
APPLICATION_TOKEN_TTL_MINUTES="1440"
PASSWORD_CHANGE_TOKEN_TTL_MINUTES="15"
REFRESH_TOKEN_TTL_MINUTES="10080"
AUTHORIZATION_CODE_TTL_MINUTES="5"
UNIQUE_CODE_LENGTH="32"
UNIQUE_CODE_TTL_MINUTES="10"
REGISTER_KEY=""

# Server info
REQUESTS_PORT="3000"
LIMIT_LOG="3000"

SERVER_PROTOCOL="http" # https / http
SSL_CERT_PATH=""
SSL_KEY_PATH=""
NODE_TLS_REJECT_UNAUTHORIZED="1"

# CORS / cookie authentication
# Comma-separated exact origins of browser clients that call this API with credentials.
# Required for cross-site HttpOnly cookie authentication; use HTTPS in production.
CORS_ORIGINS=""
AUTH_COOKIE_NAME="auth_token"
AUTH_COOKIE_SECURE=""
AUTH_COOKIE_DOMAIN=""
# Use "none" only when the Vue client and API are on different sites (HTTPS required).
AUTH_COOKIE_SAME_SITE="lax"
```

### Secrets

- `TOKEN_SECRET`: random value of at least 32 bytes used to sign JWTs. Keep it
  stable; changing it invalidates every active token.
- `SESSION_SECRET`: separate random value of at least 32 bytes used by Express
  sessions. Do not reuse `TOKEN_SECRET`.
- `REGISTER_KEY`: random secret shared during platform registration.
- `TOKEN_BOS_ADMIN`: optional BOS administrator token; leave it empty when the
  integration does not use it.
- `BOS_ADMIN_TOKEN_TTL_MINUTES`: lifetime of a BOS platform administrator
  credential. It defaults to 1440 minutes (24 hours). Any positive integer can
  be configured; this setting deliberately has no upper limit. Existing
  credentials exceeding the configured policy are revoked at startup.
- `BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES`: renewal-only window after a BOS
  credential expires. It defaults to 10 minutes and is capped at 15 minutes.
  During this window, the stored signed credential can only be exchanged for a
  new one; it cannot access protected routes. An already registered BOS
  platform can also obtain a short-lived access token at
  `POST /platforms/renewPlatformToken` using its `clientId` and `clientSecret`
  over HTTPS. This does not re-register it. For Auth-to-BOS synchronization
  and login configuration, Auth signs a fresh 60-second token for the
  destination platform and operation. BOS verifies it via
  `POST /platforms/verifyBosRequest` using its own platform credential. Both
  services must be updated together; permanent reverse tokens are rejected.
- `CODE_TOKEN_TTL_MINUTES`: lifetime, in minutes, of a session issued from a
  one-time code. It defaults to 10 minutes and is capped at 15 minutes.
- `USER_TOKEN_TTL_MINUTES`: lifetime, in minutes, of a user session. It
  defaults to 1440 minutes (24 hours) and cannot exceed that value.
- `APPLICATION_TOKEN_TTL_MINUTES`: absolute lifetime of an application access
  token. It defaults to and is capped at 1440 minutes (24 hours).
- `PASSWORD_CHANGE_TOKEN_TTL_MINUTES`: absolute lifetime of a restricted
  password-change session. It defaults to and is capped at 15 minutes.
- `REFRESH_TOKEN_TTL_MINUTES`: absolute lifetime of an OAuth refresh token. It
  defaults to 10080 minutes (7 days) and is capped at 43200 minutes (30 days).
- `AUTHORIZATION_CODE_TTL_MINUTES`: absolute lifetime of an OAuth authorization
  code. It defaults to 5 minutes and is capped at 10 minutes.
- `UNIQUE_CODE_LENGTH`: length of cryptographically generated login codes. It
  defaults to 32 characters, requires at least 8 characters, and is capped at
  128 characters.
- `UNIQUE_CODE_TTL_MINUTES`: validity of a one-time login code before it is
  exchanged for a session. It defaults to 10 minutes and is capped at 15
  minutes.

Generate a suitable secret with:

```bash
openssl rand -base64 48
```

The API build generates missing `TOKEN_SECRET`, `SESSION_SECRET` and
`REGISTER_KEY` values. Explicit values supplied by a production secret manager
are preferable.

### Generated credentials

When `authAdmin` is created for the first time, its password is generated by
the API and written to `api/.auth-admin-initial-password`. This file is readable
only by its owner (`0600`), is ignored by Git and is deleted automatically after
the administrator password is changed. Retrieve and store this password through
a secure channel before the first connection.

User passwords and platform/application client credentials are generated by
the API. Do not send `password`, `clientId` or `clientSecret` in creation
payloads. The clear-text password or client secret is returned only by the
successful creation response, with `Cache-Control: no-store`, and is displayed
once by the administration UI. Store or transmit it immediately through a
secure channel; list and detail endpoints never return it.

Application and platform client secrets can be rotated with
`POST /applications/{applicationId}/rotateSecret` and
`POST /platforms/{platformId}/rotateSecret`. Rotation invalidates the previous
secret immediately and returns the new secret only once.

Client secrets are stored as bcrypt hashes. Existing clear-text client secrets
remain compatible and are migrated to a hash after their next successful
authentication. An administrator can generate a new temporary user password
with `POST /users/{userId}/resetPassword`; the old password is invalidated and
the user is marked as requiring a password change.

To rotate the `authAdmin` password, run `npm run update:auth-admin-password`
from the `api` directory. Confirm the operation when prompted; the generated
password is displayed once after the graph confirms the update. Save it
securely before closing the terminal.

### Cookie deployment scenarios

Keep `AUTH_COOKIE_NAME=auth_token` (or another Auth-specific name) so the Auth
administrator session cannot collide with a project session. Leave
`AUTH_COOKIE_DOMAIN` empty when Auth and its UI share a host. A parent domain
must only be configured when the cookie genuinely has to cross subdomains.

| Deployment | `AUTH_COOKIE_SECURE` | `AUTH_COOKIE_SAME_SITE` | `CORS_ORIGINS` |
|---|---:|---|---|
| Local HTTP, same origin | `false` | `lax` | Empty |
| Production HTTPS, same origin/site | `true` | `lax` | Empty, unless origins differ |
| Production HTTPS, Vue/API on different sites | `true` | `none` | Exact Vue origin(s) |

When several clients call the API, separate exact origins with commas, for
example `https://app.example.com,https://admin.example.com`. Do not use a
wildcard with credentialed cookies. `SameSite=none` is rejected unless
`AUTH_COOKIE_SECURE=true`.

Use `SERVER_PROTOCOL=http` locally. In production, use `https` when Node serves
TLS directly and set `SSL_CERT_PATH` and `SSL_KEY_PATH`. If TLS terminates at a
reverse proxy, `SERVER_PROTOCOL` may remain `http`, but set
`AUTH_COOKIE_SECURE=true`. Keep `NODE_TLS_REJECT_UNAUTHORIZED=1`; value `0` is
only acceptable for local self-signed certificates.

### Login protection

- `MAX_LOGIN_ATTEMPTS`: positive integer, default `5`.
- `ACCOUNT_LOCK_DURATION_MINUTES`: positive integer, default `15`.

After the configured number of consecutive failures, the account is locked for
the configured duration. A successful login or password reset clears the
counter.

`PLATFORM_SECRET_MAX_ATTEMPTS` (default `10`) and `PLATFORM_SECRET_LOCK_DURATION_MINUTES`
(default `15`) do the same for the platform client secrets sent to
`POST /platforms/renewPlatformToken`, per client id and IP (five times more per IP).

### .env check at startup

`api/index.js` checks `api/.env` before loading the API and stops with a message
naming each missing or wrong variable (hub account, `TOKEN_SECRET`, ports,
durations, CORS origins, certificates in https). `ENV_CHECK=warn` starts anyway
(emergency only).

`npm run setup:env` in `api/` completes `api/.env` from `api/.env.example`
(hub account, port, protocol, admin cookie) and generates `TOKEN_SECRET` when it
is empty. `npm run check:env` runs the startup check without starting Auth.

### SAML login servers

SAML uses `@node-saml/passport-saml` 5. Each SAML login server needs the Auth
issuer (SP entity ID), the IdP login URL, the callback URL, the IdP certificate
and the IdP entity ID (`Server Entity ID`, the `Issuer` of its responses).

The checks are strict by default:

- `wantAuthnResponseSigned` (default `true`): the IdP signs the whole response.
  Microsoft Entra ID (Azure AD) and ADFS sign only the assertion by default:
  either enable "Sign SAML response and assertion" on the IdP, or set this
  option to `false` on the login server.
- `wantAssertionsSigned` (default `true`): the IdP signs the assertion.
- `audience` (default: the issuer): the `Audience` the assertion must carry.

Each login sends the IdP a one-time `RelayState` that Auth creates. The IdP
posts its response from another site, without the `SameSite=lax` session
cookie: Auth finds the login server, the platform and the portal URL again from
this `RelayState`. A login is valid for 10 minutes and once, so a response cannot
be replayed, and a login started by the IdP itself is refused. The pending logins
are kept in memory: a restart during a login asks the user to start again.

Start the application from the repository root:

```bash
npm run start
```

This builds the API and Vue 3 client, then serves both from the API origin.

For development with Vite hot reload, start the API and Vue 3 client together:

```bash
npm run dev
```

The Vite client runs on port `8081` and proxies API requests to
`http://127.0.0.1:8066` by default. Override the target with
`VITE_API_TARGET` when `REQUESTS_PORT` uses another address or port.
