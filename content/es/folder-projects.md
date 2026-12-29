---
title: Proyectos de carpeta
description: "Un tablero que es una carpeta normal: las pestañas son carpetas y los sonidos, archivos."
order: 3.5
---

# Proyectos de carpeta

Un proyecto de carpeta lo guarda todo en una sola carpeta. Lo que cambias en la app cambia en la carpeta, y al revés.

![A la izquierda la carpeta del proyecto, a la derecha su tablero](/docs/folder-project.webp)

## Qué hay en cada sitio

- `project.sninja` — el archivo del proyecto
- `sounds` — cada carpeta es una pestaña y cada carpeta dentro de una pestaña es un grupo
- `gifs` — las imágenes de los botones
- `.trash` — lo que has eliminado en la app

Copia un archivo de audio en la carpeta de una pestaña y aparece su botón. Renombra una pestaña y su carpeta cambia de nombre.

## Crear uno

**Archivo → Nuevo proyecto** pide una carpeta y la prepara.

## Proyectos de versiones anteriores

Cada proyecto tiene ahora su propia carpeta. Cuando abres un proyecto de una versión anterior, la app pregunta una sola vez:

1. Elige el nombre y el lugar de la carpeta.
2. Copia los sonidos en ella (**Copiar**) o enlázalos donde están (**Enlazar**). El diálogo dice cuánto espacio ocupa una copia.
3. Pulsa **Crear carpeta**.

El archivo del proyecto antiguo y tus sonidos originales se quedan como están. Si vuelves a abrir el archivo antiguo, la app te ofrece la carpeta que ya tienes.

![El diálogo pide el nombre de la carpeta y si copiar o enlazar los sonidos](/docs/convert.webp)

**Archivo → Guardar como** también crea una carpeta, con todos los sonidos y las imágenes. **Editar → Abrir carpeta del proyecto** muestra la carpeta del proyecto abierto.

## Enlaces

Un sonido que está en varias pestañas existe una sola vez. Las otras pestañas tienen un pequeño archivo `.snlink` que apunta a él. Las carpetas y los sonidos de otro sitio, por ejemplo de otro disco, se pueden enlazar igual al importarlos.

## Mover, respaldar, compartir

Copia la carpeta entera. La copia funciona por sí sola, también en otro ordenador. Los sonidos enlazados desde fuera no forman parte de ella.
