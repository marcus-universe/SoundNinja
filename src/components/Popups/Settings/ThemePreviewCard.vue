<!--
  One theme to pick: a small board in the theme's own colors and its name in
  the theme's font. A real radio button lies over the whole card, unseen.
  The check mark tells the chosen card apart without relying on color.
-->
<template>
  <label class="theme-card">
    <input
      type="radio"
      class="theme-card__radio"
      :name="name"
      :value="card.id"
      :checked="checked"
      @change="onPick"
    >
    <span class="theme-card__board" :style="colors" aria-hidden="true">
      <span class="theme-card__side"><i /><i /><i /></span>
      <span class="theme-card__main">
        <span class="theme-card__tabs"><i class="is-active" /><i /><i /></span>
        <span class="theme-card__buttons"><b v-for="word in WORDS" :key="word">{{ word }}</b></span>
      </span>
    </span>
    <span class="theme-card__foot">
      <span class="theme-card__name" :style="{ fontFamily: card.font }">{{ card.label }}</span>
      <span v-if="card.light" class="visually-hidden">{{ $t('settings.appearance.themeShadeLight') }}</span>
      <Icons v-if="card.light" icon="sun" custom-class="theme-card__sun" aria-hidden="true" />
    </span>
    <span class="theme-card__check" aria-hidden="true"><Icons icon="check" /></span>
  </label>
</template>

<script setup lang="ts">
import type { ThemeCard } from '~/utils/themeCards'

const props = defineProps<{
  card: ThemeCard
  /** Name of the radio group. */
  name: string
  checked: boolean
}>()
const emit = defineEmits<{ pick: [id: string] }>()

/** The arrow keys pick the next card too, which may be cut off by the edge. */
function onPick(e: Event) {
  emit('pick', props.card.id)
  ;(e.target as HTMLElement).closest('.theme-card')?.scrollIntoView({ block: 'nearest' })
}

/** Shows the letters of the font rather than saying anything. */
const WORDS = ['Boom', 'Rimshot', 'Drums', 'Airhorn'] as const

const colors = computed(() => {
  const { tokens, buttonFont } = props.card
  return {
    '--tc-bg': tokens.bg,
    '--tc-side': tokens.bg2,
    '--tc-accent': tokens.primaryColor,
    '--tc-tab': tokens.tabBg,
    '--tc-tab-active': tokens.tabBgHover,
    '--tc-tab-border': tokens.tabBorder,
    '--tc-btn': tokens.btnBg,
    '--tc-text': tokens.btnText,
    '--tc-border': tokens.btnBorder,
    'fontFamily': buttonFont,
  }
})
</script>
