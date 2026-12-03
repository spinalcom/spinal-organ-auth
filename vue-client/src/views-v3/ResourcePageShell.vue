<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import ResourceListView from "./ResourceListView.vue";
import ResourceFormView from "./ResourceFormView.vue";
import ResourceDetailView from "./ResourceDetailView.vue";

const props = defineProps({ resourceKey: { type: String, required: true } });
const route = useRoute();
const pageViews = {
  list: ResourceListView,
  form: ResourceFormView,
  detail: ResourceDetailView
};
const pageView = computed(() => pageViews[route.meta.pageType]);
</script>

<template>
  <component :is="pageView" :resource-key="props.resourceKey" />
</template>
