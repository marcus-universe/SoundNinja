<!--
  Picks a theme by its looks: a card for each, under the heading of its
  family, all of them or only the dark or the light ones.
-->
<template>
  <div class="theme-picker">
    <div class="theme-picker__bar">
      <fieldset class="theme-picker__shades">
        <legend class="visually-hidden">{{ $t('settings.appearance.themeShade') }}</legend>
        <label v-for="option in SHADES" :key="option.value" class="theme-picker__shade">
          <input v-model="shade" type="radio" class="visually-hidden" :name="`${uid}-shade`" :value="option.value">
          <span>{{ $t(option.label) }}</span>
        </label>
      </fieldset>
      <!-- What else there is to do with themes. -->
      <slot />
    </div>

    <div role="radiogroup" :aria-labelledby="labelledby">
      <div
        v-for="section in shown"
        :key="section.id"
        role="group"
        class="theme-picker__family"
        :aria-labelledby="`${uid}-${section.id}`"
      >
        <p :id="`${uid}-${section.id}`" class="theme-picker__title">{{ titles[section.id] }}</p>
        <div class="theme-picker__cards">
          <ThemePreviewCard
            v-for="card in section.cards"
            :key="card.id"
            :card="card"
            :name="`${uid}-theme`"
            :checked="card.id === modelValue"
            @pick="(id) => $emit('update:modelValue', id)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ThemePreviewCard from '~/components/Popups/Settings/ThemePreviewCard.vue'
import { BUILT_IN_SECTIONS, filterSections, type ThemeCard, type ThemeCardSection, type ThemeShade } from '~/utils/themeCards'

const props = withDefaults(defineProps<{
  modelValue: string
  /** The user's theme files and custom CSS. */
  own?: ThemeCard[]
  /** Id of the text that names the choice. */
  labelledby?: string
}>(), {
  own: () => [],
  labelledby: undefined,
})
defineEmits<{ 'update:modelValue': [id: string] }>()

const { t } = useI18n()
const uid = useId()
const shade = ref<ThemeShade>('all')

const SHADES = [
  { value: 'all', label: 'settings.appearance.themeShadeAll' },
  { value: 'dark', label: 'settings.appearance.themeShadeDark' },
  { value: 'light', label: 'settings.appearance.themeShadeLight' },
] as const satisfies readonly { value: ThemeShade; label: string }[]

const shown = computed(() => filterSections([...BUILT_IN_SECTIONS, { id: 'own', cards: props.own }], shade.value))

const titles = computed<Record<ThemeCardSection['id'], string>>(() => ({
  'soundninja': 'Sound Ninja',
  'catppuccin': 'Catppuccin',
  'rose-pine': 'Rosé Pine',
  'tokyo-night': 'Tokyo Night',
  'neon': t('settings.appearance.themesNeon'),
  'classic': t('settings.appearance.themesClassic'),
  'own': t('settings.appearance.themesOwn'),
}))
</script>
