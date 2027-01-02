<!--
  The Record Editor: record or open a sound of the board, edit on the
  waveform, set clips aside, and bring them to the board or into files. Runs in a window of its own; the main
  window puts the clips on the board (`useRecordEditorBridge`).
-->
<template>
  <section class="recorder" :class="{ 'is-full': full }">
    <h2 v-if="appSettings.hideTitlebar && !full" class="recorder__title">{{ $t('recordEditor.title') }}</h2>

    <SettingsAudio v-show="!full" compact />

    <div class="recorder__body">
      <BoardSound
        v-if="board.sound.value"
        :name="board.sound.value.name"
        :disabled="!editable || !board.changed.value"
        @replace="replaceSound"
      />

      <TransportBar
        :recorder="recorder"
        :player="player"
        :duration="session.duration.value"
        :busy="busy"
        :playable="playable"
        @record="toggleRecord"
      >
        <QuickInfo :text="full ? $t('recordEditor.leaveFullView') : $t('recordEditor.fullView')" below>
          <button class="rec-btn rec-btn--icon" type="button" :aria-pressed="full" @click="setFull(!full)">
            <Icons :icon="full ? 'fullscreen-exit' : 'fullscreen'" />
          </button>
        </QuickInfo>
      </TransportBar>

      <p v-if="recorder.notes.value.length" class="rec-warning rec-notes" role="alert">{{ recorder.notes.value.join('\n') }}</p>

      <div class="rec-tools">
        <div class="rec-tools__group" role="group" :aria-label="$t('recordEditor.history')">
          <QuickInfo :text="$t('recordEditor.undo')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable || !session.info.value?.can_undo" @click="change('undo_session')">
              <Icons icon="undo" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.redo')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable || !session.info.value?.can_redo" @click="change('redo_session')">
              <Icons icon="redo" />
            </button>
          </QuickInfo>
        </div>
        <div class="rec-tools__group" role="group" :aria-label="$t('recordEditor.view')">
          <QuickInfo :text="$t('recordEditor.zoomOut')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!session.id.value || wave?.whole" @click="wave?.zoomBy(1 / ZOOM)">
              <Icons icon="zoom-out" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.zoomIn')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!session.id.value" @click="wave?.zoomBy(ZOOM)">
              <Icons icon="zoom-in" />
            </button>
          </QuickInfo>
          <QuickInfo :text="selection ? $t('recordEditor.zoomToSelection') : $t('recordEditor.fit')">
            <button
              class="rec-btn rec-btn--icon"
              type="button"
              :disabled="!session.id.value || (!selection && wave?.whole)"
              @click="selection ? wave?.showSelection() : wave?.showAll()"
            >
              <Icons icon="fit" />
            </button>
          </QuickInfo>
        </div>
        <div class="rec-tools__group" role="group" :aria-label="$t('recordEditor.edit')">
          <QuickInfo :text="$t('recordEditor.trimToSelection')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable || !selection" @click="trim">
              <Icons icon="trim" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.deleteSelection')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable || !selection" @click="cut">
              <Icons icon="delete" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.normalize')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable" @click="change('normalize_session', { targetPeakDb: -1, ...range() })">
              <Icons icon="normalize" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.noiseCancel')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="!editable" @click="change('denoise_session', range(), $t('recordEditor.denoising'))">
              <Icons icon="noise-cancel" />
            </button>
          </QuickInfo>
          <StemsMenu :disabled="!editable" :run="separate" />
        </div>
      </div>

      <WaveEditor
        ref="wave"
        v-model:selection="selection"
        class="recorder__wave"
        :session-id="recorder.recording.value ? null : session.id.value"
        :revision="session.revision.value"
        :duration="recorder.recording.value ? recorder.duration.value : session.duration.value"
        :recording="recorder.recording.value"
        :live-peaks="recorder.peaks.value"
        :player="player"
      />

      <StemsProgress v-if="stems.running.value" :work="stems" />
      <p v-if="problem" class="rec-warning rec-notes" role="alert">{{ problem }}</p>
      <p class="rec-status" role="status">{{ status }}</p>

      <div class="rec-parts">
        <section class="rec-part" :aria-label="$t('recordEditor.wholeRecording')">
          <p class="rec-part__name">
            {{ $t('recordEditor.wholeRecording') }}
            <span class="rec-part__time">{{ formatTime(session.duration.value) }}</span>
          </p>
          <div class="rec-part__tools">
            <button class="rec-btn" type="button" :disabled="!editable" @click="setAside(null)">
              <Icons icon="add-clip" />{{ $t('recordEditor.addToList') }}
            </button>
            <button class="rec-btn" type="button" :disabled="!editable" @click="saveRecording(null)">
              <Icons icon="save" />{{ $t('recordEditor.saveAsFile') }}
            </button>
          </div>
        </section>
        <section class="rec-part" :aria-label="$t('recordEditor.selection')">
          <p class="rec-part__name">
            {{ $t('recordEditor.selection') }}
            <span class="rec-part__time">{{ selectionText }}</span>
          </p>
          <div class="rec-part__tools">
            <QuickInfo :text="$t('recordEditor.setStartHint')">
              <button class="rec-btn" type="button" :disabled="!session.id.value" @click="setEnd('start')">{{ $t('recordEditor.setStart') }}</button>
            </QuickInfo>
            <QuickInfo :text="$t('recordEditor.setEndHint')">
              <button class="rec-btn" type="button" :disabled="!session.id.value" @click="setEnd('end')">{{ $t('recordEditor.setEnd') }}</button>
            </QuickInfo>
            <button class="rec-btn" type="button" :disabled="!editable || !selection" @click="setAside(selection)">
              <Icons icon="add-clip" />{{ $t('recordEditor.addToList') }}
            </button>
            <button class="rec-btn" type="button" :disabled="!editable || !selection" @click="saveRecording(selection)">
              <Icons icon="save" />{{ $t('recordEditor.saveAsFile') }}
            </button>
          </div>
        </section>
      </div>

      <ClipTable
        v-show="!full"
        v-model:clips="list.clips.value"
        :bad-names="list.badNames.value"
        :busy="busy"
        @play="playClip"
        @save="saveClip"
        @remove="(clip) => list.remove([clip])"
      />
    </div>

    <ImportTarget
      v-show="!full"
      v-model="choice"
      :context="context"
      :count="importable ? list.selected.value.length : 0"
      :busy="busy"
      @submit="importSelected"
    />

    <DialogField v-if="offered" :title="$t('recordEditor.openSoundTitle', { name: offered.name })" @close="offered = null">
      <p class="settings-hint">{{ $t('recordEditor.openSoundHint') }}</p>
      <div class="rec-answers">
        <button class="settings-btn" type="button" autofocus @click="answerOffer(true)">{{ $t('recordEditor.keepAndOpen') }}</button>
        <button class="settings-btn settings-btn--warn" type="button" @click="answerOffer(false)">{{ $t('recordEditor.discard') }}</button>
        <button class="settings-btn" type="button" @click="offered = null">{{ $t('recordEditor.cancel') }}</button>
      </div>
    </DialogField>

    <DialogField v-if="closing" :title="$t('recordEditor.unsavedTitle')" @close="closing = false">
      <p class="settings-hint">{{ $t('recordEditor.unsavedHint') }}</p>
      <div class="rec-answers">
        <button class="settings-btn settings-btn--warn" type="button" @click="discardAndClose">{{ $t('recordEditor.discard') }}</button>
        <button class="settings-btn" type="button" autofocus @click="closing = false">{{ $t('recordEditor.cancel') }}</button>
      </div>
    </DialogField>
  </section>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open, save } from '@tauri-apps/plugin-dialog'
import type { Clip } from '~/composables/useClipList'
import { parseSoundError, soundErrorText } from '~/utils/audioAlerts'
import { freePath, splitPath, wavFileName } from '~/utils/clipFiles'
import { pressesFocusedControl } from '~/utils/keyTarget'
import { formatBytes } from '~/utils/formatBytes'
import { modalOpen } from '~/utils/overlayHost'
import { NO_GROUP, settleChoice, type ImportChoice, type RecordContext } from '~/utils/recordImport'
import { soundTooLong, type SoundEdit } from '~/utils/soundEdit'
import { isStemsEngineMissing, stemsMemoryShort } from '~/utils/stemsStatus'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'
import { formatTime, ordered, type TimeRange } from '~/utils/waveView'

/** One press of a zoom button. */
const ZOOM = 1.5

const { t, locale } = useI18n()
const appSettings = useAppSettingsStore()
const teardown = createTeardown()
const listen = createListen(teardown)

const wave = useTemplateRef('wave')
const selection = ref<TimeRange | null>(null)
const session = useEditSession()
const player = useSessionPlayer(session, selection)
const recorder = useTakeRecorder(() => { if (!busy.value) void stopRecord() })
const stems = useStemsWork()
const stemsModels = useStemsModels()
const list = useClipList()
const board = useBoardSound(session, offerSound)

const busy = ref(false)
const status = ref('')
const problem = ref('')

const editable = computed(() => !!session.id.value && !busy.value && !recorder.recording.value)
// A separation takes minutes and leaves the audio alone until it is through.
const playable = computed(() => !!session.id.value && !recorder.recording.value && (!busy.value || stems.running.value))

const selectionText = computed(() => {
  const r = selection.value
  return r ? `${formatTime(r.start, 2)} – ${formatTime(r.end, 2)}` : t('recordEditor.noSelection')
})

/** What the user is told about an error. Nothing when they ended it themselves. */
function describe(error: unknown): string {
  const text = String(error)
  if (/cancel/i.test(text) || stemsMemoryShort(error)) return ''
  const long = soundTooLong(error)
  if (long) {
    return t('recordEditor.soundTooLong', {
      needed: formatBytes(long.needed, locale.value), free: formatBytes(long.free, locale.value),
    })
  }
  // A build without the stem engine answers with a note for developers.
  return isStemsEngineMissing(error) ? t('settings.performance.stemsUnavailableHint') : text
}

/** Does something with the editor locked. Gives back what it failed with. */
async function locked(work: () => Promise<unknown>, text = ''): Promise<unknown> {
  busy.value = true
  status.value = text
  problem.value = ''
  try {
    await work()
    if (status.value === text) status.value = ''
  } catch (error) {
    status.value = ''
    problem.value = describe(error)
    if (problem.value) console.error(error)
    return error
  } finally {
    busy.value = false
  }
}

// ── Recording ─────────────────────────────────────────────────────────────

function toggleRecord() {
  return recorder.recording.value ? stopRecord() : startRecord()
}

async function startRecord() {
  player.reset()
  await locked(async () => {
    await appSettings.applyInputVolume()
    await recorder.start()
    session.close()
    board.close()
    selection.value = null
  })
}

async function stopRecord() {
  await locked(async () => {
    const path = await recorder.stop()
    if (path) await session.load(path)
  })
}

// ── A sound of the board ──────────────────────────────────────────────────

/** A sound that waits for an answer: there is a recording that would be lost. */
const offered = shallowRef<SoundEdit | null>(null)

function offerSound(sound: SoundEdit) {
  const open = board.sound.value
  // It is open already, with what was done to it so far.
  if (open && open.soundId === sound.soundId && open.session === sound.session && session.unsaved.value) return
  if (recorder.recording.value || busy.value) problem.value = t('recordEditor.openSoundBusy')
  else if (session.unsaved.value) {
    closing.value = false
    offered.value = sound
  } else void openSound(sound)
}

async function answerOffer(keep: boolean) {
  const sound = offered.value
  offered.value = null
  if (!sound) return
  if (keep) {
    await setAside(null)
    if (problem.value) return
  }
  await openSound(sound)
}

async function openSound(sound: SoundEdit) {
  player.reset()
  await locked(() => board.open(sound))
  if (problem.value) problem.value = `${t('recordEditor.openSoundFailed', { name: sound.name })}\n${problem.value}`
  else selection.value = null
}

async function replaceSound() {
  if (!board.sound.value) return
  await locked(async () => {
    const { name, gone } = await board.replace()
    if (gone) problem.value = t('recordEditor.soundGone')
    else status.value = t('recordEditor.replacedSound', { name })
  })
}

// ── Editing ───────────────────────────────────────────────────────────────

/** The selected range for a command; without one it takes the whole recording. */
function range(of = selection.value): { startSec?: number; endSec?: number } {
  return of ? { startSec: of.start, endSec: of.end } : {}
}

async function change(command: string, args: Record<string, unknown> = {}, text = '') {
  if (!editable.value) return
  if (player.state.value !== 'stopped') await player.stop()
  await locked(async () => {
    const before = session.duration.value
    await session.edit(command, args)
    // With another length the selection is no longer where it was.
    if (Math.abs(session.duration.value - before) > 0.001) selection.value = null
  }, text)
}

async function trim() {
  const kept = selection.value
  if (!kept) return
  const at = player.playhead.value - kept.start
  await change('trim_session', range(kept))
  if (!problem.value) await player.seek(at)
}

async function cut() {
  const gone = selection.value
  if (!gone) return
  await change('delete_range', range(gone))
  if (!problem.value) await player.seek(gone.start)
}

async function separate(mode: string | null, { download, ignoreMemory }: { download: string | null; ignoreMemory: boolean }) {
  if (mode && !session.id.value) return
  const error = await locked(() => stems.follow(async () => {
    if (download) {
      await invoke('ensure_stems_model', { model: download })
      await appSettings.setStems('stemsModel', download)
      await stemsModels.refresh()
    }
    if (!mode) return
    const options = {
      model: stemsModels.chosen.value?.id,
      device: appSettings.stemsDevice,
      threads: appSettings.stemsThreads,
      ignoreMemory,
    }
    await session.edit('split_session', { mode, options, ...range() })
    // What plays by now is the recording as it was.
    if (player.state.value !== 'stopped') await player.stop()
  }))
  if (error === undefined) status.value = mode ? t('recordEditor.stemsDone') : ''
  else if (/cancel/i.test(String(error))) status.value = t('recordEditor.stemsStopped')
  return error
}

/** Puts one end of the selection at the playhead. */
function setEnd(which: 'start' | 'end') {
  const at = player.playhead.value
  const other = which === 'start' ? selection.value?.end ?? session.duration.value : selection.value?.start ?? 0
  const beyond = which === 'start' ? at >= other : at <= other
  // Past the other end, the selection begins anew and reaches to the edge.
  const next = ordered(at, beyond ? (which === 'start' ? session.duration.value : 0) : other)
  selection.value = next.end - next.start > 0.001 ? next : null
}

// ── Clips and files ───────────────────────────────────────────────────────

function nameFor(part: TimeRange | null): string {
  const sound = board.sound.value?.name
  if (sound) return list.freshName((count) => `${sound} ${count}`, part ? undefined : sound)
  const key = part ? 'recordEditor.defaultClipName' : 'recordEditor.defaultRecordingName'
  return list.freshName((count) => t(key, { count }))
}

async function setAside(part: TimeRange | null) {
  const name = nameFor(part)
  await locked(async () => {
    const { startSec, endSec } = range(part)
    await list.add(session.id.value!, name, startSec, endSec)
    if (!part) session.unsaved.value = false
    status.value = t('recordEditor.addedToList', { name })
  })
}

/** Asks for a file. Null when the user does not want one after all. */
async function askForFile(name: string): Promise<string | null> {
  const path = await save({
    defaultPath: wavFileName(name),
    filters: [{ name: t('recordEditor.wavFile'), extensions: ['wav'] }],
  })
  if (!path || /\.wav$/i.test(path)) return path
  // The dialog asked about overwriting the name as typed, not about this one.
  const { folder, file } = splitPath(path)
  return freePath(folder, wavFileName(file))
}

async function saveTo(name: string, write: (path: string) => Promise<unknown>) {
  await locked(async () => {
    const path = await askForFile(name)
    if (!path) return
    await write(path)
    status.value = t('recordEditor.savedAs', { name: splitPath(path).file })
  })
}

function saveRecording(part: TimeRange | null) {
  return saveTo(nameFor(part), async (outPath) => {
    await invoke('export_session', { sessionId: session.id.value, outPath, ...range(part) })
    if (!part) session.unsaved.value = false
  })
}

function saveClip(clip: Clip) {
  return saveTo(clip.name, (dst) => invoke('copy_file_to_abs', { src: clip.path, dst }))
}

async function playClip(clip: Clip) {
  player.reset()
  problem.value = ''
  try {
    await appSettings.applyAudioVolume()
    await invoke('stop_preview').catch(() => {})
    await invoke('play_sound', {
      soundPath: clip.path,
      deviceName: appSettings.outputSource || 'default',
      hostName: appSettings.outputHost || null,
      active: false,
      overlap: true,
    })
  } catch (error) {
    problem.value = describe(error)
  }
}

// ── To the board ──────────────────────────────────────────────────────────

const context = ref<RecordContext>({ currentTab: 'All', tabs: [{ name: 'All', groups: [] }], ownsSounds: false })
const choice = ref<ImportChoice>({ tab: 'All', newTab: '', group: NO_GROUP, newGroup: '' })
const importable = computed(() => !list.selected.value.some((clip) => list.badNames.value.has(clip.id)))

function takeContext(next: RecordContext) {
  // The tab that is open on the board stays the suggestion until another one is chosen.
  const suggested = choice.value.tab === context.value.currentTab && choice.value.group === NO_GROUP
  context.value = next
  choice.value = settleChoice(suggested ? { ...choice.value, tab: next.currentTab } : choice.value, next)
}

async function importSelected() {
  const clips = list.selected.value
  if (!clips.length || !importable.value) return
  await locked(async () => {
    let folder: string | null = null
    if (!context.value.ownsSounds) {
      folder = await open({ directory: true, title: t('native.importFolder') })
      if (!folder) return
    }
    const order = await list.importClips(clips, choice.value, context.value, folder)
    // What was new is there now; the next clips probably go to the same place.
    choice.value = { tab: order.tab, newTab: '', group: order.group?.id ?? NO_GROUP, newGroup: '' }
    status.value = t('recordEditor.importedCount', { count: clips.length })
  })
  await askForContext()
}

function askForContext() {
  return emit('record_request_context').catch(() => {})
}

// ── Full view ─────────────────────────────────────────────────────────────

/** Only the waveform and its tools, over the whole screen. */
const full = ref(false)
let wasFullscreen = false

async function setFull(on: boolean) {
  if (full.value === on) return
  full.value = on
  // Where the system refuses it, the waveform still fills the window.
  try {
    const win = getCurrentWindow()
    if (on) wasFullscreen = await win.isFullscreen()
    await win.setFullscreen(on || wasFullscreen)
  } catch (error) {
    console.warn('Full screen is not available', error)
  }
}

// ── Keys ──────────────────────────────────────────────────────────────────

/** Keys that work on the waveform. With Ctrl or Cmd: `mod+`, then Shift: `shift+`. */
const shortcuts: Record<string, () => unknown> = {
  ' ': () => playable.value && player.toggle(),
  'mod+z': () => session.info.value?.can_undo && change('undo_session'),
  'mod+shift+z': () => session.info.value?.can_redo && change('redo_session'),
  'mod+y': () => session.info.value?.can_redo && change('redo_session'),
  'mod+a': () => { if (session.id.value) selection.value = { start: 0, end: session.duration.value } },
  delete: () => cut(),
  backspace: () => cut(),
  i: () => session.id.value && setEnd('start'),
  o: () => session.id.value && setEnd('end'),
  f: () => setFull(!full.value),
  '+': () => wave.value?.zoomBy(ZOOM),
  '-': () => wave.value?.zoomBy(1 / ZOOM),
  arrowleft: () => wave.value?.step(-1),
  arrowright: () => wave.value?.step(1),
  'shift+arrowleft': () => wave.value?.step(-10),
  'shift+arrowright': () => wave.value?.step(10),
  home: () => player.seek(0),
  end: () => player.seek(session.duration.value),
  escape: () => (full.value ? setFull(false) : selection.value = null),
}

function onKey(e: KeyboardEvent) {
  // Dialogs, lists, text fields and a button the keyboard went to have keys of their own.
  if (e.defaultPrevented || modalOpen() || pressesFocusedControl(e)) return
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('input, textarea, select, [role="menu"], [role="listbox"], [role="combobox"], [data-owns-keys]')) return
  const key = e.key.toLowerCase()
  const shifted = e.shiftKey && key !== '+' && key !== '-'
  const run = shortcuts[`${e.ctrlKey || e.metaKey ? 'mod+' : ''}${shifted ? 'shift+' : ''}${key}`]
  if (!run || e.altKey) return
  e.preventDefault()
  void run()
}

// ── The window ────────────────────────────────────────────────────────────

const closing = ref(false)

async function discardAndClose() {
  closing.value = false
  if (recorder.recording.value) await recorder.stop().catch(() => {})
  await invoke('stop_preview').catch(() => {})
  await list.remove(list.clips.value)
  await getCurrentWindow().destroy().catch((error) => console.warn('Closing the Record Editor failed', error))
}

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  teardown.add(() => window.removeEventListener('keydown', onKey))

  const win = getCurrentWindow()
  win.onCloseRequested((event) => {
    if (!session.unsaved.value && !recorder.recording.value && !list.clips.value.length) return
    event.preventDefault()
    closing.value = true
  }).then(teardown.add, () => {})
  // The board may have changed while another window was in front.
  win.onFocusChanged(({ payload: focused }) => { if (focused) askForContext() }).then(teardown.add, () => {})

  await Promise.allSettled([
    recorder.listenTo(listen),
    player.listenTo(listen),
    stems.start(listen),
    list.listenTo(listen),
    board.listenTo(listen),
    listen<RecordContext>('record_context', (e) => { if (e.payload?.tabs?.length) takeContext(e.payload) }),
    // What is played here goes out through the same device as the board.
    listen('sound_error', (e) => {
      const error = parseSoundError(e.payload)
      if (error) problem.value = soundErrorText(error, t)
    }),
  ])
  await askForContext()
})
onBeforeUnmount(() => teardown.run())
</script>
