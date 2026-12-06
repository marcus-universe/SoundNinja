/**
 * One document-level handler for every copy button on the site.
 *
 * Buttons declare their target with Invoker Commands:
 *   <button command="--copy" commandfor="<id of the element to copy>">
 * followed by a `role="status"` bubble that shows and announces the result.
 */
export default defineNuxtPlugin(() => {
  const timers = new WeakMap<HTMLElement, number>()
  let lastMessage = ''

  function clear(button: HTMLElement, tip: HTMLElement) {
    button.removeAttribute('data-copied')
    button.removeAttribute('data-failed')
    tip.textContent = ''
  }

  function report(button: HTMLElement, ok: boolean) {
    const tip = button.nextElementSibling as HTMLElement | null
    if (!tip) return

    // Repeat clicks restart the feedback instead of stacking timers.
    window.clearTimeout(timers.get(button))
    clear(button, tip)

    let message =
      (ok ? button.dataset.copiedLabel : button.dataset.failedLabel) ?? ''
    // VoiceOver skips a message identical to the previous one; a trailing
    // no-break space makes it differ without being read aloud.
    if (message === lastMessage) message += ' '
    lastMessage = message

    void button.offsetWidth // restart the CSS transition
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '')
    requestAnimationFrame(() => {
      tip.textContent = message
    })
    timers.set(
      button,
      window.setTimeout(() => clear(button, tip), 2000),
    )
  }

  async function copy(button: HTMLElement, target: HTMLElement) {
    const text =
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
        ? target.value
        : target.innerText.trim()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      report(button, true)
    } catch {
      // Clipboard access can be denied: show the failure, not only announce it.
      report(button, false)
    }
  }

  // Register exactly one path so a click never copies twice.
  if ('CommandEvent' in window) {
    // `command` events do not bubble: listen in the capture phase.
    document.addEventListener(
      'command',
      (event) => {
        const { command, source } = event as Event & {
          command?: string
          source?: HTMLElement | null
        }
        if (command === '--copy' && source) {
          copy(source, event.target as HTMLElement)
        }
      },
      true,
    )
  } else {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return
      const button = (event.target as Element | null)?.closest<HTMLElement>(
        'button[command="--copy"]',
      )
      if (!button) return
      const target = document.getElementById(
        button.getAttribute('commandfor') ?? '',
      )
      if (target) copy(button, target)
    })
  }
})
