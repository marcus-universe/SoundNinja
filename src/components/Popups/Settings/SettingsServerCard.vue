<!--
  One of the two servers on the local network: the Companion server
  (`companion`), which takes commands from Bitfocus Companion and other
  clients, and the web control (`web`), which serves the soundboard to a
  browser. Both have a switch, a port, a token, a status and the addresses
  to reach them at; the web control adds a QR code and an Open button.
-->
<template>
  <SettingsSection :title="text.title">
    <SettingRow :label="text.enable" :hint="text.enableHint">
      <UICheckbox :model-value="enabled" @update:model-value="onEnable" />
    </SettingRow>

    <SettingRow v-slot="{ labelId }" :label="text.port" layout="field">
      <input
        v-model.number="port"
        type="number"
        class="settings-input"
        min="1"
        max="65535"
        inputmode="numeric"
        :aria-labelledby="labelId"
        @change="onPort"
      />
    </SettingRow>

    <SettingRow v-slot="{ labelId, describedBy }" :label="text.token" :hint="text.tokenHint" layout="stacked">
      <div class="settings-row settings-row--nowrap">
        <input
          v-model="token"
          type="text"
          class="settings-input settings-input--wide"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          :aria-labelledby="labelId"
          :aria-describedby="describedBy"
          @change="onToken"
        />
        <button type="button" class="settings-btn" @click="newToken">{{ text.generate }}</button>
      </div>
    </SettingRow>

    <SettingRow :label="$t('settings.remote.status')" :hint="statusLine" layout="stacked">
      <p v-if="errorText" class="settings-error" role="alert">{{ errorText }}</p>
    </SettingRow>

    <SettingRow :label="text.address" :hint="text.addressHint" layout="stacked">
      <ul v-if="ips.length" class="remote-addr-list">
        <li v-for="row in ips" :key="row.ip" class="remote-addr">
          <button
            v-if="kind === 'web'"
            type="button"
            class="remote-addr__pick"
            :class="{ 'is-on': row.ip === qrIp }"
            :aria-pressed="row.ip === qrIp"
            @click="qrIp = row.ip"
          >
            <span class="remote-addr__url">{{ urlFor(row.ip) }}</span>
            <span :class="row.primary ? 'remote-addr__tag' : 'remote-addr__name'">{{ row.name }}</span>
          </button>
          <span v-else class="remote-addr__text">
            <span class="remote-addr__url">{{ urlFor(row.ip) }}</span>
            <span :class="row.primary ? 'remote-addr__tag' : 'remote-addr__name'">{{ row.name }}</span>
          </span>
          <button type="button" class="settings-btn" @click="copyUrl(row.ip)">{{ $t('settings.remote.copy') }}</button>
          <button v-if="kind === 'web'" type="button" class="settings-btn" @click="openUrl(row.ip)">
            {{ $t('settings.remote.web.open') }}
          </button>
        </li>
      </ul>
      <p class="settings-success" role="status">{{ copied ? $t('settings.remote.copied') : '' }}</p>
      <div v-if="qrSvg" class="settings-web__qr">
        <p class="settings-label">{{ $t('settings.remote.web.qr') }}</p>
        <!-- eslint-disable-next-line vue/no-v-html -- the SVG is drawn by the app's own backend -->
        <div class="settings-web__qr-pad" v-html="qrSvg" />
      </div>
    </SettingRow>
  </SettingsSection>
</template>

<script setup lang="ts">
import { copyText } from '~/utils/clipboard'
import { openInSystemBrowser } from '~/utils/openExternal'
import { getLocalIps, remoteStatus, type LocalIp } from '~/utils/remote'
import { makeWebToken, webuiQrSvg, webuiStatus } from '~/utils/webui'

const props = defineProps<{ kind: 'companion' | 'web' }>()

const { t } = useI18n()
const appSettings = useAppSettingsStore()
const web = props.kind === 'web'

const text = computed(() => web
  ? {
      title: t('settings.remote.web.title'),
      enable: t('settings.remote.web.enable'),
      enableHint: t('settings.remote.web.enableHint'),
      port: t('settings.remote.web.port'),
      token: t('settings.remote.web.token'),
      tokenHint: t('settings.remote.web.tokenHint'),
      generate: t('settings.remote.web.generate'),
      address: t('settings.remote.web.address'),
      addressHint: t('settings.remote.web.security'),
    }
  : {
      title: t('settings.remote.companion'),
      enable: t('settings.remote.enable'),
      enableHint: t('settings.remote.enableHint'),
      port: t('settings.remote.port'),
      token: t('settings.remote.token'),
      tokenHint: t('settings.remote.tokenHint'),
      generate: t('settings.remote.generate'),
      address: t('settings.remote.address'),
      addressHint: t('settings.remote.firewallHint'),
    })

// The store holds what is applied; the fields keep what is being typed.
const enabled = computed(() => (web ? appSettings.webuiEnabled : appSettings.remoteEnabled))
const savedPort = () => (web ? appSettings.webuiPort : appSettings.remotePort)
const savedToken = () => (web ? appSettings.webuiToken : appSettings.remoteToken)
const port = ref(savedPort())
const token = ref(savedToken())
const ips = ref<LocalIp[]>([])
const live = ref({ running: false, clients: 0 })
const qrIp = ref('')
const qrSvg = ref('')
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null

const errorText = computed(() => {
  const raw = (web ? appSettings.webuiError : appSettings.remoteError) || ''
  const busy = raw.match(/Port (\d+) is already in use/i)
  return busy ? t('settings.remote.portInUse', { port: busy[1] }) : raw
})

const statusLine = computed(() => {
  if (!enabled.value || (!live.value.running && errorText.value)) return t('settings.remote.stopped')
  if (!live.value.running) return t('settings.remote.running')
  return `${t('settings.remote.running')} — ${t('settings.remote.clients', { count: live.value.clients })}`
})

function urlFor(ip: string): string {
  const host = ip.includes(':') ? `[${ip}]` : ip
  if (!web) return `http://${host}:${appSettings.remotePort}`
  const code = encodeURIComponent(appSettings.webuiToken || token.value || '')
  return `http://${host}:${appSettings.webuiPort}/?t=${code}`
}

async function refreshStatus() {
  try {
    const s = web ? await webuiStatus() : await remoteStatus()
    live.value = { running: s.running, clients: s.clients }
  } catch {
    live.value = { running: false, clients: 0 }
  }
}

async function refreshQr() {
  if (!web) return
  qrIp.value ||= ips.value.find((row) => row.primary)?.ip || ips.value[0]?.ip || ''
  if (!qrIp.value || !appSettings.webuiEnabled) {
    qrSvg.value = ''
    return
  }
  try { qrSvg.value = await webuiQrSvg(urlFor(qrIp.value)) } catch { qrSvg.value = '' }
}

/** Runs a change to the server, then shows what it led to. Errors land in the store. */
async function apply(change: () => Promise<unknown>) {
  try {
    await change()
  } catch { /* the store keeps the error, shown above */ }
  await refreshStatus()
  await refreshQr()
}

function onEnable(on: boolean) {
  return apply(async () => {
    if (!web) return appSettings.setRemoteEnabled(on)
    // The web control never runs without an access code.
    if (on && !token.value.trim()) token.value = makeWebToken()
    await appSettings.setWebuiEnabled(on)
    if (appSettings.webuiToken) token.value = appSettings.webuiToken
  })
}

function onPort() {
  return apply(() => (web ? appSettings.setWebuiPort(port.value) : appSettings.setRemotePort(port.value)))
}

function onToken() {
  return apply(() => (web ? appSettings.setWebuiToken(token.value) : appSettings.setRemoteToken(token.value)))
}

function newToken() {
  if (web) {
    token.value = makeWebToken()
  } else {
    const buf = new Uint8Array(16)
    crypto.getRandomValues(buf)
    token.value = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return onToken()
}

async function copyUrl(ip: string) {
  if (!(await copyText(urlFor(ip)))) return
  copied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 1600)
}

function openUrl(ip: string) {
  openInSystemBrowser(urlFor(ip)).catch(() => {})
}

watch(qrIp, refreshQr)

onMounted(async () => {
  port.value = savedPort()
  token.value = savedToken()
  try {
    const list = await getLocalIps()
    ips.value = Array.isArray(list) ? list : []
  } catch { ips.value = [] }
  await refreshStatus()
  await refreshQr()
  pollTimer = setInterval(refreshStatus, 1000)
})

onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
  if (copiedTimer) clearTimeout(copiedTimer)
})
</script>

<style scoped lang="scss">
.remote-addr__pick {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.2rem;
  padding: 0.4rem 0.6rem;
  border: 0.1rem solid transparent;
  border-radius: var(--radius-sm, 0.4rem);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;

  &.is-on {
    border-color: var(--primary_color);
  }
}

.settings-web__qr {
  margin-top: 1.2rem;
}

.settings-web__qr-pad {
  margin-top: 0.6rem;
  width: 22rem;
  max-width: 100%;
  padding: 0.8rem;
  background: #fff;
  border-radius: var(--radius-md, 0.64rem);

  :deep(svg) {
    display: block;
    width: 100%;
    height: auto;
  }
}
</style>
