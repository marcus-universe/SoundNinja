<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.remote') }}</h2>
    <SettingsServerCard kind="companion" />
    <SettingsServerCard kind="web" />
  </section>
</template>
