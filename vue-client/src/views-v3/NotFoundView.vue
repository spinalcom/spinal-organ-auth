<script setup>
import AppIcon from "../components/AppIcon.vue";
import { t } from "../services/i18n";
</script>
<template><section class="dashboard-empty"><div class="empty-message"><div class="empty-title"><AppIcon name="help" :size="28" /><span>{{ t("This page does not exist.") }}</span></div><router-link to="/" class="button primary"><AppIcon name="arrowLeft" :size="17" /> {{ t("Back to home") }}</router-link></div></section></template>
