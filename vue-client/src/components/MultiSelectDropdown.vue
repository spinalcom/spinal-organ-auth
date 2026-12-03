<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { t } from "../services/i18n";

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  options: { type: Array, required: true },
  label: { type: String, required: true },
  placeholder: { type: String, default: "Select…" }
});
const emit = defineEmits(["update:modelValue"]);
const root = ref(null);
const open = ref(false);
const selectedLabel = computed(() => props.modelValue.length
  ? props.modelValue.join(", ")
  : t(props.placeholder));

function isSelected(option) {
  return props.modelValue.includes(option);
}

function toggleOption(option) {
  const selected = new Set(props.modelValue);
  if (selected.has(option)) selected.delete(option);
  else selected.add(option);
  emit("update:modelValue", props.options.filter((value) => selected.has(value)));
}

function closeOnOutsideClick(event) {
  if (!root.value?.contains(event.target)) open.value = false;
}

function closeOnFocusout(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) open.value = false;
}

onMounted(() => document.addEventListener("pointerdown", closeOnOutsideClick));
onBeforeUnmount(() => document.removeEventListener("pointerdown", closeOnOutsideClick));
</script>

<template>
  <div ref="root" class="multi-select" @focusout="closeOnFocusout" @keydown.esc="open = false">
    <button
      type="button"
      class="multi-select-trigger"
      :aria-label="`${t(label)}: ${selectedLabel}`"
      :aria-expanded="open"
      aria-haspopup="true"
      @click="open = !open"
    >
      <span>{{ selectedLabel }}</span>
      <i :class="{ rotated: open }"></i>
    </button>
    <div v-if="open" class="multi-select-menu">
      <button
        v-for="option in options"
        :key="option"
        type="button"
        class="multi-select-option"
        :aria-pressed="isSelected(option)"
        @click="toggleOption(option)"
      >
        <span class="multi-select-check" :class="{ checked: isSelected(option) }" aria-hidden="true"></span>
        {{ t(option) }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.multi-select { position: relative; }
.multi-select-trigger {
  width: 100%; min-height: 43px; padding: 10px 12px; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; border: 1px solid var(--border); border-radius: 6px; background: #fff; text-align: left; font-size: 13px; cursor: pointer;
}
.multi-select-trigger:focus-visible { outline: 0; border-color: #708798; box-shadow: 0 0 0 3px rgba(112,135,152,.12); }
.multi-select-trigger > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.multi-select-trigger i { width: 8px; height: 8px; flex: 0 0 8px; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg) translateY(-2px); transition: transform .18s ease; }
.multi-select-trigger i.rotated { transform: rotate(225deg) translate(-2px, -1px); }
.multi-select-menu {
  position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; right: 0; max-height: 210px; overflow: auto;
  padding: 5px; border: 1px solid var(--border); border-radius: 6px; background: #fff; box-shadow: 0 8px 20px rgba(23,36,51,.14);
}
.multi-select-option { width: 100%; min-height: 36px; padding: 7px 8px; display: flex; align-items: center; gap: 9px; border-radius: 4px; background: transparent; text-align: left; font-size: 12px; cursor: pointer; }
.multi-select-option:hover, .multi-select-option:focus-visible { outline: 0; background: #edf2f4; }
.multi-select-check { width: 15px; height: 15px; flex: 0 0 15px; display: grid; place-items: center; border: 1px solid #aebac2; border-radius: 3px; }
.multi-select-check.checked { border-color: var(--dark); background: var(--dark); }
.multi-select-check.checked::after { width: 7px; height: 4px; border-bottom: 1.5px solid #fff; border-left: 1.5px solid #fff; content: ""; transform: rotate(-45deg) translateY(-1px); }
</style>
