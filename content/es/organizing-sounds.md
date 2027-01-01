---
title: Organizar sonidos
description: Etiquetas, filtros, pestañas, grupos, orden, selección múltiple, volumen y atajos.
order: 4
---

# Organizar sonidos

SoundNinja está hecho para bibliotecas grandes. **Etiquetas y filtros**, pestañas, búsqueda, selección múltiple y atajos — el clip que necesitas está a un clic (o una tecla).

## Pestañas

- Añade una pestaña con **Añadir pestaña**. Dale un color para escanear la barra rápido.
- La vista **Todos** muestra cada sonido de todas las pestañas.
- Un sonido puede pertenecer a **una o más pestañas**. Clic derecho en un sonido y usa **Mover a pestaña** para asignarlo.

Las transiciones de pestaña están en **Ajustes → Apariencia → Interfaz**: Slide, Fade, Botones uno a uno, o Ninguna.

![La pestaña Memes con los grupos Classics y Animals](/docs/tabs.webp)

## Grupos

Un grupo es un marco con nombre para los sonidos que van juntos.

- Clic derecho en el espacio vacío del tablero para **Añadir grupo**. Clic derecho en su nombre para renombrarlo, colorearlo o quitarlo.
- Arrastra un grupo por su nombre y sus sonidos se mueven con él. Suelta sonidos dentro o sácalos.
- Define el color del borde, del nombre y del fondo y la alineación de los botones, o usa el valor por defecto de la pestaña.

### Uno al lado del otro

Tira del borde derecho de un grupo para estrecharlo. Los demás grupos llenan el espacio de al lado sin huecos. Un doble clic en el borde vuelve a automático. Lo mismo está en el menú del clic derecho, en **Ancho**. En una ventana estrecha o en el móvil, los grupos van uno debajo del otro.

### Contraer

Haz clic en el nombre de un grupo para contraerlo y otra vez para abrirlo. Contraído sigue mostrando cuántos sonidos tiene y si alguno está sonando. Arrastra un sonido encima y se abre. **Contraer todos los grupos** y **Expandir todos los grupos** están en el menú del clic derecho. El proyecto recuerda lo que está contraído.

## Etiquetas

Las etiquetas cruzan las pestañas. Un sonido puede tener varias, y sus nombres se ven en los botones.

1. Abre **Buscar** en la barra lateral. Los filtros se abren junto al tablero.
2. Pulsa **Editar etiquetas** y añade, renombra, recolorea o elimina etiquetas. **Listo** cierra la lista.
3. Clic derecho en un sonido → **Etiquetas** y marca las que quieras.

![El editor de etiquetas junto al tablero](/docs/tags.webp)

Puedes ocultar los nombres de los botones en **Ajustes → Apariencia → Botones** (**Mostrar insignias de etiquetas**).

Filtrar por etiqueta o tipo de archivo y ordenar el tablero: [Búsqueda y filtros](/docs/search).

## Reordenar

Activa arrastrar y soltar en **Ajustes → Controles → Comportamiento** (**Permitir reordenar arrastrando**). Luego arrastra sonidos y grupos a su sitio. Reordenar aplica con **Orden personalizado**.

### Colocar los botones libremente

Activa **Colocar los botones libremente** en **Ajustes → Controles → Comportamiento**. Los botones se quedan donde los sueltas y cada grupo conserva su propia disposición.

- Al arrastrar, un botón se ajusta a sus vecinos. Mantén pulsada la tecla **Alt** para evitarlo.
- Tira del borde inferior de un grupo para fijar su altura. Un doble clic vuelve a automático.
- Clic derecho en el espacio vacío del tablero → **Volver a alinear los botones** los devuelve a sus filas.

El proyecto guarda los lugares y las alturas. Si desactivas el ajuste, los botones se alinean como antes; si lo activas de nuevo, vuelven a su sitio. Durante una búsqueda y en la interfaz web, los botones van en filas.

### Botones más estrechos

Activa **Ajustar el ancho del botón al nombre** en **Ajustes → Apariencia → Botones**. Los botones con nombre corto se estrechan en lugar de dejar espacio vacío al lado.

## Selección múltiple

No hace falta activar nada antes. Mantén una tecla y haz clic:

- **Ctrl+clic** (**Cmd+clic** en macOS) añade o quita un sonido
- **Mayús+clic** selecciona todo desde el último sonido hasta este
- Con el teclado, **Ctrl+Intro** y **Mayús+Intro** hacen lo mismo en el sonido enfocado
- Clic en el tablero vacío para limpiar la selección. La selección múltiple termina sola

El botón **Selección múltiple** de la barra de navegación sigue funcionando. Entonces queda activa hasta que pulses **Listo**, un clic normal alterna un sonido y puedes arrastrar un **marco** en el espacio vacío del tablero.

### Cambiar varios a la vez

**Clic derecho en uno de los sonidos seleccionados.** El menú muestra cuántos hay seleccionados, y lo que elijas vale para todos: volumen, bucle, pestañas, etiquetas, grupo, colores, imagen de fondo y eliminar. Un guion en lugar de la marca significa que solo algunos tienen esa pestaña o etiqueta.

**Renombrar** abre una sola ventana para todos:

- **Uno a uno**: un campo por sonido, **Intro** pasa al siguiente
- **Numerados**: un nombre, numerado en el orden del tablero, por ejemplo «Tambor 1», «Tambor 2», «Tambor 3»

Cada cambio se deshace en un solo paso. Un clic derecho en un sonido fuera de la selección cambia solo ese.

La barra masiva muestra el recuento, más **Color**, **Mover a pestaña…**, **Mover a grupo…**, **Eliminar** y **Listo**.

En selección múltiple, cada botón muestra un **chip de ID de 8 caracteres**. Clic derecho en el chip para copiarlo, siempre que el sonido no sea uno de varios seleccionados.

## Volumen por sonido

Clic derecho → **Volumen**. Arrastra el control de 0 % a 100 %. **Doble clic** lo restablece a 100 %.

Se acumula con el volumen de salida maestro en Ajustes.

## Atajos e IDs de sonido

Cada sonido tiene un ID de 8 caracteres. Cópialo desde el menú contextual del botón (**Copiar ID**) o el chip de ID de la selección múltiple.

Abre **Ajustes → Controles → Disparadores de sonido** para vincular una tecla a un ID de sonido. Los atajos globales son opcionales. **Asignar atajo** en el menú contextual salta allí con el ID rellenado.

El mismo ID es el que [Bitfocus Companion](/docs/remote-control) usa para disparar un clip.

## Imágenes de fondo y colores

Clic derecho en un sonido para definir colores por botón o una imagen de fondo. Eso es independiente del [Theme Creator](/docs/theme-editor), que da estilo a todo el tablero.

El selector es un diálogo **Imagen de fondo** (PNG, JPEG, GIF, WebP):

- **Archivos locales** — añade carpetas, elige un archivo, busca por nombre, previsualiza la cuadrícula o quita una carpeta de la biblioteca
- **GifSnap** — busca GIFs en línea sin clave API. La primera visita pide aceptar las peticiones a GifSnap; los resultados se cachean para reducir tráfico. Ver [GifSnap](https://gifsnap.com).
- **KLIPY** — busca GIFs en línea. Pon tu propia clave API en **Ajustes → General → Integraciones**. La clave no se guarda en los archivos del proyecto.

Tras elegir, mueve y recorta la imagen en el botón.

## Quitar duplicados

El mismo archivo en dos botones ocupa el doble. **Archivo → Buscar sonidos duplicados** compara el contenido de todos los archivos de sonido, no sus nombres.

1. En cada grupo de archivos idénticos, elige el botón que se queda.
2. Pulsa **Combinar**. El botón aparece ahora en todas las pestañas y grupos de los demás, con sus etiquetas y atajos.

En un [proyecto de carpeta](/docs/folder-projects) los archivos sobrantes van a la carpeta `.trash` y los sustituyen enlaces. En los demás proyectos tus archivos se quedan como están. **Deshacer** lo recupera todo.

![El diálogo muestra dos pares de archivos idénticos y marca el botón que se queda](/docs/duplicates.webp)
