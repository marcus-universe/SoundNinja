<template>
  <Teleport :to="overlayHost()">
    <div
      v-if="appStore.contextMenu.visible"
      ref="menuEl"
      class="context-menu"
      role="menu"
      :aria-label="menuLabel"
      tabindex="-1"
      data-menu-level
      :style="{ top: menuY + 'px', left: menuX + 'px' }"
      @click.stop
      @keydown="onMenuKey"
      @pointermove="onMenuPointerMove"
    >
      <p v-if="isMany" class="context-menu__count" aria-hidden="true">{{ menuLabel }}</p>
      <ul class="context-menu__list" role="none">
        <li
          v-if="isSound"
          class="context-menu__volume"
          role="none"
          @click.stop
          @mousedown.stop
        >
          <div class="context-menu__volume-head">
            <span class="context-menu__volume-label">{{ $t('contextMenu.volume') }}</span>
            <span class="context-menu__volume-pct">{{ volumePct }}%</span>
          </div>
          <input
            type="range"
            class="settings-slider"
            min="0"
            max="100"
            step="1"
            :value="volumePct"
            :aria-label="$t('contextMenu.volume')"
            @pointerdown="onVolumePointerDown"
            @input="onVolumeInput"
            @dblclick.prevent="resetVolume"
          >
        </li>
        <li v-if="isSound" role="none">
          <button
            type="button"
            class="context-menu__item"
            :class="{ 'context-menu__item--checked': loopState !== 'false' }"
            role="menuitemcheckbox"
            :aria-checked="loopState"
            tabindex="-1"
            @click="toggleSoundLoop"
          >
            <span class="context-menu__icon">
              <Icons icon="loop" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.loop') }}</span>
            <span v-if="loopState !== 'false'" class="context-menu__check" aria-hidden="true">
              <Icons :icon="CHECK_ICON[loopState]" custom-class="context-menu__icon-svg" />
            </span>
          </button>
        </li>
        <li v-if="isSound" class="context-menu__sep" role="separator" />
        <li v-if="isTab || isSound" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="openRename">
            <span class="context-menu__icon">
              <Icons icon="rename" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.rename') }}</span>
          </button>
        </li>
        <li v-if="isSeparator" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="openRenameGroup">
            <span class="context-menu__icon">
              <Icons icon="rename" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.renameGroup') }}</span>
          </button>
        </li>
        <li v-if="isSeparator" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="foldGroups([activeGroup.id], !activeGroup.collapsed)">
            <span class="context-menu__icon">
              <Icons icon="chevron" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ activeGroup?.collapsed ? $t('contextMenu.expandGroup') : $t('contextMenu.collapseGroup') }}</span>
          </button>
        </li>
        <li v-if="isTab || isSound || isSeparator" role="none">
          <button
            type="button"
            class="context-menu__item context-menu__item--danger"
            role="menuitem"
            tabindex="-1"
            @click="remove"
          >
            <span class="context-menu__icon">
              <Icons icon="delete" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{
              isSeparator ? $t('contextMenu.removeGroup') : $t('contextMenu.remove')
            }}</span>
          </button>
        </li>
        <li v-if="!isBoard" class="context-menu__sep" role="separator" />
        <li v-if="isSound" role="none">
          <button
            ref="moveToTabRowEl"
            type="button"
            class="context-menu__item"
            :class="{ 'context-menu__item--flyout-open': activeFlyout === 'tabs' }"
            role="menuitem"
            aria-haspopup="menu"
            :aria-expanded="activeFlyout === 'tabs'"
            tabindex="-1"
            @click="onFlyoutRowClick('tabs', $event)"
            @mouseenter="onFlyoutRowEnter('tabs')"
            @mouseleave="onFlyoutRowLeave"
          >
            <span class="context-menu__icon">
              <Icons icon="tab" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.moveToTab') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ flyoutChevron('tabs') }}</span>
          </button>
        </li>
        <li v-if="isSound" role="none">
          <button
            ref="tagsRowEl"
            type="button"
            class="context-menu__item"
            :class="{ 'context-menu__item--flyout-open': activeFlyout === 'tags' }"
            role="menuitem"
            aria-haspopup="menu"
            :aria-expanded="activeFlyout === 'tags'"
            tabindex="-1"
            @click="onFlyoutRowClick('tags', $event)"
            @mouseenter="onFlyoutRowEnter('tags')"
            @mouseleave="onFlyoutRowLeave"
          >
            <span class="context-menu__icon">
              <Icons icon="filter" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.tags') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ flyoutChevron('tags') }}</span>
          </button>
        </li>
        <li v-if="isSound && groupsAvailable" role="none">
          <button
            ref="groupsRowEl"
            type="button"
            class="context-menu__item"
            :class="{ 'context-menu__item--flyout-open': activeFlyout === 'groups' }"
            role="menuitem"
            aria-haspopup="menu"
            :aria-expanded="activeFlyout === 'groups'"
            tabindex="-1"
            @click="onFlyoutRowClick('groups', $event)"
            @mouseenter="onFlyoutRowEnter('groups')"
            @mouseleave="onFlyoutRowLeave"
          >
            <span class="context-menu__icon">
              <Icons icon="page-separator" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.moveToGroup') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ flyoutChevron('groups') }}</span>
          </button>
        </li>
        <li v-if="isBoard" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="addGroup">
            <span class="context-menu__icon">
              <Icons icon="page-separator" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.addGroup') }}</span>
          </button>
        </li>
        <li v-if="(isBoard || isSeparator) && groupsAvailable && tabGroups.length > 1" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="foldGroups(tabGroups.map((g) => g.id), anyGroupOpen)">
            <span class="context-menu__icon">
              <Icons icon="chevron" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ anyGroupOpen ? $t('contextMenu.collapseAllGroups') : $t('contextMenu.expandAllGroups') }}</span>
          </button>
        </li>
        <li v-if="canLineUp" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="lineUpButtons">
            <span class="context-menu__icon">
              <Icons icon="reset" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.lineUpButtons') }}</span>
          </button>
        </li>
        <li v-if="isOne" class="context-menu__sep" role="separator" />
        <li v-if="isOne" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="copySoundId">
            <span class="context-menu__icon">
              <Icons icon="rename" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.copyId') }}</span>
          </button>
        </li>
        <li v-if="isOne" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="assignHotkey">
            <span class="context-menu__icon">
              <Icons icon="settings" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.assignHotkey') }}</span>
          </button>
        </li>
        <li v-if="isOne && !isRemote" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="assignMidi">
            <span class="context-menu__icon">
              <Icons icon="midi" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.assignMidi') }}</span>
          </button>
        </li>
        <li v-if="isOne && canMoveSound" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="moveSound">
            <span class="context-menu__icon">
              <Icons icon="drag" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.move') }}</span>
          </button>
        </li>
        <li v-if="isOne" class="context-menu__sep" role="separator" />
        <li v-if="isOne && !isRemote" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="showInFolder">
            <span class="context-menu__icon">
              <Icons icon="folder" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.showInFolder') }}</span>
          </button>
        </li>
        <li v-if="isOne" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="copySoundPath">
            <span class="context-menu__icon">
              <Icons icon="rename" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.copyPath') }}</span>
          </button>
        </li>
        <li v-if="isOne && !isRemote" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="editInRecorder">
            <span class="context-menu__icon">
              <Icons icon="edit-audio" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.editInRecorder') }}</span>
          </button>
        </li>
        <li v-if="isOne && !isRemote" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="replaceAudio">
            <span class="context-menu__icon">
              <Icons icon="audio-file" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.replaceAudio') }}</span>
          </button>
        </li>
        <li v-if="isSound" class="context-menu__sep" role="separator" />

        <!-- Tab: how its buttons line up. The choices unfold in the menu itself. -->
        <li v-if="isTab" role="none">
          <button
            type="button"
            class="context-menu__item"
            role="menuitem"
            :aria-expanded="tabAlignOpen"
            tabindex="-1"
            @click="toggleTabAlign"
          >
            <span class="context-menu__icon">
              <Icons icon="tab" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.tabButtonAlign') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ tabAlignOpen ? '▲' : '▼' }}</span>
          </button>
        </li>
        <template v-if="tabAlignOpen && isTab">
          <li v-for="opt in alignOptions" :key="'tab-' + opt.value" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemradio"
              :aria-checked="currentTabAlign === opt.value"
              tabindex="-1"
              @click.stop="setTabAlign(opt.value)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="currentTabAlign === opt.value" icon="check" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ opt.label }}</span>
            </button>
          </li>
        </template>
        <li v-if="isTab" class="context-menu__sep" role="separator" />

        <!-- Group: width, alignment and colours, unfolding the same way. -->
        <li v-if="isSeparator" role="none">
          <button
            type="button"
            class="context-menu__item"
            role="menuitem"
            :aria-expanded="groupWidthOpen"
            tabindex="-1"
            @click="toggleGroupWidth"
          >
            <span class="context-menu__icon">
              <Icons icon="width" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.groupWidth') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ groupWidthOpen ? '▲' : '▼' }}</span>
          </button>
        </li>
        <template v-if="groupWidthOpen && isSeparator">
          <li v-for="opt in groupWidthOptions" :key="'w-' + String(opt.value)" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemradio"
              :aria-checked="currentGroupWidth === opt.value"
              tabindex="-1"
              @click.stop="setGroupWidth(opt.value)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="currentGroupWidth === opt.value" icon="check" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ opt.label }}</span>
            </button>
          </li>
        </template>
        <li v-if="isSeparator" role="none">
          <button
            type="button"
            class="context-menu__item"
            role="menuitem"
            :aria-expanded="groupAlignOpen"
            tabindex="-1"
            @click="toggleGroupAlign"
          >
            <span class="context-menu__icon">
              <Icons icon="tab" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.groupAlign') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ groupAlignOpen ? '▲' : '▼' }}</span>
          </button>
        </li>
        <template v-if="groupAlignOpen && isSeparator">
          <li v-for="opt in groupAlignOptions" :key="'g-' + String(opt.value)" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemradio"
              :aria-checked="currentGroupAlign === opt.value"
              tabindex="-1"
              @click.stop="setGroupAlign(opt.value)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="currentGroupAlign === opt.value" icon="check" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ opt.label }}</span>
            </button>
          </li>
        </template>
        <li v-if="isSeparator" class="context-menu__sep" role="separator" />

        <li v-if="isSeparator" role="none">
          <button
            type="button"
            class="context-menu__item context-menu__item--color"
            role="menuitem"
            :aria-expanded="groupColorsOpen"
            tabindex="-1"
            @click="toggleGroupColors"
          >
            <span class="context-menu__swatch" :style="{ background: activeGroup?.borderColor || 'var(--primary_color)' }" />
            <span class="context-menu__label">{{ $t('contextMenu.groupColors') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ groupColorsOpen ? '▲' : '▼' }}</span>
          </button>
        </li>
        <li v-if="groupColorsOpen && isSeparator" class="context-menu__color-panel" role="none" @click.stop>
          <div class="context-menu__hue" :title="$t('contextMenu.colorHueHint')">
            <div class="context-menu__hue-head">
              <span>{{ $t('contextMenu.colorHue') }}</span>
              <span>{{ groupHue }}°</span>
            </div>
            <HueSlider
              :model-value="groupHue"
              :hint="$t('contextMenu.colorHueHint')"
              :aria-label="$t('contextMenu.colorHue')"
              @drag-start="beginGroupHue"
              @update:model-value="onGroupHue"
              @drag-end="endGroupHue"
            />
          </div>
          <div class="context-menu__color-row">
            <span>{{ $t('contextMenu.groupBgColor') }}</span>
            <ColorField :model-value="activeGroup?.bgColor || groupFallback.bg" :label="$t('contextMenu.groupBgColor')" @update:model-value="onGroupBgColor" />
          </div>
          <div class="context-menu__color-row">
            <span>{{ $t('contextMenu.groupBorderColor') }}</span>
            <ColorField :model-value="activeGroup?.borderColor || groupFallback.border" :label="$t('contextMenu.groupBorderColor')" @update:model-value="onGroupBorderColor" />
          </div>
          <div class="context-menu__color-row">
            <span>{{ $t('contextMenu.groupNameColor') }}</span>
            <ColorField :model-value="activeGroup?.nameColor || groupFallback.name" :label="$t('contextMenu.groupNameColor')" @update:model-value="onGroupNameColor" />
          </div>
          <button type="button" class="context-menu__reset-colors" @click="resetGroupColors">
            {{ $t('contextMenu.resetColor') }}
          </button>
        </li>

        <li v-if="isTab || isSound" role="none">
          <button
            ref="colorsRowEl"
            type="button"
            class="context-menu__item context-menu__item--color"
            :class="{ 'context-menu__item--flyout-open': activeFlyout === 'colors' }"
            role="menuitem"
            :aria-expanded="activeFlyout === 'colors'"
            tabindex="-1"
            @click="onFlyoutRowClick('colors', $event)"
            @mouseenter="onFlyoutRowEnter('colors')"
            @mouseleave="onFlyoutRowLeave"
          >
            <span class="context-menu__swatch" :style="swatchStyle" />
            <span class="context-menu__label">{{ $t('contextMenu.colors') }}</span>
            <span class="context-menu__chevron" aria-hidden="true">{{ flyoutChevron('colors') }}</span>
          </button>
        </li>
        <li v-if="isSound && !isRemote" role="none">
          <button type="button" class="context-menu__item" role="menuitem" tabindex="-1" @click="openGifPicker">
            <span class="context-menu__icon">
              <Icons icon="gif" custom-class="context-menu__icon-svg" />
            </span>
            <span class="context-menu__label">{{ $t('contextMenu.gifBg') }}</span>
          </button>
        </li>
      </ul>
    </div>
    <!-- What a row of the menu leads to: a second menu, or the colour fields. -->
    <div
      v-if="appStore.contextMenu.visible && activeFlyout"
      ref="flyoutEl"
      class="context-menu__flyout"
      :class="{
        'context-menu__flyout--left': flyoutSide === 'left',
        'context-menu__flyout--ready': flyoutReady,
      }"
      :style="{ top: flyoutPos.y + 'px', left: flyoutPos.x + 'px' }"
      :role="activeFlyout === 'colors' ? 'group' : 'menu'"
      :aria-label="flyoutLabel"
      tabindex="-1"
      data-menu-level
      @click.stop
      @contextmenu.prevent.stop
      @keydown="onFlyoutKey"
      @pointermove="onMenuPointerMove"
      @mouseenter="onFlyoutEnter"
      @mouseleave="onFlyoutLeave"
    >
      <div class="context-menu__flyout-inner">
        <ul v-if="activeFlyout === 'tabs'" class="context-menu__list" role="none">
          <li v-for="tab in allTabs" :key="tab.name" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemcheckbox"
              :aria-checked="tabState(tab.name)"
              tabindex="-1"
              @click.stop="toggleSoundTab(tab.name)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="tabState(tab.name) !== 'false'" :icon="CHECK_ICON[tabState(tab.name)]" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ tab.name }}</span>
            </button>
          </li>
        </ul>
        <ul v-else-if="activeFlyout === 'groups'" class="context-menu__list" role="none">
          <li v-for="group in tabGroups" :key="group.id" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemradio"
              :aria-checked="soundGroupId === group.id"
              tabindex="-1"
              @click.stop="moveSoundToGroup({ id: group.id })"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="soundGroupId === group.id" icon="check" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ group.name?.trim() || $t('contextMenu.untitledGroup') }}</span>
            </button>
          </li>
          <li role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemradio"
              :aria-checked="soundGroupId === null"
              tabindex="-1"
              @click.stop="moveSoundToGroup(null)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="soundGroupId === null" icon="check" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ $t('contextMenu.noGroup') }}</span>
            </button>
          </li>
          <li class="context-menu__sep" role="separator" />
          <li role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitem"
              tabindex="-1"
              @click.stop="moveSoundToGroup({ id: newSeparatorId(), create: true })"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons icon="add" custom-class="context-menu__icon-svg" />
              </span>
              <span class="context-menu__label">{{ $t('contextMenu.newGroup') }}</span>
            </button>
          </li>
        </ul>
        <ul v-else-if="activeFlyout === 'tags'" class="context-menu__list" role="none">
          <li v-for="tag in projectTags" :key="tag.id" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitemcheckbox"
              :aria-checked="tagState(tag.id)"
              tabindex="-1"
              @click.stop="toggleSoundTag(tag.id)"
            >
              <span class="context-menu__check" aria-hidden="true">
                <Icons v-if="tagState(tag.id) !== 'false'" :icon="CHECK_ICON[tagState(tag.id)]" custom-class="context-menu__icon-svg" />
              </span>
              <span class="tag-swatch" :style="{ background: tag.color }" />
              <span class="context-menu__label">{{ tag.name }}</span>
            </button>
          </li>
          <li v-if="!projectTags.length" role="none">
            <button
              type="button"
              class="context-menu__item context-menu__tab-row"
              role="menuitem"
              tabindex="-1"
              @click.stop="openFilterForTags"
            >
              <span class="context-menu__label">{{ $t('contextMenu.manageTags') }}</span>
            </button>
          </li>
        </ul>
        <div v-else-if="activeFlyout === 'colors'" class="context-menu__color-panel" @click.stop>
          <ColorGroupPicker
            :model-value="currentOverride"
            :base-colors="baseColors"
            inline
            @preview="onOverridePreview"
            @change="onOverrideChange"
          />
        </div>
      </div>
    </div>
    <!-- Invisible, under the menu: a click anywhere else closes it. -->
    <div
      v-if="appStore.contextMenu.visible"
      class="context-menu__backdrop"
      @click="close"
      @contextmenu.prevent="close"
    />
  </Teleport>
</template>

<script setup>
import {
  parseOverride,
  resolveOpaqueColor,
  serializeOverride,
  overrideSwatch,
  resolveEffectiveColors,
  themeButtonColors,
  paintOverride,
} from '~/utils/colorOverride'
import { copyText } from '~/utils/clipboard'
import { leadHue, shiftColorRecord } from '~/utils/hue'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { pickOpenPath } from '~/utils/projects'
import { AUDIO_EXTENSIONS } from '~/utils/importReview'
import { overlayHost } from '~/utils/overlayHost'
import { invoke } from '@tauri-apps/api/core'
import { isRemote } from '~/utils/runtime'
import { requestStop } from '~/utils/boardCommands'
import { editSound } from '~/utils/soundEdit'
import { normalizeSortMode } from '~/utils/db'
import { groupMembership, newSeparatorId } from '~/utils/boardLayout'
import { keyboardUsedLast } from '~/utils/keyTarget'
import { onMenuKeydown, onMenuPointerMove, stopsOf } from '~/utils/menuNav'

const { t: $t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()

const tabAlignOpen = ref(false)
const groupAlignOpen = ref(false)
const groupWidthOpen = ref(false)
const groupColorsOpen = ref(false)
const menuEl = ref(null)
const menuSize = ref({ w: 220, h: 180 })

const activeFlyout = ref(null)
const flyoutEl = ref(null)
const moveToTabRowEl = ref(null)
const tagsRowEl = ref(null)
const groupsRowEl = ref(null)
const colorsRowEl = ref(null)
const flyoutPos = ref({ x: 0, y: 0 })
const flyoutSide = ref('right')
const flyoutReady = ref(false)

const FLYOUT_GAP = 4
const FLYOUT_PAD = 8
const FLYOUT_CLOSE_MS = 150
let flyoutCloseTimer = null
let ignoreRowLeaveUntil = 0

// What had the focus when the menu opened. It gets the focus back.
let origin = null
let openedByKeyboard = false
// Set when a key opened a flyout that is not laid out yet.
let focusFlyoutWhenReady = false

const menuType = computed(() => appStore.contextMenu.type)
const isTab = computed(() => menuType.value === 'tab')
const isSound = computed(() => menuType.value === 'sound')
/** The sounds the menu changes. More than one when it was opened on a selection. */
const targets = computed(() => (isSound.value ? projectStore.soundsAt(appStore.contextMenu.targetPaths) : []))
const targetPaths = computed(() => targets.value.map((f) => f.path))
const isMany = computed(() => targets.value.length > 1)
/** What only makes sense for a single sound (its ID, its file, a hotkey) is left out for a selection. */
const isOne = computed(() => isSound.value && !isMany.value)
const isSeparator = computed(() => menuType.value === 'separator')
const isBoard = computed(() => menuType.value === 'board')

/** The menu is named after what it is for: the sound, tab or group, or the tab under the board. */
const menuLabel = computed(() => {
  const { type, targetName, targetIndex } = appStore.contextMenu
  if (isMany.value) return $t('bulk.selected', { count: targets.value.length })
  if (type === 'sound') return projectStore.configFile.files[targetIndex]?.name ?? targetName
  if (type === 'separator') return activeGroup.value?.name || $t('contextMenu.groupColors')
  if (type === 'board') return appStore.currentTab
  return targetName
})

const flyoutLabel = computed(() => {
  if (activeFlyout.value === 'tabs') return $t('contextMenu.moveToTab')
  if (activeFlyout.value === 'tags') return $t('contextMenu.tags')
  if (activeFlyout.value === 'groups') return $t('contextMenu.moveToGroup')
  return $t('contextMenu.colors')
})

const allTabs = computed(() => projectStore.configFile.tabList)

/** Whether something holds for all, some or none of the menu's sounds, as `aria-checked` says it. */
function checkState(test) {
  const n = targets.value.filter(test).length
  if (!n) return 'false'
  return n === targets.value.length ? 'true' : 'mixed'
}
const CHECK_ICON = { true: 'check', mixed: 'mixed' }
const tabState = (name) => checkState((f) => f.tabs.includes(name))
const tagState = (id) => checkState((f) => f.tagIds?.includes(id))

const projectTags = computed(() => projectStore.configFile.tags ?? [])

// Groups exist only where the sounds keep their own order (sort mode "user").
const groupsAvailable = computed(() => normalizeSortMode(projectStore.configFile.settings?.sortMode) === 'user')
const tabGroups = computed(() => (projectStore.configFile.separators ?? [])
  .filter((s) => s.tab === appStore.currentTab)
  .slice()
  .sort((a, b) => a.position - b.position))
/** The group the menu's sounds are in on this tab, or null. Undefined when they are not all in the same. */
const soundGroupId = computed(() => {
  if (!targets.value.length) return undefined
  const { groups } = projectStore.captureBoardLayout(appStore.currentTab)
  const ids = new Set(targetPaths.value.map((p) => groups.find((g) => g.paths.includes(p))?.id ?? null))
  return ids.size === 1 ? [...ids][0] : undefined
})

function moveSoundToGroup(target) {
  const paths = targetPaths.value
  close()
  projectStore.moveSoundsToGroup(appStore.currentTab, paths, target)
}

const activeGroup = computed(() => {
  if (appStore.contextMenu.type !== 'separator') return null
  return (projectStore.configFile.separators ?? []).find((s) => s.id === appStore.contextMenu.targetName) ?? null
})

const alignOptions = computed(() => [
  { value: 'left', label: $t('contextMenu.alignLeft') },
  { value: 'center', label: $t('contextMenu.alignCenter') },
  { value: 'right', label: $t('contextMenu.alignRight') },
])

const groupAlignOptions = computed(() => [
  { value: undefined, label: $t('contextMenu.alignInherit') },
  ...alignOptions.value,
])

const currentTabAlign = computed(() => {
  const tab = projectStore.configFile.tabList.find((t) => t.name === appStore.contextMenu.targetName)
  return tab?.buttonAlign ?? 'left'
})

const currentGroupAlign = computed(() => activeGroup.value?.buttonAlign)

/** null: no width of its own, the group takes the space it lands in. */
const groupWidthOptions = computed(() => [
  { value: null, label: $t('contextMenu.widthAuto') },
  { value: 3, label: '1/4' },
  { value: 4, label: '1/3' },
  { value: 6, label: '1/2' },
  { value: 8, label: '2/3' },
  { value: 9, label: '3/4' },
  { value: 12, label: $t('contextMenu.widthFull') },
])
const currentGroupWidth = computed(() => activeGroup.value?.width ?? null)
const anyGroupOpen = computed(() => tabGroups.value.some((g) => !g.collapsed))

function foldGroups(ids, collapsed) {
  close()
  projectStore.setGroupsCollapsed(ids, collapsed)
}

/** Buttons placed by hand, or a height, in the group or anywhere on the tab. */
const canLineUp = computed(() => {
  if (isRemote || !(isBoard.value || isSeparator.value)) return false
  const config = projectStore.configFile
  if (!config.settings?.freePlacement) return false
  const tab = appStore.currentTab
  const id = isSeparator.value ? activeGroup.value?.id : null
  if (tabGroups.value.some((g) => g.height != null && (!id || g.id === id))) return true
  const members = groupMembership(config, tab)
  return config.files.some((f) => f.tabSpots?.[tab] && (!id || members.get(f.path) === id))
})

function lineUpButtons() {
  const id = isSeparator.value ? activeGroup.value?.id : null
  close()
  projectStore.resetPlacement(appStore.currentTab, id)
}

const volumePct = computed(() => {
  const sound = projectStore.configFile.files[appStore.contextMenu.targetIndex]
  return Math.round((sound?.volume ?? 1) * 100)
})

const loopState = computed(() => checkState((f) => f.looping))

let volumeHistoryPushed = false

function onVolumePointerDown() {
  volumeHistoryPushed = false
}

function applySoundVolume(pct) {
  const volume = Math.min(1, Math.max(0, pct / 100))
  projectStore.setSoundVolume(targetPaths.value, volume, { history: !volumeHistoryPushed })
  volumeHistoryPushed = true
  for (const sound of targets.value) {
    if (sound.active) invoke('set_sound_volume', { soundPath: sound.path, volume }).catch(() => {})
  }
}

function onVolumeInput(e) {
  applySoundVolume(Number(e.target.value))
}

function resetVolume() {
  volumeHistoryPushed = false
  applySoundVolume(100)
}

function toggleSoundLoop() {
  const next = loopState.value !== 'true'
  projectStore.setSoundLoop(targetPaths.value, next)
  for (const sound of targets.value) {
    if (sound.active) invoke('set_playing_loop', { looping: next, soundPath: sound.path }).catch(() => {})
  }
}

function flyoutAnchor(kind) {
  if (kind === 'tabs') return moveToTabRowEl.value
  if (kind === 'tags') return tagsRowEl.value
  if (kind === 'groups') return groupsRowEl.value
  return colorsRowEl.value
}

function flyoutChevron(kind) {
  return flyoutSide.value === 'left' && activeFlyout.value === kind ? '‹' : '›'
}

function clearFlyoutClose() {
  if (flyoutCloseTimer != null) {
    clearTimeout(flyoutCloseTimer)
    flyoutCloseTimer = null
  }
}

function closeFlyout() {
  clearFlyoutClose()
  focusFlyoutWhenReady = false
  activeFlyout.value = null
  flyoutReady.value = false
}

function scheduleFlyoutClose() {
  clearFlyoutClose()
  flyoutCloseTimer = setTimeout(closeFlyout, FLYOUT_CLOSE_MS)
}

function focusFlyout() {
  const flyout = flyoutEl.value
  if (!flyout) return
  const first = stopsOf(flyout)[0] ?? flyout
  first.focus({ preventScroll: true })
}

function onFlyoutRowClick(kind, e) {
  openFlyout(kind, true)
  // A click without a pointer is Enter, Space or Arrow Right: the keyboard
  // goes into what it opened. The mouse keeps the focus on the row.
  if (e.detail !== 0) return
  if (flyoutReady.value) focusFlyout()
  else focusFlyoutWhenReady = true
}

const menuKeys = { back: close, leave: close, beforeMove: closeFlyout }
const flyoutKeys = { back: closeFlyout, leave: close, submenu: true }

function onMenuKey(e) {
  onMenuKeydown(e, menuKeys)
}

function onFlyoutKey(e) {
  onMenuKeydown(e, flyoutKeys)
}

function openFlyout(kind, fromClick = false) {
  clearFlyoutClose()
  if (fromClick) ignoreRowLeaveUntil = Date.now() + 400
  if (activeFlyout.value !== kind) {
    flyoutReady.value = false
    activeFlyout.value = kind
  }
}

function onFlyoutRowEnter(kind) {
  openFlyout(kind)
}

function onFlyoutRowLeave() {
  if (Date.now() < ignoreRowLeaveUntil) return
  if (activeFlyout.value === 'colors') return
  scheduleFlyoutClose()
}

function onFlyoutEnter() {
  clearFlyoutClose()
}

function onFlyoutLeave() {
  if (activeFlyout.value === 'colors') return
  scheduleFlyoutClose()
}

function applyFlyoutPosition() {
  const flyout = flyoutEl.value
  const menu = menuEl.value
  const row = flyoutAnchor(activeFlyout.value)
  if (!flyout || !menu || !row || typeof window === 'undefined') return false

  const menuRect = menu.getBoundingClientRect()
  const rowRect = row.getBoundingClientRect()
  const flyoutWidth = flyout.offsetWidth
  const flyoutHeight = flyout.offsetHeight
  if (!flyoutWidth || !flyoutHeight) return false

  let left = menuRect.right + FLYOUT_GAP
  let side = 'right'
  if (left + flyoutWidth > window.innerWidth - FLYOUT_PAD) {
    left = Math.max(4, menuRect.left - flyoutWidth - FLYOUT_GAP)
    side = 'left'
  }

  let top = rowRect.top
  top = Math.min(top, window.innerHeight - flyoutHeight - FLYOUT_PAD)
  top = Math.max(4, top)

  flyoutPos.value = { x: left, y: top }
  flyoutSide.value = side
  flyoutReady.value = true
  if (focusFlyoutWhenReady) {
    focusFlyoutWhenReady = false
    // Hidden until it is placed, and what is hidden cannot take the focus.
    nextTick(focusFlyout)
  }
  return true
}

async function positionFlyout() {
  await nextTick()
  if (applyFlyoutPosition()) return
  requestAnimationFrame(() => applyFlyoutPosition())
}

function toggleSoundTag(tagId) {
  projectStore.toggleSoundTag(targetPaths.value, tagId)
}

function openFilterForTags() {
  close()
  appStore.openTagEditor()
}

function toggleTabAlign() {
  tabAlignOpen.value = !tabAlignOpen.value
}

function toggleGroupWidth() {
  groupWidthOpen.value = !groupWidthOpen.value
}

function setGroupWidth(width) {
  projectStore.updateSeparator(appStore.contextMenu.targetName, { width })
}

function toggleGroupAlign() {
  groupAlignOpen.value = !groupAlignOpen.value
}

function toggleGroupColors() {
  groupColorsOpen.value = !groupColorsOpen.value
}

function setTabAlign(align) {
  projectStore.setTabButtonAlign(appStore.contextMenu.targetName, align)
}

function setGroupAlign(align) {
  const id = appStore.contextMenu.targetName
  projectStore.updateSeparator(id, { buttonAlign: align })
}

const groupFallback = computed(() => {
  const btn = themeButtonColors()
  const text = getComputedStyle(document.documentElement).getPropertyValue('--color-text')
  return { bg: btn.bg, border: btn.border, name: resolveOpaqueColor(text || btn.text) }
})

const groupEffective = computed(() => ({
  bg: activeGroup.value?.bgColor || groupFallback.value.bg,
  border: activeGroup.value?.borderColor || groupFallback.value.border,
  name: activeGroup.value?.nameColor || groupFallback.value.name,
}))

const groupHueDragging = ref(false)
const groupHueDragValue = ref(0)
const groupHue = computed(() =>
  groupHueDragging.value
    ? groupHueDragValue.value
    : leadHue([groupEffective.value.border, groupEffective.value.bg, groupEffective.value.name]),
)

let groupHueSnap = null
let groupHueSnapHue = 0

function beginGroupHue() {
  groupHueSnap = { ...groupEffective.value }
  groupHueSnapHue = leadHue([groupHueSnap.border, groupHueSnap.bg, groupHueSnap.name])
  groupHueDragValue.value = groupHueSnapHue
  groupHueDragging.value = true
}

function endGroupHue() {
  groupHueSnap = null
  groupHueDragging.value = false
}

function onGroupHue(next) {
  if (!groupHueSnap) beginGroupHue()
  groupHueDragging.value = true
  groupHueDragValue.value = next
  const shifted = shiftColorRecord(groupHueSnap, next - groupHueSnapHue)
  projectStore.updateSeparator(appStore.contextMenu.targetName, {
    bgColor: shifted.bg,
    borderColor: shifted.border,
    nameColor: shifted.name,
  })
}

function onGroupBgColor(hex) {
  const id = appStore.contextMenu.targetName
  projectStore.updateSeparator(id, { bgColor: hex })
}

function onGroupBorderColor(hex) {
  const id = appStore.contextMenu.targetName
  projectStore.updateSeparator(id, { borderColor: hex })
}

function onGroupNameColor(hex) {
  const id = appStore.contextMenu.targetName
  projectStore.updateSeparator(id, { nameColor: hex })
}

function resetGroupColors() {
  const id = appStore.contextMenu.targetName
  projectStore.updateSeparator(id, { borderColor: undefined, nameColor: undefined, bgColor: undefined })
}

/** An empty group at the end of the tab (the board's menu). */
function addGroup() {
  const tab = appStore.currentTab
  close()
  const seps = (projectStore.configFile.separators ?? []).filter((s) => s.tab === tab)
  const sounds = projectStore.configFile.files.filter((f) => f.tabs.includes(tab))
  let max = -1
  for (const s of seps) {
    if (Number.isFinite(s.position)) max = Math.max(max, s.position)
  }
  for (const f of sounds) {
    const order = tab === 'All' ? (f.index ?? 0) : (f.tabIndexes?.[tab] ?? 0)
    if (Number.isFinite(order)) max = Math.max(max, order)
  }
  projectStore.addSeparator(tab, max + 1)
}

function toggleSoundTab(tabName) {
  projectStore.toggleSoundTab(targetPaths.value, tabName)
}

async function measureMenu() {
  await nextTick()
  const el = menuEl.value
  if (!el || typeof window === 'undefined') return
  const rect = el.getBoundingClientRect()
  menuSize.value = { w: rect.width || 220, h: rect.height || 180 }
}

watch(
  () => [
    appStore.contextMenu.visible,
    appStore.contextMenu.x,
    appStore.contextMenu.y,
    tabAlignOpen.value,
    groupAlignOpen.value,
    groupWidthOpen.value,
    groupColorsOpen.value,
  ],
  ([visible]) => {
    if (visible) {
      volumeHistoryPushed = false
      measureMenu()
    }
  },
  { flush: 'post' },
)

watch(activeFlyout, (kind) => {
  if (kind) positionFlyout()
}, { flush: 'post' })

// A flyout that closes under the focus hands it to the row it hung from.
// Checked the moment it closes, while its entries are still on the page.
watch(activeFlyout, (kind, before) => {
  if (!before || !flyoutEl.value?.contains(document.activeElement)) return
  const row = flyoutAnchor(before) ?? menuEl.value
  row?.focus({ preventScroll: true })
}, { flush: 'sync' })

// On opening, the focus goes into the menu: on its first entry when a key
// opened it, on the menu itself after a click, where no entry should look
// chosen yet. On closing it goes back where it was, at once, so that a dialog
// an entry opens finds it there and returns it there in turn.
watch(() => appStore.contextMenu.visible, (visible) => {
  if (visible) {
    const active = document.activeElement
    origin = active instanceof HTMLElement && active !== document.body ? active : null
    openedByKeyboard = keyboardUsedLast()
    return
  }
  const back = origin
  origin = null
  if (back?.isConnected) back.focus({ preventScroll: true })
}, { flush: 'sync' })

watch(
  () => [
    appStore.contextMenu.visible,
    appStore.contextMenu.x,
    appStore.contextMenu.y,
    appStore.contextMenu.type,
    appStore.contextMenu.targetName,
    appStore.contextMenu.targetIndex,
  ],
  ([visible]) => {
    const menu = menuEl.value
    if (!visible || !menu) return
    const first = openedByKeyboard ? menu.querySelector('.context-menu__item') : null
    ;(first ?? menu).focus({ preventScroll: true })
  },
  { flush: 'post' },
)

watch(
  () => [
    appStore.contextMenu.x,
    appStore.contextMenu.y,
    appStore.contextMenu.type,
    appStore.contextMenu.targetName,
    appStore.contextMenu.targetIndex,
  ],
  () => {
    if (appStore.contextMenu.visible) closeFlyout()
  },
)

const menuX = computed(() => {
  const x = appStore.contextMenu.x
  if (typeof window === 'undefined') return x
  return Math.min(x, Math.max(4, window.innerWidth - menuSize.value.w - 8))
})
const menuY = computed(() => {
  const y = appStore.contextMenu.y
  if (typeof window === 'undefined') return y
  return Math.min(y, Math.max(4, window.innerHeight - menuSize.value.h - 8))
})

const rawColor = computed(() => {
  const { type, targetName, targetIndex } = appStore.contextMenu
  if (type === 'tab') {
    const tab = projectStore.configFile.tabList.find((t) => t.name === targetName)
    return tab?.color ?? ''
  }
  if (type === 'sound') {
    return projectStore.configFile.files[targetIndex]?.color ?? ''
  }
  return ''
})

const currentOverride = computed(() => parseOverride(rawColor.value))

const baseColors = computed(() => {
  void appStore.contextMenu.visible
  void appStore.contextMenu.type
  void appStore.contextMenu.targetName
  void appStore.contextMenu.targetIndex
  void rawColor.value
  const s = projectStore.configFile?.settings
  void s?.theme
  void s?.btnBg
  void s?.tabBg
  void s?.primaryColor

  const { type, targetName, targetIndex } = appStore.contextMenu
  let el = null
  if (typeof document !== 'undefined') {
    if (type === 'tab' && targetName) {
      el = document.querySelector(`.tab[data-tab-name="${CSS.escape(targetName)}"]`)
    } else if (type === 'sound' && targetIndex != null) {
      const path = projectStore.configFile.files[targetIndex]?.path
      if (path) {
        el = document.querySelector(`[data-sound-path="${CSS.escape(path)}"]`)
      }
    }
  }
  const kind = type === 'tab' ? 'tab' : 'button'
  return resolveEffectiveColors(currentOverride.value, kind, el)
})

const swatchStyle = computed(() => ({
  background: overrideSwatch(currentOverride.value, baseColors.value.border),
}))

function onOverridePreview(override) {
  const { type, targetName } = appStore.contextMenu
  if (type === 'tab') {
    paintOverride(document.querySelector(`.tab[data-tab-name="${CSS.escape(targetName)}"]`), override, 'tab')
    return
  }
  for (const path of targetPaths.value) {
    paintOverride(document.querySelector(`[data-sound-path="${CSS.escape(path)}"]`), override, 'button')
  }
}

function onOverrideChange(override) {
  const serialized = serializeOverride(override)
  const { type, targetName } = appStore.contextMenu
  if (type === 'tab') {
    projectStore.setTabColor(targetName, serialized)
  } else if (type === 'sound') {
    projectStore.setSoundColorMany(targetPaths.value, serialized)
  }
}

function openRename() {
  const { type } = appStore.contextMenu
  const many = isMany.value
  appStore.closeContextMenu()
  resetPanels()
  if (type === 'tab') {
    appStore.setPopupActive({ active: true, type: 'renameTab' })
  } else if (many) {
    appStore.setPopupActive({ active: true, type: 'renameSounds' })
  } else if (type === 'sound') {
    appStore.setPopupActive({ active: true, type: 'renameSound' })
  }
}

function openRenameGroup() {
  // targetName stays as group id (closeContextMenu only hides the menu).
  appStore.closeContextMenu()
  resetPanels()
  appStore.setPopupActive({ active: true, type: 'renameGroup' })
}

function remove() {
  const { type, targetName } = appStore.contextMenu
  const paths = targetPaths.value
  appStore.closeContextMenu()
  resetPanels()
  if (type === 'tab') {
    projectStore.removeTab(targetName)
    if (appStore.currentTab === targetName) {
      appStore.setCurrentTab('All')
    }
  } else if (type === 'sound') {
    projectStore.removeSoundsMany(paths)
  } else if (type === 'separator') {
    projectStore.removeSeparator(targetName)
  }
}

function resetPanels() {
  closeFlyout()
  tabAlignOpen.value = false
  groupAlignOpen.value = false
  groupWidthOpen.value = false
  groupColorsOpen.value = false
}

function close() {
  appStore.closeContextMenu()
  resetPanels()
}

function currentSound() {
  const { targetIndex } = appStore.contextMenu
  return projectStore.configFile.files[targetIndex] ?? null
}

async function copySoundId() {
  const sound = currentSound()
  close()
  if (sound?.id) await copyText(sound.id)
}

async function showInFolder() {
  const sound = currentSound()
  close()
  if (!sound?.path) return
  try {
    await revealItemInDir(sound.path)
  } catch {
    appStore.setErrorActive($t('contextMenu.showInFolderFailed'))
  }
}

async function copySoundPath() {
  const sound = currentSound()
  close()
  if (sound?.path) await copyText(sound.path)
}

async function editInRecorder() {
  const sound = currentSound()
  close()
  if (!sound) return
  // Without its file there is nothing to edit: offer to find it, as a click on the button does.
  if (projectStore.missingPaths.includes(sound.path)) {
    appStore.setRelinkActive(true)
    return
  }
  try {
    await editSound({ soundId: sound.id, session: projectStore._sessionId, name: sound.name, path: sound.path })
  } catch (e) {
    console.error('Failed to open a sound in the Record Editor', e)
    appStore.setErrorActive($t('contextMenu.editInRecorderFailed'))
  }
}

async function replaceAudio() {
  const { targetIndex } = appStore.contextMenu
  const sound = currentSound()
  close()
  if (!sound || typeof targetIndex !== 'number' || targetIndex < 0) return
  try {
    const selected = await openDialog({
      multiple: false,
      title: $t('native.replaceAudio'),
      filters: [{ name: $t('common.audioFiles'), extensions: [...AUDIO_EXTENSIONS] }],
    })
    const nextPath = pickOpenPath(selected)
    if (!nextPath || nextPath === sound.path) return
    requestStop(sound.id)
    if (!projectStore.replaceSoundPath(targetIndex, nextPath)) {
      appStore.setErrorActive($t('contextMenu.replaceAudioDuplicate'))
      return
    }
  } catch {
    appStore.setErrorActive($t('contextMenu.replaceAudioFailed'))
  }
}

/** Sounds can be moved by hand only in the board's own order. */
const canMoveSound = computed(() => {
  const settings = projectStore.configFile?.settings
  return settings?.allowReorder !== false && normalizeSortMode(settings?.sortMode) === 'user'
})

/** Picks the sound up to be moved with the arrow keys (see SoundContainer). */
function moveSound() {
  const sound = currentSound()
  close()
  if (sound?.path) appStore.startSoundMove(sound.path)
}

function assignHotkey() {
  const sound = currentSound()
  close()
  if (!sound?.id) return
  appStore.pendingHotkeySoundId = sound.id
  appStore.openSettingsTab('soundHotkeys')
}

/** Opens the MIDI settings, which then listen for the key or pad to use. */
function assignMidi() {
  const sound = currentSound()
  close()
  if (!sound?.id) return
  appStore.pendingMidiSoundId = sound.id
  appStore.openSettingsTab('midi')
}

function openGifPicker() {
  const paths = targetPaths.value
  close()
  if (paths.length) appStore.openGifPicker(paths)
}

onMounted(() => {
  // Escape closes the menu and stops there: a dialog the menu was opened in
  // stays open. The menu handles the key itself while it has the focus; this
  // is for a focus that is somewhere else.
  const handler = (e) => {
    if (e.key !== 'Escape' || !appStore.contextMenu.visible) return
    e.preventDefault()
    close()
  }
  window.addEventListener('keydown', handler)
  onUnmounted(() => {
    window.removeEventListener('keydown', handler)
    clearFlyoutClose()
  })
})
</script>
