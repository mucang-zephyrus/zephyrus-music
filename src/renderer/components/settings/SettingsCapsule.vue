<template>
  <button
    type="button"
    :role="role"
    :aria-checked="modelValue"
    class="settings-capsule"
    @click="$emit('update:modelValue', !modelValue)"
  >
    <span class="capsule-track" aria-hidden="true"><span class="capsule-thumb" /></span>
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ modelValue: boolean; role?: 'switch' | 'radio' }>(), { role: 'switch' });
defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>

<style scoped>
.settings-capsule {
  display: inline-grid;
  flex: 0 0 auto;
  width: 48px;
  min-height: 44px;
  place-items: center;
  padding: 0;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 999px;
  cursor: pointer;
}
.capsule-track {
  display: flex;
  align-items: center;
  width: 44px;
  height: 24px;
  padding-inline: 3px;
  border-radius: inherit;
  background: color-mix(in srgb, currentColor 20%, transparent);
  transition: background-color 150ms ease;
}
.capsule-thumb {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 3px #0005;
  transition: transform 150ms ease;
}
.settings-capsule[aria-checked='true'] .capsule-track {
  background: var(--accent-color, var(--primary-color, #6473be));
}
.settings-capsule[aria-checked='true'] .capsule-thumb {
  transform: translateX(20px);
}
.settings-capsule[aria-checked='true']:dir(rtl) .capsule-thumb {
  transform: translateX(-20px);
}
.settings-capsule:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
.settings-capsule:disabled {
  opacity: 0.45;
  cursor: default;
}
@media (prefers-reduced-motion: reduce) {
  .capsule-track,
  .capsule-thumb {
    transition: none;
  }
}
</style>
