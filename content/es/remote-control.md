---
title: Control remoto
description: "Dispara SoundNinja desde el móvil, Bitfocus Companion o tu propio script en la red local."
order: 7
---

# Control remoto

SoundNinja puede escuchar en tu red local para que Bitfocus Companion (o cualquier cliente HTTP/WebSocket) reproduzca y detenga sonidos.

## Activar el servidor remoto

1. Abre **Ajustes → Remoto**.
2. Activa el servidor remoto. El puerto por defecto es **7331**.
3. Opcional: define un token. Los clientes deben enviarlo como Bearer token o `?token=`.
4. Copia la URL `http://IP:PORT`, o copia la IP del sistema desde **Ajustes → Acerca de**.

Windows puede mostrar un aviso del firewall la primera vez que arranca el servidor. Permite el acceso a la red privada.

![Los ajustes de control remoto con puerto, token y dirección](/docs/remote.webp)

## Móvil o tableta

El control web muestra tu tablero en un navegador de la misma red. No hay que instalar nada.

1. Abre **Ajustes → Remoto** y activa **Activar control web**.
2. Escanea el código QR o abre el enlace en el otro dispositivo.

Cualquiera de la red que tenga el enlace puede controlar el tablero. Un código de acceso nuevo deja fuera los enlaces antiguos.

## Bitfocus Companion

1. Instala [Bitfocus Companion](https://bitfocus.io/companion).
2. Descarga el módulo Companion desde la [página de descargas](/download#companion). Tiene su propia versión, aparte de la app, y aún no hay paquete en Companion Store.
3. En Companion: **Modules → Load module package** y elige el `.tgz`.
4. Añade una conexión **Sound Ninja**. Pega la IP del PC, el puerto y el token si definiste uno.

## Botones

Los presets muestran todos los sonidos por pestaña y grupo. Arrastra uno a una página. El botón muestra el nombre del sonido, toma su color y se pone verde mientras suena.

Renombra, colorea, añade o elimina sonidos en SoundNinja y Companion se actualiza solo. Ya no hace falta desactivar y activar la conexión. Se necesita la versión 1.1.0 del módulo; los colores y los grupos necesitan además SoundNinja 0.9.0.

Los botones de la versión 1.0.0 del módulo tienen un texto fijo. Arrastra otra vez su preset a la página o escribe la variable del sonido como texto.

## Acciones

- **Trigger Sound** — elige en el menú desplegable en vivo, o escribe un ID de sonido de 8 caracteres (las variables de Companion funcionan)
- **Stop Sound** — detiene un sonido en reproducción por ID
- **Stop All** — detiene todos los sonidos en reproducción

Copia un ID de sonido en SoundNinja desde el menú contextual del botón o el chip de ID de la selección múltiple.

## Feedbacks y variables

- **Sound Playing** — verdadero mientras ese ID de sonido está activo (úsalo para el color del botón)
- **Sound Colors** — el botón toma el color que el sonido tiene en SoundNinja
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — cuántos sonidos suenan
- `$(soundninja:last_triggered)` — último ID de sonido disparado
- `$(soundninja:sound_ID)` — nombre del sonido con ese ID, por ejemplo `$(soundninja:sound_a1b2c3d4)`

## API HTTP (avanzado)

Ruta base: `/api/v1`

- `GET /info` — nombre de la app, versión, protocolo, si se requiere un token
- `GET /sounds` — lista de sonidos (id, name, tabs, active, color)
- `GET /state` — sonidos, IDs que suenan ahora y las pestañas con sus grupos
- `POST /trigger` con `{ "id" }` — reproducir un sonido
- `GET /trigger/:id` — reproducir (fácil de probar en el navegador)
- `POST /stop` con `{ "id" }` opcional — detener un sonido o todos
- `GET /ws` — estado en vivo; enviar comandos trigger/stop de entrada
