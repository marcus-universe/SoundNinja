<script setup lang="ts">
export interface ChoiceOption {
  value: string
  label: string
  icon?: string
}

withDefaults(
  defineProps<{
    options: ChoiceOption[]
    legend: string
    /** lg: big icon cards in three columns. sm: compact chips that wrap. */
    size?: 'lg' | 'sm'
    /** Keep the legend for screen readers only. */
    legendHidden?: boolean
  }>(),
  { size: 'sm', legendHidden: false },
)

const model = defineModel<string>({ required: true })
const name = useId()
</script>

<template>
  <!-- Native radios: arrow keys, one tab stop and form semantics for free. -->
  <fieldset class="choice-group" :data-size="size">
    <legend class="choice-legend" :class="{ 'sr-only': legendHidden }">
      {{ legend }}
    </legend>
    <div class="choice-grid">
      <label v-for="option in options" :key="option.value" class="choice">
        <input
          v-model="model"
          type="radio"
          class="sr-only"
          :name="name"
          :value="option.value"
        />
        <Icon
          v-if="option.icon"
          :name="option.icon"
          class="choice-icon"
          aria-hidden="true"
        />
        <span class="choice-label">{{ option.label }}</span>
        <Icon
          name="ri:checkbox-circle-fill"
          class="choice-check"
          aria-hidden="true"
        />
      </label>
    </div>
  </fieldset>
</template>
