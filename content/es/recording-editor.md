---
title: Editor de grabación
description: Captura micrófono o audio del PC, edita el clip y suéltalo en tu tablero.
order: 6
---

# Editor de grabación

Graba un clip dentro de SoundNinja, recórtalo e impórtalo a una pestaña o guárdalo como archivo. Abre el editor con el botón **Grabar** en la barra del reproductor.

![Una grabación en el editor con una selección y dos clips preparados](/docs/record-editor.webp)

## Elegir una entrada

En **Ajustes → Audio**:

- **Dispositivos de entrada** — micrófono
- **Dispositivos de salida (audio del PC)** — loopback de lo que reproduce el PC
- **Volumen de entrada** — ganancia de captura del 0 % al 200 %

El botón Grabar usa el dispositivo que eliges aquí.

## Editar la toma

- Arrastra sobre la forma de onda para seleccionar, haz clic para colocar el cursor y desplázate para ampliar. Debajo se ve la grabación entera en pequeño.
- **Pantalla completa** (F) deja solo la forma de onda y sus herramientas.
- Teclas: Espacio reproduce, I y O ponen el inicio y el final de la selección, las flechas mueven el cursor.
- Recortar a la selección o eliminarla, normalizar, reducir el ruido.
- Deshacer y rehacer varios pasos.

## Guardar o importar

1. Añade la grabación completa o una selección a la lista de clips y ponle nombre a cada uno.
2. Elige pestaña y grupo debajo de la lista. **Nueva pestaña…** y **Grupo nuevo…** los crean al momento.
3. Pulsa **Importar**.

**Guardar como archivo…** escribe la grabación, la selección o un clip en un archivo WAV. No se añade nada al tablero.

## Separación de stems (opcional)

Las builds oficiales de Windows, macOS y Linux incluyen la función **stems**. El Record Editor puede conservar **voces** o **música**. Hay dos modelos para ello, y puedes cambiar entre ellos en el menú **Stems** y en los ajustes:

| Modelo | Ideal para | Tamaño |
| --- | --- | --- |
| **BS-RoFormer** | La mejor calidad. Tarda más y necesita de 3 a 9 GB de memoria libre. | 166 MB |
| **Demucs v4** | Mucho más rápido, también en equipos poco potentes. Solo para uso no comercial (CC BY-NC). | 169 MB |

Abre **Stems** y elige qué conservar. Una barra muestra el progreso y el tiempo restante aproximado, y **Cancelar** lo detiene. Los clips cortos tardan segundos.

![El menú Stems con Conservar voces, Conservar instrumental y la elección del modelo](/docs/stems-menu.webp)

Los modelos **no** forman parte de Sound Ninja. Descárgalos en **Ajustes → Rendimiento y almacenamiento → Separación de stems**, acepta el aviso del primer arranque o márcalos en el instalador de Windows.

![Los dos modelos de stems y qué hace el cálculo, en los ajustes](/docs/stems-settings.webp)

En esos mismos ajustes eliges qué hace el cálculo: **Automático** prueba tu tarjeta gráfica en la primera separación y la usa si calcula bien y es más rápida que el procesador. También puedes fijar el número de hilos del procesador. Los Mac con procesador Intel usan siempre el procesador.

Las builds personalizadas desde código necesitan un flag extra (`tauri:serve:stems` / `tauri:build:stems`).
