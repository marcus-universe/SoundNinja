<template>
<!-- Upload Button -->
<svg v-if="icon === 'upload'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
    <g id="Upload">
        <path
            id="Ramen"
            class="cls-1"
            d="M162.12,61.73c-3.75-3.8-10.27-10.89-17.17-18.4-7.27-7.9-14.78-16.07-19.42-20.77l-2.3-2.34H63.05A27.71,27.71,0,0,0,35.57,48.08v104A27.7,27.7,0,0,0,63.05,180H137a27.7,27.7,0,0,0,27.48-27.85v-88ZM133.45,54.2c3,3.28,5.94,6.47,8.63,9.37h-12c-6.39,0-10.35-1.93-10.35-11.55V39.41C123.8,43.71,128.67,49,133.45,54.2ZM137,164H63.05A11.84,11.84,0,0,1,51.3,152.11v-104A11.85,11.85,0,0,1,63.05,36.16h41V52c0,17.22,9.74,27.49,26.07,27.49h18.6v72.6A11.84,11.84,0,0,1,137,164Z" />
        <path
            id="Pfeil"
            class="cls-1"
            d="M81,107.54a6.87,6.87,0,0,0,4.9-2.06l7.13-7.23v27.89a6.94,6.94,0,1,0,13.88,0V97.84l7,7.11a6.87,6.87,0,0,0,9.81,0,7.1,7.1,0,0,0,0-10L105.31,76.29a6.91,6.91,0,0,0-5.11-2.05h-.28q-.3,0-.6,0l-.34,0c-.11,0-.22,0-.33.06s-.25.06-.37.09l-.29.07-.35.13-.29.11-.32.14-.3.15-.29.18a1.75,1.75,0,0,0-.29.18l-.31.22-.24.19a6.39,6.39,0,0,0-.48.44l0,0-19,19.24a7.1,7.1,0,0,0,0,10A6.88,6.88,0,0,0,81,107.54Z" />
        <path
            id="Line"
            class="cls-1"
            d="M131.76,136.2H69a7,7,0,0,0,0,14.06h62.72a7,7,0,0,0,0-14.06Z" />
    </g>
</svg>

<!-- Folders Button -->
<svg v-if="icon === 'folder'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
    <g id="Folder">
        <g id="darker">
            <path
                class="cls-2"
                d="M164.85,74.82c0,19-2.62,75.75-2.94,82.83-.59.28-1.2.53-1.81.75l-70.18.86H37.27c-.92-.11-1.81-.26-2.66-.42-11.27-2.2-15.26-8.89-15.26-26.07,0,0-.4-52.58-.4-68.1S17.46,36.33,40.43,36.33H73.26L88.47,51.24h51.31C155.89,51.24,164.85,54.53,164.85,74.82Z" />
        </g>
        <g id="path">
            <path
                class="cls-1"
                d="M181.67,89.07,171.83,145a17.86,17.86,0,0,1-9.92,12.64c-.59.28-1.2.53-1.81.75l-70.18.86H37.27c-.92-.11-1.81-.26-2.66-.42L46.89,89.07c1.37-7.85,8.91-14.25,16.74-14.25H169.94C177.77,74.82,183,81.22,181.67,89.07Z" />
        </g>
    </g>
</svg>

<!-- Stop Icon -->
<svg v-if="icon === 'stop'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
    <g id="Fullscreen">
        <rect
            class="cls-1"
            x="19.3"
            y="19.3"
            width="161.41"
            height="161.41"
            rx="23.39" />
    </g>
</svg>

<!-- Reset Icon -->
<svg v-if="icon === 'reset'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
    <g id="Reset">
        <path
            class="cls-1"
            d="M175.9,100.2a77.14,77.14,0,0,0-154.28.39c0,20.07,9.15,39.42,25.75,54.47,14.93,13.53,34.14,21.61,51.4,21.61v-27c-19.73,0-50.15-21.08-50.15-49.08a50.14,50.14,0,0,1,100.28-.19l-18.86.13,32.13,31.88,32.61-32.35Z" />
    </g>
</svg>

<!-- Settings Icon -->
<svg v-if="icon === 'settings'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
    <g id="Settings">
        <path
            class="cls-1"
            d="M169.43,82.73H157.55a59.63,59.63,0,0,0-6.14-13.8l8-8a10.56,10.56,0,0,0,0-14.9l-7.66-7.66a10.56,10.56,0,0,0-14.9,0L128.18,47a59.32,59.32,0,0,0-13.84-5.26V30.05a10.56,10.56,0,0,0-10.53-10.53H93A10.57,10.57,0,0,0,82.43,30.05V42.74a59.69,59.69,0,0,0-13.2,5.92h0l-8.59-8.58a10.56,10.56,0,0,0-14.9,0l-7.66,7.66a10.56,10.56,0,0,0,0,14.9l9.16,9.16a59,59,0,0,0-5.18,13.34H29.76A10.57,10.57,0,0,0,19.22,95.67v10.84a10.57,10.57,0,0,0,10.54,10.54H42.64a59.77,59.77,0,0,0,5.72,13.21h0l-8.58,8.58a10.58,10.58,0,0,0,0,14.9l7.66,7.66a10.56,10.56,0,0,0,14.9,0l8.85-8.85h0A61,61,0,0,0,84.84,158v11.69a10.57,10.57,0,0,0,10.54,10.54h10.83a10.57,10.57,0,0,0,10.54-10.54V157.66a58.7,58.7,0,0,0,13.8-6l8,8a10.56,10.56,0,0,0,14.9,0l7.67-7.66a10.58,10.58,0,0,0,0-14.9l-8.34-8.34h0a60.17,60.17,0,0,0,5.54-14.16h11.12A10.57,10.57,0,0,0,180,104.1V93.27A10.57,10.57,0,0,0,169.43,82.73Zm-69.29,50A32.66,32.66,0,1,1,132.8,100,32.66,32.66,0,0,1,100.14,132.7Z" />
    </g>
</svg>

<!-- About Page (mdi:about) -->
<svg v-if="icon === 'about'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M13 9h-2V7h2m0 10h-2v-6h2m-1-9A10 10 0 0 0 2 12a10 10 0 0 0 10 10a10 10 0 0 0 10-10A10 10 0 0 0 12 2"/>
</svg>

<!-- Plus Icon -->
<svg v-if="icon === 'plus'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
  <g id="Plus">
    <path class="cls-1" d="M112.86,87.19V25.94a5.68,5.68,0,0,0-5.66-5.67H92.8a5.68,5.68,0,0,0-5.66,5.67V87.19H25.88a5.68,5.68,0,0,0-5.67,5.67v14.4a5.68,5.68,0,0,0,5.67,5.66H87.14v61.26a5.67,5.67,0,0,0,5.66,5.66h14.4a5.67,5.67,0,0,0,5.66-5.66V112.92h61.26a5.68,5.68,0,0,0,5.67-5.66V92.86a5.68,5.68,0,0,0-5.67-5.67Z"/>
  </g>
</svg>

<!-- Drag Icon (mdi:drag) -->
<svg v-if="icon === 'drag'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M7 19v-2h2v2zm4 0v-2h2v2zm4 0v-2h2v2zm-8-4v-2h2v2zm4 0v-2h2v2zm4 0v-2h2v2zm-8-4V9h2v2zm4 0V9h2v2zm4 0V9h2v2zM7 7V5h2v2zm4 0V5h2v2zm4 0V5h2v2z"/>
</svg>

<!-- Exit -->
<svg v-if="icon === 'exit'" id="Ebene_1" data-name="Ebene 1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
  <g id="Exit">
    <path class="cls-1" d="M122.39,100.06l53.3-53.31a7,7,0,0,0,0-9.85L163.16,24.37a7,7,0,0,0-9.86,0L100,77.67,46.7,24.37a7,7,0,0,0-9.86,0L24.31,36.9a7,7,0,0,0,0,9.85l53.3,53.31-53.3,53.3a7,7,0,0,0,0,9.86l12.53,12.53a7,7,0,0,0,9.86,0L100,122.44l53.3,53.31a7,7,0,0,0,9.86,0l12.53-12.53a7,7,0,0,0,0-9.86Z"/>
  </g>
</svg>

<svg v-if="icon === 'check'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
  <g id="Check">
    <path id="Check-2" data-name="Check" class="cls-1" d="M81.22,165.56,23.13,107.47a6.9,6.9,0,0,1,0-9.77l8.45-8.45a6.9,6.9,0,0,1,9.77,0l38.27,38.28A408.76,408.76,0,0,1,103,83.93C127.22,45,151.38,25.58,174.89,26.08a6.93,6.93,0,0,1,6.68,8.42l-2.69,12a6.89,6.89,0,0,1-6,5.44C159.68,53,142.58,69.13,125,97.3c-17.26,27.62-29,57.14-29.11,57.44l-3.34,8.47A6.91,6.91,0,0,1,81.22,165.56Z"/>
  </g>
</svg>

<svg v-if="icon === 'mixed'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M6 13q-.425 0-.712-.288T5 12t.288-.712T6 11h12q.425 0 .713.288T19 12t-.288.713T18 13z"/>
</svg>

<svg v-if="icon === 'search'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
  <g id="Fullscreen">
    <path class="cls-1" d="M164.54,35.39a58.15,58.15,0,0,0-92.4,68.51L23.72,152.33a13.05,13.05,0,0,0,0,18.42l5.46,5.46a13.07,13.07,0,0,0,18.42,0L96,127.78a58.14,58.14,0,0,0,68.52-92.39Zm-59,74.08a37.71,37.71,0,0,1-8.6-6.43,37.14,37.14,0,0,1-6.43-8.6,37.52,37.52,0,1,1,15,15Z"/>
  </g>
</svg>

<!-- Zoom in (mdi:magnify-plus-outline) -->
<svg v-if="icon === 'zoom-in'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5A6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5S14 7.01 14 9.5S11.99 14 9.5 14m2.5-4h-2v2H9v-2H7V9h2V7h1v2h2z"/>
</svg>

<!-- Zoom out (mdi:magnify-minus-outline) -->
<svg v-if="icon === 'zoom-out'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5A6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5S14 7.01 14 9.5S11.99 14 9.5 14M7 9h5v1H7z"/>
</svg>

<svg v-if="icon === 'palette'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" :class="[customClass]" @click="$emit('triggered', icon)">
  <g id="Palette">
    <path class="cls-1" d="M100,20A80,80,0,0,0,20,100c0,44.18,35.82,76,80,76a20,20,0,0,0,20-20,19.7,19.7,0,0,0-4.6-12.72,4,4,0,0,1-.9-2.48,4,4,0,0,1,4-4H136a44,44,0,0,0,44-44C180,50.14,144.18,20,100,20ZM54,116a14,14,0,1,1,14-14A14,14,0,0,1,54,116ZM74,68A14,14,0,1,1,88,54,14,14,0,0,1,74,68Zm52,0a14,14,0,1,1,14-14A14,14,0,0,1,126,68Zm32,48a14,14,0,1,1,14-14A14,14,0,0,1,158,116Z"/>
  </g>
</svg>

<!-- Multi-select active (mingcute:multiselect-fill) -->
<svg v-if="icon === 'multiselect-active'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M20 2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2V4a2 2 0 0 1 2-2zM6 9H4v11h11v-2H8a2 2 0 0 1-2-2zm11.89-1.768a1 1 0 0 0-1.32-.083l-.095.083l-3.536 3.536l-1.414-1.414a1 1 0 0 0-1.497 1.32l.083.094l2.05 2.05a1.1 1.1 0 0 0 1.46.086l.096-.085l4.172-4.172a1 1 0 0 0 0-1.415Z"/>
</svg>

<!-- Multi-select inactive (mingcute:multiselect-line) -->
<svg v-if="icon === 'multiselect-inactive'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M20 2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2V4a2 2 0 0 1 2-2zM6 9H4v11h11v-2H8a2 2 0 0 1-2-2zm14-5H8v12h12zm-2.11 3.233a1 1 0 0 1 0 1.414l-4.173 4.172a1.1 1.1 0 0 1-1.556 0l-2.05-2.05a1 1 0 0 1 1.414-1.415l1.414 1.414l3.536-3.535a1 1 0 0 1 1.414 0Z"/>
</svg>

<!-- Add / Import (icon-park-solid:add) -->
<svg v-if="icon === 'add'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" :class="[customClass]" @click="$emit('triggered', icon)">
  <defs>
    <mask :id="addMaskId">
      <g fill="none" stroke-linejoin="round" stroke-width="4">
        <rect width="36" height="36" x="6" y="6" fill="#fff" stroke="#fff" rx="3"/>
        <path stroke="#000" stroke-linecap="round" d="M24 16v16m-8-8h16"/>
      </g>
    </mask>
  </defs>
  <path class="cls-1" d="M0 0h48v48H0z" :mask="`url(#${addMaskId})`"/>
</svg>

<!-- Project (material-symbols:dashboard-rounded) -->
<svg v-if="icon === 'project'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M14 9q-.425 0-.712-.288T13 8V4q0-.425.288-.712T14 3h6q.425 0 .713.288T21 4v4q0 .425-.288.713T20 9zM4 13q-.425 0-.712-.288T3 12V4q0-.425.288-.712T4 3h6q.425 0 .713.288T11 4v8q0 .425-.288.713T10 13zm10 8q-.425 0-.712-.288T13 20v-8q0-.425.288-.712T14 11h6q.425 0 .713.288T21 12v8q0 .425-.288.713T20 21zM4 21q-.425 0-.712-.288T3 20v-4q0-.425.288-.712T4 15h6q.425 0 .713.288T11 16v4q0 .425-.288.713T10 21z"/>
</svg>

<!-- Filter (at-icons:filter) -->
<svg v-if="icon === 'filter'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M14 1a1 1 0 0 1 1 1v1.586a1 1 0 0 1-.293.707L10 9v4.219a1 1 0 0 1-.758.97l-2.62.656A.5.5 0 0 1 6 14.359V9L1.293 4.293A1 1 0 0 1 1 3.586V2a1 1 0 0 1 1-1z"/>
</svg>

<!-- Question / Info (pajamas:question) -->
<svg v-if="icon === 'question'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" fill-rule="evenodd" d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16M4.927 4.99Q4.5 5.634 4.5 6.26q0 .305.27.566t.661.26q.665 0 .903-.746q.252-.713.616-1.08q.364-.366 1.134-.366q.658 0 1.075.363q.416.364.416.892a.97.97 0 0 1-.136.502a2 2 0 0 1-.336.419a14 14 0 0 1-.648.558q-.51.423-.812.73q-.3.308-.483.713c-.322 1.245 1.35 1.345 1.736.456q.07-.128.213-.284q.144-.155.382-.36a41 41 0 0 0 1.194-1.034q.332-.306.573-.73a1.95 1.95 0 0 0 .242-.984q0-.712-.424-1.32q-.423-.609-1.2-.962T8.084 3.5q-1.092 0-1.911.423T4.927 4.989Zm2.14 7.08a1 1 0 1 0 2 0a1 1 0 0 0-2 0" clip-rule="evenodd"/>
</svg>

<!-- Delete / Trash (material-symbols:delete) -->
<svg v-if="icon === 'delete'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21zm2-4h2V8H9zm4 0h2V8h-2z"/>
</svg>

<!-- Light theme (mdi:weather-sunny) -->
<svg v-if="icon === 'sun'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M12 7a5 5 0 0 1 5 5a5 5 0 0 1-5 5a5 5 0 0 1-5-5a5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3a3 3 0 0 0 3 3a3 3 0 0 0 3-3a3 3 0 0 0-3-3m0-7l2.39 3.42C13.65 5.15 12.84 5 12 5s-1.65.15-2.39.42zM3.34 7l4.16-.35A7.2 7.2 0 0 0 5.94 8.5c-.44.74-.69 1.5-.83 2.29zm.02 10l1.76-3.77a7.13 7.13 0 0 0 2.38 4.14zM20.65 7l-1.77 3.79a7.02 7.02 0 0 0-2.38-4.15zm-.01 10l-4.14.36c.59-.51 1.12-1.14 1.54-1.86c.42-.73.69-1.5.83-2.29zM12 22l-2.41-3.44c.74.27 1.55.44 2.41.44c.82 0 1.63-.17 2.37-.44z"/>
</svg>

<!-- Rename (mdi:rename) -->
<svg v-if="icon === 'rename'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="m15 16l-4 4h10v-4zm-2.94-8.81L3 16.25V20h3.75l9.06-9.06zm6.65.85c.39-.39.39-1.04 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83l3.75 3.75z"/>
</svg>

<!-- Tab / Move to Tab (material-symbols:tab) -->
<svg v-if="icon === 'tab'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M4 20q-.825 0-1.412-.587T2 18V6q0-.825.588-1.412T4 4h16q.825 0 1.413.588T22 6v12q0 .825-.587 1.413T20 20zm9-10h7V6h-7z"/>
</svg>

<!-- Chevron (eva:chevron-down-fill) -->
<svg v-if="icon === 'chevron'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M12 15.5a1 1 0 0 1-.71-.29l-4-4a1 1 0 1 1 1.42-1.42L12 13.1l3.3-3.18a1 1 0 1 1 1.38 1.44l-4 3.86a1 1 0 0 1-.68.28"/>
</svg>

<!-- Width (ri:expand-width-line) -->
<svg v-if="icon === 'width'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M2 18V6h2v12zM9.45 7.05L4.5 12l4.947 4.947l1.415-1.414L8.328 13h7.343l-2.535 2.535l1.414 1.414L19.5 12l-4.95-4.95l-1.414 1.415L15.672 11H8.328l2.536-2.536zM20 6h2v12h-2z"/>
</svg>

<!-- Page Separator (ri:page-separator) -->
<svg v-if="icon === 'page-separator'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M17 21v-4H7v4H5v-5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v5zM7 3v4h10V3h2v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3zM2 9l4 3l-4 3zm20 0v6l-4-3z"/>
</svg>

<!-- Play (line-md:play-filled) -->
<svg v-if="icon === 'play'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" fill-opacity="0" stroke="currentColor" stroke-dasharray="38" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 6l10 6l-10 6Z">
    <animate fill="freeze" attributeName="stroke-dashoffset" dur="0.5s" values="38;0"/>
    <animate fill="freeze" attributeName="fill-opacity" begin="0.5s" dur="0.4s" to="1"/>
  </path>
</svg>

<!-- Pause (material-symbols-light:pause-rounded) -->
<svg v-if="icon === 'pause'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M15 18q-.402 0-.701-.299T14 17V7q0-.402.299-.701T15 6h1.5q.402 0 .701.299T17.5 7v10q0 .402-.299.701T16.5 18zm-7.5 0q-.402 0-.701-.299T6.5 17V7q0-.402.299-.701T7.5 6H9q.402 0 .701.299T10 7v10q0 .402-.299.701T9 18z"/>
</svg>

<!-- Stems / Timeline (material-symbols:view-timeline-rounded) -->
<svg v-if="icon === 'stems'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v14q0 .825-.587 1.413T19 21zM7 17h4q.425 0 .713-.288T12 16t-.288-.712T11 15H7q-.425 0-.712.288T6 16t.288.713T7 17m3-4h4q.425 0 .713-.288T15 12t-.288-.712T14 11h-4q-.425 0-.712.288T9 12t.288.713T10 13m3-4h4q.425 0 .713-.288T18 8t-.288-.712T17 7h-4q-.425 0-.712.288T12 8t.288.713T13 9"/>
</svg>

<!-- Record (proicons:record) -->
<svg v-if="icon === 'record'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <g fill="none">
    <circle class="cls-1" cx="12" cy="12" r="9.25" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" fill="none"/>
    <circle class="cls-1" cx="12" cy="12" r="5"/>
  </g>
</svg>

<!-- Microphone (eva:mic-fill) -->
<svg v-if="icon === 'mic'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4"/>
  <path class="cls-1" d="M19 11a1 1 0 0 0-2 0a5 5 0 0 1-10 0a1 1 0 0 0-2 0a7 7 0 0 0 6 6.92V20H8.89a.89.89 0 0 0-.89.89v.22a.89.89 0 0 0 .89.89h6.22a.89.89 0 0 0 .89-.89v-.22a.89.89 0 0 0-.89-.89H13v-2.08A7 7 0 0 0 19 11"/>
</svg>

<!-- MIDI (mdi:midi-port) -->
<svg v-if="icon === 'midi'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M12 2a10 10 0 0 1 10 10a10 10 0 0 1-10 10A10 10 0 0 1 2 12A10 10 0 0 1 12 2m8.18 10c0-3.82-2.63-7.04-6.18-7.93V6h-4V4.07A8.185 8.185 0 0 0 3.82 12A8.18 8.18 0 0 0 12 20.18A8.18 8.18 0 0 0 20.18 12M7 10.64A1.36 1.36 0 0 1 8.36 12A1.36 1.36 0 0 1 7 13.36c-.75 0-1.36-.61-1.36-1.36s.61-1.36 1.36-1.36m10 0A1.36 1.36 0 0 1 18.36 12A1.36 1.36 0 0 1 17 13.36A1.36 1.36 0 0 1 15.64 12A1.36 1.36 0 0 1 17 10.64m-8.64 3.63a1.37 1.37 0 0 1 1.37 1.37c0 .75-.61 1.36-1.37 1.36A1.36 1.36 0 0 1 7 15.64c0-.76.61-1.37 1.36-1.37m7.28 0c.75 0 1.36.61 1.36 1.37A1.36 1.36 0 0 1 15.64 17c-.76 0-1.37-.61-1.37-1.36a1.37 1.37 0 0 1 1.37-1.37M12 15.64A1.36 1.36 0 0 1 13.36 17A1.36 1.36 0 0 1 12 18.36A1.36 1.36 0 0 1 10.64 17A1.36 1.36 0 0 1 12 15.64"/>
</svg>

<!-- Loop / repeat -->
<svg v-if="icon === 'loop'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M7 7h10v3l4-4l-4-4v3H5v6h2zm10 10H7v-3l-4 4l4 4v-3h12v-6h-2z"/>
</svg>

<!-- Noise Cancelation (boxicons:noise-filled) -->
<svg v-if="icon === 'noise-cancel'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2M6 17H5v-1h1zm0-4H5v-1h1zm0-4H5V8h1zm2 10H7v-1h1zm0-4H7v-1h1zm0-4H7v-1h1zm0-4H7V6h1zm2 10H9v-1h1zm0-4H9v-1h1zm0-4H9V8h1zm2 10h-1v-1h1zm0-4h-1v-1h1zm0-4h-1v-1h1zm0-4h-1V6h1zm2 10h-1v-1h1zm0-4h-1v-1h1zm0-4h-1V8h1zm2 10h-1v-1h1zm0-4h-1v-1h1zm0-4h-1v-1h1zm0-4h-1V6h1zm2 10h-1v-1h1zm0-4h-1v-1h1zm0-4h-1V8h1z"/>
</svg>

<!-- Playlist (ph:playlist-fill) -->
<svg v-if="icon === 'playlist'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M208 32H48a16 16 0 0 0-16 16v160a16 16 0 0 0 16 16h160a16 16 0 0 0 16-16V48a16 16 0 0 0-16-16M64 72h128a8 8 0 0 1 0 16H64a8 8 0 0 1 0-16m0 48h72a8 8 0 0 1 0 16H64a8 8 0 0 1 0-16m40 64H64a8 8 0 0 1 0-16h40a8 8 0 0 1 0 16m103.59-53.47a8 8 0 0 1-10.12 5.06L184 131.1V176a24 24 0 1 1-16-22.62V120a8 8 0 0 1 10.53-7.59l24 8a8 8 0 0 1 5.06 10.12"/>
</svg>

<!-- Normalize / Waveform (ph:waveform-fill) -->
<svg v-if="icon === 'normalize'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M216 40H40a16 16 0 0 0-16 16v144a16 16 0 0 0 16 16h176a16 16 0 0 0 16-16V56a16 16 0 0 0-16-16M72 152a8 8 0 0 1-16 0v-48a8 8 0 0 1 16 0Zm32 32a8 8 0 0 1-16 0V72a8 8 0 0 1 16 0Zm32-16a8 8 0 0 1-16 0V88a8 8 0 0 1 16 0Zm32-16a8 8 0 0 1-16 0v-48a8 8 0 0 1 16 0Zm32 8a8 8 0 0 1-16 0V96a8 8 0 0 1 16 0Z"/>
</svg>

<!-- Edit in the Record Editor (material-symbols:edit-audio) -->
<svg v-if="icon === 'edit-audio'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="m6 22l-4-4l4-4l1.425 1.4l-1.6 1.6h12.35L16.6 15.4L18 14l4 4l-4 4l-1.425-1.4l1.6-1.6H5.825L7.4 20.6zm5-9V1h2v12zm-4-2V3h2v8zm8 0V3h2v8zM3 8.5v-3h2v3zm16 0v-3h2v3z"/>
</svg>

<!-- Folders (ph:folders-fill) -->
<svg v-if="icon === 'folders'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M224 64h-69.33l-27.74-20.8a16.12 16.12 0 0 0-9.6-3.2H72a16 16 0 0 0-16 16v16H40a16 16 0 0 0-16 16v112a16 16 0 0 0 16 16h152.89A15.13 15.13 0 0 0 208 200.89V184h16.89A15.13 15.13 0 0 0 240 168.89V80a16 16 0 0 0-16-16m0 104h-16v-56a16 16 0 0 0-16-16h-69.33L94.93 75.2a16.12 16.12 0 0 0-9.6-3.2H72V56h45.33l29.87 22.4A8 8 0 0 0 152 80h72Z"/>
</svg>

<!-- GIF / image (mdi:file-gif-box) -->
<svg v-if="icon === 'gif'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m-4.5 11.25h-1.1v-4.5h1.1zm-3.1-1.76c-.2.2-.45.31-.76.31c-.55 0-1-.45-1-1v-1.6c0-.55.45-1 1-1c.31 0 .56.11.76.31l.74-.74C11.64 6.27 11.09 6 10.4 6c-1.38 0-2.5 1.12-2.5 2.5v1.6c0 1.38 1.12 2.5 2.5 2.5c.69 0 1.24-.27 1.74-.77zM18 14.25h-3.5V9.75H16v1.6h1.25v.9H16v2z"/>
</svg>
<svg v-if="icon === 'audio-file'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M6 22q-.825 0-1.412-.587T4 20V4q0-.825.588-1.412T6 2h7.175q.4 0 .763.15t.637.425l4.85 4.85q.275.275.425.638t.15.762V20q0 .825-.587 1.413T18 22zm7-14q0 .425.288.713T14 9h4l-5-5zm-2.25 11q.95 0 1.6-.65t.65-1.6V13h2q.425 0 .713-.288T16 12t-.288-.712T15 11h-2q-.425 0-.712.288T12 12v2.875q-.275-.2-.587-.288t-.663-.087q-.95 0-1.6.65t-.65 1.6t.65 1.6t1.6.65"/>
</svg>

<!-- Undo (material-symbols:undo-rounded) -->
<svg v-if="icon === 'undo'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M8 19q-.425 0-.712-.288T7 18t.288-.712T8 17h6.1q1.575 0 2.738-1T18 13.5T16.838 11T14.1 10H7.8l1.9 1.9q.275.275.275.7t-.275.7t-.7.275t-.7-.275L4.7 9.7q-.15-.15-.213-.325T4.426 9t.063-.375T4.7 8.3l3.6-3.6q.275-.275.7-.275t.7.275t.275.7t-.275.7L7.8 8h6.3q2.425 0 4.163 1.575T20 13.5t-1.737 3.925T14.1 19z"/>
</svg>

<!-- Redo (material-symbols:redo-rounded) -->
<svg v-if="icon === 'redo'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M16.2 10H9.9q-1.575 0-2.738 1T6 13.5T7.163 16T9.9 17H16q.425 0 .713.288T17 18t-.288.713T16 19H9.9q-2.425 0-4.163-1.575T4 13.5t1.738-3.925T9.9 8h6.3l-1.9-1.9q-.275-.275-.275-.7t.275-.7t.7-.275t.7.275l3.6 3.6q.15.15.213.325t.062.375t-.062.375t-.213.325l-3.6 3.6q-.275.275-.7.275t-.7-.275t-.275-.7t.275-.7z"/>
</svg>

<!-- Full view (material-symbols:fullscreen-rounded) -->
<svg v-if="icon === 'fullscreen'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M5 19h2q.425 0 .713.288T8 20t-.288.713T7 21H4q-.425 0-.712-.288T3 20v-3q0-.425.288-.712T4 16t.713.288T5 17zm14 0v-2q0-.425.288-.712T20 16t.713.288T21 17v3q0 .425-.288.713T20 21h-3q-.425 0-.712-.288T16 20t.288-.712T17 19zM5 5v2q0 .425-.288.713T4 8t-.712-.288T3 7V4q0-.425.288-.712T4 3h3q.425 0 .713.288T8 4t-.288.713T7 5zm14 0h-2q-.425 0-.712-.288T16 4t.288-.712T17 3h3q.425 0 .713.288T21 4v3q0 .425-.288.713T20 8t-.712-.288T19 7z"/>
</svg>

<!-- Leave full view (material-symbols:fullscreen-exit-rounded) -->
<svg v-if="icon === 'fullscreen-exit'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M6 18H4q-.425 0-.712-.288T3 17t.288-.712T4 16h3q.425 0 .713.288T8 17v3q0 .425-.288.713T7 21t-.712-.288T6 20zm12 0v2q0 .425-.288.713T17 21t-.712-.288T16 20v-3q0-.425.288-.712T17 16h3q.425 0 .713.288T21 17t-.288.713T20 18zM6 6V4q0-.425.288-.712T7 3t.713.288T8 4v3q0 .425-.288.713T7 8H4q-.425 0-.712-.288T3 7t.288-.712T4 6zm12 0h2q.425 0 .713.288T21 7t-.288.713T20 8h-3q-.425 0-.712-.288T16 7V4q0-.425.288-.712T17 3t.713.288T18 4z"/>
</svg>

<!-- Trim to selection (material-symbols:crop-rounded) -->
<svg v-if="icon === 'trim'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M17 22v-3H7q-.825 0-1.412-.587T5 17V7H2q-.425 0-.712-.288T1 6t.288-.712T2 5h3V2q0-.425.288-.712T6 1t.713.288T7 2v15h15q.425 0 .713.288T23 18t-.288.713T22 19h-3v3q0 .425-.288.713T18 23t-.712-.288T17 22m0-7V7H9V5h8q.825 0 1.413.588T19 7v8z"/>
</svg>

<!-- Save as file (material-symbols:save-rounded) -->
<svg v-if="icon === 'save'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h11.175q.4 0 .763.15t.637.425l2.85 2.85q.275.275.425.638t.15.762V19q0 .825-.587 1.413T19 21zm9.125-3.875Q15 16.25 15 15t-.875-2.125T12 12t-2.125.875T9 15t.875 2.125T12 18t2.125-.875M7 10h7q.425 0 .713-.288T15 9V7q0-.425-.288-.712T14 6H7q-.425 0-.712.288T6 7v2q0 .425.288.713T7 10"/>
</svg>

<!-- Fit to width (material-symbols:fit-width-rounded) -->
<svg v-if="icon === 'fit'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M3 20V4q0-.425.288-.712T4 3t.713.288T5 4v16q0 .425-.288.713T4 21t-.712-.288T3 20m16 0V4q0-.425.288-.712T20 3t.713.288T21 4v16q0 .425-.288.713T20 21t-.712-.288T19 20m-7.712-7.287Q11 12.425 11 12t.288-.712T12 11t.713.288T13 12t-.288.713T12 13t-.712-.288m-4 0Q7 12.426 7 12t.288-.712T8 11t.713.288T9 12t-.288.713T8 13t-.712-.288m8 0Q15 12.426 15 12t.288-.712T16 11t.713.288T17 12t-.288.713T16 13t-.712-.288"/>
</svg>

<!-- Play (material-symbols:play-arrow-rounded) -->
<svg v-if="icon === 'play-arrow'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"/>
</svg>

<!-- Stop (material-symbols:stop-rounded) -->
<svg v-if="icon === 'stop-square'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M6 16V8q0-.825.588-1.412T8 6h8q.825 0 1.413.588T18 8v8q0 .825-.587 1.413T16 18H8q-.825 0-1.412-.587T6 16"/>
</svg>

<!-- Add to the list of clips (material-symbols:playlist-add-rounded) -->
<svg v-if="icon === 'add-clip'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h5q.425 0 .713.288T10 15t-.288.713T9 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h9q.425 0 .713.288T14 11t-.288.713T13 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h9q.425 0 .713.288T14 7t-.288.713T13 8zm12.288 11.713Q16 19.425 16 19v-3h-3q-.425 0-.712-.288T12 15t.288-.712T13 14h3v-3q0-.425.288-.712T17 10t.713.288T18 11v3h3q.425 0 .713.288T22 15t-.288.713T21 16h-3v3q0 .425-.288.713T17 20t-.712-.288"/>
</svg>

<!-- Look again (material-symbols:refresh-rounded) -->
<svg v-if="icon === 'refresh'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" :class="[customClass]" @click="$emit('triggered', icon)">
  <path class="cls-1" d="M12 20q-3.35 0-5.675-2.325T4 12t2.325-5.675T12 4q1.725 0 3.3.712T18 6.75V5q0-.425.288-.712T19 4t.713.288T20 5v5q0 .425-.288.713T19 11h-5q-.425 0-.712-.288T13 10t.288-.712T14 9h3.2q-.8-1.4-2.187-2.2T12 6Q9.5 6 7.75 7.75T6 12t1.75 4.25T12 18q1.7 0 3.113-.862t2.187-2.313q.2-.35.563-.487t.737-.013q.4.125.575.525t-.025.75q-1.025 2-2.925 3.2T12 20"/>
</svg>

</template>

<script>
let addMaskSeq = 0
export default {
    props: {
        icon: {
            type: String,
            required: false,
            default: 'upload'
        },
        customClass: {
            // A class string, or an array or object as :class takes it.
            type: [String, Array, Object],
            required: false,
            default: ''
        }
    },
    emits: ['triggered'],
    data() {
        return {
            addMaskId: `sn-icon-park-add-${++addMaskSeq}`,
        }
    },
}
</script>
