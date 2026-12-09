<!-- What an ordinary browser shows when it opens the interface without the app. -->
<template>
  <main class="no-host">
    <h1 class="no-host__title">{{ $t('noHost.title') }}</h1>
    <p class="no-host__hint">{{ $t('noHost.hint') }}</p>
  </main>
</template>

<style scoped lang="scss">
.no-host {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.2rem;
  padding: 3.2rem;
  box-sizing: border-box;
  text-align: center;
  color: var(--color-text);
  background: var(--color-bg);
}

.no-host__title {
  margin: 0;
  font-size: var(--font-size-lg, 2rem);
}

.no-host__hint {
  margin: 0;
  max-width: 48rem;
  line-height: 1.5;
  font-size: var(--font-size-sm);
  color: color-mix(in srgb, var(--color-text) 72%, transparent);
}
</style>
