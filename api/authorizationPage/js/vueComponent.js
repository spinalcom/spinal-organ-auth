new Vue({
    el: '#app',
    vuetify: new Vuetify(),
    async mounted() {
        try {
            this.platformId = location.pathname.split("/").filter(Boolean)[1] || "";
            const config = document.getElementById("authorization-config");
            if (!config) throw new Error("Authorization server configuration is missing.");

            const servers = JSON.parse(config.dataset.servers || "[]");
            if (!Array.isArray(servers)) throw new Error("Invalid authorization server configuration.");

            const serversByType = servers.reduce((data, server) => {
                if (server.type === "EXTERNAL_SERVER") data.external.push(server);
                else data.local.push(server);
                return data;
            }, { local: [], external: [] });

            this.localServers = serversByType.local;
            this.externalServers = serversByType.external;
            this.queries = this.getQueries();
            this.credential.userName = this.queries.userName || "";

            await this.$nextTick();
            if (this.queries.error) {
                this.hide = false;
                this.showError = true;
            }
        } catch (error) {
            console.error("Unable to initialize the authorization page.", error);
            this.initializationError = "Impossible de charger la configuration de connexion. Réessayez plus tard.";
            this.hide = false;
            this.showError = true;
        } finally {
            await this.$nextTick();
            const loading = document.querySelector(".loading");
            const loginContainer = document.querySelector(".loginAppContainer");
            if (loading) loading.setAttribute("hidden", "");
            if (loginContainer) loginContainer.classList.remove("notLoading");
        }
    },
    computed: {
        errorMessage() {
            if (this.initializationError) return this.initializationError;
            if (this.queries.account_locked === "true") {
                return "Ce compte est temporairement verrouillé. Réessayez plus tard.";
            }
            return this.queries.error_description || "Identifiant ou mot de passe incorrect.";
        }
    },
    data() {
        return {
            showPassword: false,
            submitting: false,
            showError: false,
            hide: true,
            initializationError: "",
            platformId: "",
            credential: {
                userName: "",
                password: ""
            },
            queries: {},
            localServers: [],
            externalServers: []
        };
    },
    methods: {
        getQueries() {
            const queries = {};
            new URLSearchParams(location.search).forEach((value, key) => {
                queries[key] = value;
            });
            return queries;
        }
    },
    watch: {
        credential: {
            handler() {
                this.hide = true;
            },
            deep: true
        }
    }
});
