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

## Convertir un proyecto existente

1. Abre el proyecto y elige **Archivo → Convertir en proyecto de carpeta**.
2. Copia los sonidos al proyecto o enlázalos. En ningún caso se mueven tus archivos originales.
3. Elige la carpeta. Si no es la del propio proyecto, obtienes una copia y el proyecto antiguo se queda como está.

![El diálogo pregunta si copiar o enlazar los sonidos](/docs/convert.webp)

## Enlaces

Un sonido que está en varias pestañas existe una sola vez. Las otras pestañas tienen un pequeño archivo `.snlink` que apunta a él. Las carpetas y los sonidos de otro sitio, por ejemplo de otro disco, se pueden enlazar igual al importarlos.

## Mover, respaldar, compartir

Copia la carpeta entera. La copia funciona por sí sola, también en otro ordenador. Los sonidos enlazados desde fuera no forman parte de ella.
