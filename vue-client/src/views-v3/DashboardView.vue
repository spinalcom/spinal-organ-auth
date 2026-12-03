<script setup>
import AppIcon from "../components/AppIcon.vue";
import { t } from "../services/i18n";
</script>

<template>
  <section class="dashboard-empty">
    <div class="empty-message">
      <div class="empty-title"><AppIcon name="building" :size="28" /><span>{{ t("No module selected.") }}</span></div>
      <router-link :to="{ name: 'AddUser' }" class="button primary"><AppIcon name="plus" :size="17" /> {{ t("New user") }}</router-link>
    </div>
  </section>
</template>
