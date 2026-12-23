export const resources = {
  platforms: {
    label: "Platforms",
    singular: "platform",
    icon: "building",
    endpoint: "/platforms",
    createRoute: "AddPlatform",
    detailRoute: "DetailPlatform",
    editRoute: "EditPlatform",
    searchPlaceholder: "Search platforms, clients…",
    columns: [
      { key: "name", label: "Name", nowrap: true },
      { key: "platformType", label: "Type", nowrap: true },
      { key: "clientId", label: "Client ID" },
      { key: "loginServers", label: "Servers", format: "count" },
      { key: "userProfiles", label: "User profiles", format: "count" },
      { key: "appProfiles", label: "Application profiles", format: "count" },
      { key: "lastSyncTime", label: "Last sync", format: "date" }
    ],
    fields: [
      { key: "name", label: "Platform name", required: true, minLength: 3, maxLength: 128 },
      {
        key: "url",
        label: "Platform API URL",
        type: "url",
        required: true,
        help: "Redirect and synchronization URLs are generated automatically."
      },
      {
        key: "platformType",
        label: "Platform type",
        type: "select",
        options: ["BOS_CONFIG", "PAM"],
        defaultValue: "BOS_CONFIG",
        required: true,
        help: "BOS_CONFIG is a building. PAM can list the connected BOS_CONFIG platforms and read their address, area, floors and indicators."
      },
      {
        key: "grant_types",
        label: "Authorization grant types",
        type: "select",
        options: ["client_credentials", "password", "refresh_token", "authorization_code"],
        multiple: true,
        required: true
      },
      {
        key: "loginServerIds",
        label: "Authentication servers",
        type: "select",
        options: [],
        multiple: true,
        required: true,
        wide: true,
        help: "The local server is linked by default. You can also select external servers."
      }
    ]
  },
  users: {
    label: "Users",
    singular: "user",
    icon: "users",
    endpoint: "/users",
    createRoute: "AddUser",
    detailRoute: "DetailUser",
    editRoute: "EditUser",
    searchPlaceholder: "Search users, email addresses…",
    columns: [
      { key: "userName", label: "Username" },
      { key: "email", label: "Email" },
      { key: "userType", label: "Type", format: "userType" },
      { key: "blocked", label: "Status", format: "blocked" },
      { key: "platformList", label: "Platforms", format: "count" }
    ],
    fields: [
      { key: "userName", label: "Username", required: true, minLength: 3, maxLength: 128 },
      { key: "email", label: "Email", type: "email", maxLength: 254 },
      { key: "telephone", label: "Phone", type: "tel" },
      // the API calls an administrator "Super User"
      { key: "userType", label: "User type", type: "select", options: [{ value: "Simple User", label: "Simple User" }, { value: "Super User", label: "Admin" }] },
      { key: "info", label: "Information", type: "textarea", maxLength: 2000, wide: true },
      {
        key: "mustChangePassword",
        label: "Require a new password at first sign-in",
        editLabel: "Require a new password at next sign-in",
        type: "checkbox",
        defaultValue: true,
        wide: true,
        help: "When unchecked, the user keeps the generated password: share it through a secure channel.",
        editHelp: "When checked, the user must choose a new password at their next sign-in."
      },
      {
        key: "platformList",
        label: "Profiles by platform",
        type: "profileAssignments",
        profileType: "user",
        wide: true,
        // an administrator manages Auth only, like authAdmin: no platform, so no profile
        hiddenWhen: { key: "userType", value: "Super User" },
        hiddenHelp: "An administrator manages this authentication interface, like authAdmin, and has no access to the platforms: no profile to choose."
      }
    ]
  },
  applications: {
    label: "Applications",
    singular: "application",
    icon: "apps",
    endpoint: "/applications",
    createRoute: "AddApp",
    detailRoute: "DetailApp",
    editRoute: "EditApp",
    searchPlaceholder: "Search applications, platforms…",
    columns: [
      { key: "name", label: "Name" },
      { key: "clientId", label: "Client ID" },
      { key: "redirectUri", label: "Redirect URL" },
      { key: "platformList", label: "Platforms", format: "count" }
    ],
    fields: [
      { key: "name", label: "Application name", required: true, minLength: 3 },
      { key: "redirectUri", label: "Redirect URL", type: "url" },
      {
        key: "grant_types",
        label: "Authorization grant types",
        type: "select",
        options: ["client_credentials", "password", "refresh_token", "authorization_code"],
        multiple: true,
        required: true
      },
      { key: "platformList", label: "Profiles by platform", type: "profileAssignments", profileType: "app", wide: true }
    ]
  },
  servers: {
    label: "Servers",
    singular: "server",
    icon: "server",
    endpoint: "/loginserver/all_servers",
    itemEndpoint: "/loginserver",
    createEndpoint: "/loginserver/create",
    updateEndpoint: "/loginserver/update/:id",
    deleteEndpoint: "/loginserver/delete/:id",
    createRoute: "AddServer",
    detailRoute: "ServerDetail",
    editRoute: "EditServer",
    searchPlaceholder: "Search servers, authentication methods…",
    columns: [
      { key: "name", label: "Name" },
      { key: "type", label: "Server type" },
      { key: "authentication_method", label: "Authentication method" },
      { key: "status", label: "Status", format: "status" }
    ],
    fields: [
      { key: "name", label: "Server name", required: true, minLength: 3 },
      { key: "authentication_method", label: "Authentication method", type: "select", options: ["saml", "oauth2", "openid connect"], defaultValue: "", required: true },
      { key: "issuer", label: "Issuer (Entity ID)", required: true, authenticationMethods: ["saml", "openid connect"] },
      { key: "serverEntityId", label: "Server Entity ID", required: true, authenticationMethods: ["saml"] },
      { key: "entryPoint", label: "Login URL", required: true, authenticationMethods: ["saml"] },
      { key: "clientId", label: "Application Client ID", required: true, authenticationMethods: ["oauth2", "openid connect"] },
      { key: "clientSecret", label: "Application Client Secret", type: "password", required: true, authenticationMethods: ["oauth2", "openid connect"] },
      { key: "scopes", label: "Scopes (space-separated)", authenticationMethods: ["oauth2", "openid connect"] },
      { key: "userInfoUrl", label: "User info URL", required: true, authenticationMethods: ["openid connect"] },
      { key: "authorizationUrl", label: "Authorization URL", required: true, authenticationMethods: ["openid connect"] },
      { key: "endpoint", label: "Login URL", required: true, authenticationMethods: ["oauth2"] },
      { key: "tokenUrl", label: "Token URL", required: true, authenticationMethods: ["oauth2", "openid connect"] },
      { key: "callbackUrl", label: "Callback URL", required: true, authenticationMethods: ["saml", "oauth2", "openid connect"] },
      { key: "logoutUrl", label: "Logout URL", authenticationMethods: ["saml", "oauth2", "openid connect"] },
      { key: "grant_type", label: "Grant types", type: "select", multiple: true, required: true, options: ["client_credentials", "password", "refresh_token", "authorization_code"], authenticationMethods: ["oauth2"] },
      { key: "profileClassifyByPriority", label: "Profile priority (space-separated)", authenticationMethods: ["saml", "oauth2", "openid connect"] },
      { key: "cert", label: "Issuer certificate", type: "textarea", required: true, wide: true, authenticationMethods: ["saml"] },
      { key: "audience", label: "Expected audience (default: Issuer)", authenticationMethods: ["saml"] },
      { key: "wantAuthnResponseSigned", label: "IdP signs the whole response", type: "select", options: ["true", "false"], defaultValue: "true", authenticationMethods: ["saml"] },
      { key: "wantAssertionsSigned", label: "IdP signs the assertion", type: "select", options: ["true", "false"], defaultValue: "true", authenticationMethods: ["saml"] }
    ]
  },
  codes: {
    label: "Unique codes",
    singular: "unique code",
    icon: "key",
    endpoint: "/codes",
    bulkDeleteEndpoint: "/codes/delete",
    bulkDeletePayloadKey: "codes",
    itemEndpoint: "/codes/delete",
    deleteEndpoint: "/codes/delete/:id",
    createEndpoint: "/codes/create",
    createRoute: "CodeUnique",
    searchPlaceholder: "Search codes, platforms…",
    columns: [
      { key: "code", label: "Code" },
      { key: "name", label: "Name" },
      { key: "createdAt", label: "Created at", format: "date" },
      { key: "used", label: "Status", format: "boolean" }
    ]
  },
  logs: {
    label: "Audit logs",
    singular: "event",
    icon: "history",
    endpoint: "/logs",
    readonly: true,
    bulkDelete: true,
    bulkDeleteEndpoint: "/logs",
    bulkDeletePayloadKey: "ids",
    searchPlaceholder: "Search event types, actors, targets, results…",
    columns: [
      { key: "category", label: "Category" },
      { key: "event", label: "Event" },
      { key: "action", label: "Action" },
      { key: "date", label: "Date", format: "date" },
      { key: "actor.actorName", label: "Actor" },
      { key: "actor.actorId", label: "Actor ID" },
      { key: "subject.subjectName", label: "Target" },
      { key: "changes", label: "Changed fields", format: "list" },
      { key: "message", label: "Result" }
    ]
  }
};

export const navigationGroups = [
  { label: "INFRASTRUCTURE", items: [resources.platforms, resources.servers] },
  { label: "ACCESS", items: [resources.users, resources.applications, resources.codes] },
  { label: "SECURITY", items: [resources.logs] }
];

export function getResourceKey(resource) {
  return Object.keys(resources).find((key) => resources[key] === resource);
}
