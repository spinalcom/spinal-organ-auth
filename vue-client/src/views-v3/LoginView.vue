<script setup>
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "../components/AppIcon.vue";
import { api } from "../services/api";
import { t } from "../services/i18n";

const router = useRouter();
const route = useRoute();
const userName = ref("");
const password = ref("");
const showPassword = ref(false);
const loading = ref(false);
const error = ref("");

async function login() {
  loading.value = true; error.value = ""; localStorage.removeItem("token"); localStorage.removeItem("spinal-organ-auth-user-name");
  try {
    await api.post("/users/loginAuthAdmin", { userName: userName.value, password: password.value });
    const redirect = typeof route.query.redirect === "string" && route.query.redirect.startsWith("/")
      ? route.query.redirect
      : "/";
    router.push(redirect);
  }
  catch (requestError) { error.value = requestError?.response?.status === 423 ? t("This account is temporarily locked. Please try again later.") : t("Incorrect username and/or password."); }
  finally { loading.value = false; }
}
</script>

<template>
  <main class="auth-page">
    <section class="auth-card">
      <img class="auth-logo" src="../assets/logo.svg" alt="SpinalCom" />
      <div class="auth-copy"><h1>{{ t("Welcome") }}</h1><p>{{ t("Sign in to authentication administration.") }}</p></div>
      <form @submit.prevent="login">
        <div v-if="error" class="auth-error">{{ error }}</div>
        <label class="form-field"><span>{{ t("Username") }}</span><input v-model="userName" autocomplete="username" required autofocus /></label>
        <label class="form-field password-field"><span>{{ t("Password") }}</span><input v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" required /><button type="button" @click="showPassword = !showPassword" :aria-label="t('Show password')"><AppIcon name="eye" :size="18" /></button></label>
        <button class="button primary auth-submit" :disabled="loading">{{ loading ? t("Signing in…") : t("Sign in") }}</button>
      </form>
      <small>SpinalCom · {{ t("Secure access management") }}</small>
    </section>
  </main>
</template>
