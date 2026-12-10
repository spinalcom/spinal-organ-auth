(function () {
    "use strict";

    const { createApp } = Vue;

    createApp({
        data() {
            return {
                initialized: false,
                showPassword: false,
                submitting: false,
                errorDismissed: false,
                initializationError: "",
                platformId: "",
                credential: {
                    userName: "",
                    password: "",
                },
                queries: {},
                localServers: [],
                externalServers: [],
            };
        },

        computed: {
            showError() {
                return !this.errorDismissed && Boolean(this.initializationError || this.queries.error);
            },

            errorMessage() {
                if (this.initializationError) return this.initializationError;
                if (this.queries.account_locked === "true") {
                    return "Ce compte est temporairement verrouillé. Réessayez plus tard.";
                }
                return this.queries.error_description || "Identifiant ou mot de passe incorrect.";
            },
        },

        mounted() {
            try {
                this.platformId = window.location.pathname.split("/").filter(Boolean)[1] || "";
                this.queries = this.getQueries();
                this.credential.userName = this.queries.userName || "";

                const config = document.getElementById("authorization-config");
                if (!config) throw new Error("Authorization server configuration is missing.");

                const servers = JSON.parse(config.dataset.servers || "[]");
                if (!Array.isArray(servers)) throw new Error("Invalid authorization server configuration.");

                for (const server of servers) {
                    if (!server || typeof server.id !== "string" || typeof server.name !== "string") continue;
                    if (server.type === "EXTERNAL_SERVER") this.externalServers.push(server);
                    else this.localServers.push(server);
                }
            } catch (error) {
                console.error("Unable to initialize the authorization page.", error);
                this.initializationError = "Impossible de charger la configuration de connexion. Réessayez plus tard.";
            } finally {
                this.initialized = true;
            }
        },

        methods: {
            getQueries() {
                const queries = {};
                new URLSearchParams(window.location.search).forEach((value, key) => {
                    queries[key] = value;
                });
                return queries;
            },

            loginAction(serverId) {
                const action = `/login/${encodeURIComponent(this.platformId)}/${encodeURIComponent(serverId)}`;
                const clientUrl = typeof this.queries.clientUrl === "string" ? this.queries.clientUrl.trim() : "";
                if (!clientUrl) return action;

                const query = new URLSearchParams({ clientUrl });
                return `${action}?${query.toString()}`;
            },

            dismissError() {
                this.errorDismissed = true;
            },

            handleSubmit() {
                this.submitting = true;
            },
        },
    }).mount("#app");
})();
