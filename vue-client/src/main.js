import { createApp } from "vue";
import App from "./App.vue";
import router from "./router";
import "./assets/main.css";

const app = createApp(App).use(router);

// Wait for the first navigation guard before mounting the protected shell.
// Otherwise the sidebar briefly mounts on a public login route and starts all
// collection requests before the session check has completed.
router.isReady().then(() => app.mount("#app"));
