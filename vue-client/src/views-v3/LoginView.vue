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
// an administrator with a temporary password chooses a new one before the session opens
const passwordChange = ref(false);
const newPassword = ref("");
const newPasswordConfirmation = ref("");

async function login() {
  if (passwordChange.value && newPassword.value !== newPasswordConfirmation.value) {
    error.value = t("The passwords do not match.");
    return;
  }
  loading.value = true; error.value = ""; localStorage.removeItem("token"); localStorage.removeItem("spinal-organ-auth-user-name");
  try {
    await api.post("/users/loginAuthAdmin", {
      userName: userName.value,
      password: password.value,
      ...(passwordChange.value && { newPassword: newPassword.value })
    });
    const redirect = typeof route.query.redirect === "string" && route.query.redirect.startsWith("/")
      ? route.query.redirect
      : "/";
    router.push(redirect);
  }
  catch (requestError) {
    const status = requestError?.response?.status;
    const code = requestError?.response?.data?.error;
    if (code === "PASSWORD_CHANGE_REQUIRED") {
      passwordChange.value = true;
      error.value = t("Your password is temporary: choose a new password to sign in.");
    } else if (code === "ACCOUNT_BLOCKED") error.value = t("This account is blocked. Contact an administrator.");
    else if (status === 423) error.value = t("This account is temporarily locked. Please try again later.");
    else if (status === 400 && code) error.value = t(code);
    else error.value = t("Incorrect username and/or password.");
  }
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
        <template v-if="passwordChange">
          <label class="form-field"><span>{{ t("New password") }}</span><input v-model="newPassword" type="password" autocomplete="new-password" required minlength="12" /></label>
          <label class="form-field"><span>{{ t("Confirm new password") }}</span><input v-model="newPasswordConfirmation" type="password" autocomplete="new-password" required minlength="12" /></label>
        </template>
        <button class="button primary auth-submit" :disabled="loading">{{ loading ? t("Signing in…") : t("Sign in") }}</button>
      </form>
      <small>SpinalCom · {{ t("Secure access management") }}</small>
    </section>
  </main>
</template>
