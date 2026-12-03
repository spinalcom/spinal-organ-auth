<script setup>
import { onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { api } from "../services/api";
import { t } from "../services/i18n";

const route = useRoute();
const servers = ref([]);
const showPassword = ref(false);
onMounted(async () => {
  try { servers.value = (await api.get(`/platforms/${route.query.client_id}/loginServers`)).data || []; } catch { servers.value = []; }
});
function externalLogin(server) {
  const methods = { saml: "saml/login", oauth2: "oauth2/login", "openid connect": "openid/login" };
  window.location.href = `/${methods[String(server.authentication_method).toLowerCase()] || ""}?platformId=${encodeURIComponent(route.query.client_id || "")}&serverId=${encodeURIComponent(server.id)}`;
}
</script>

<template>
  <main class="auth-page">
    <section class="auth-card authorize-card">
      <img class="auth-logo" src="../assets/logo.svg" alt="SpinalCom" />
      <div class="auth-copy"><h1>{{ t("Authorization") }}</h1><p>{{ t("Sign in to authorize access to your account.") }}</p></div>
      <div v-if="route.query.error" class="auth-error">{{ route.query.account_locked === 'true' ? t("This account is temporarily locked.") : t("Incorrect credentials.") }}</div>
      <button v-for="server in servers.filter((item) => item.type !== 'INTERNAL_SERVER')" :key="server.id" class="button external-button" @click="externalLogin(server)">{{ t("Continue with {server}", { server: server.name }) }}</button>
      <div v-if="servers.some((item) => item.type !== 'INTERNAL_SERVER')" class="auth-divider"><span>{{ t("or") }}</span></div>
      <form method="post" action="/oauth/authorize">
        <input v-for="(value, key) in route.query" v-show="!['username', 'password', 'error', 'account_locked'].includes(key)" :key="key" type="hidden" :name="key" :value="value" />
        <label class="form-field"><span>{{ t("Username") }}</span><input name="username" :value="route.query.username" autocomplete="username" required /></label>
        <label class="form-field password-field"><span>{{ t("Password") }}</span><input name="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" required /><button type="button" @click="showPassword = !showPassword">{{ t("Show") }}</button></label>
        <button class="button primary auth-submit">{{ t("Authorize") }}</button>
      </form>
    </section>
  </main>
</template>
