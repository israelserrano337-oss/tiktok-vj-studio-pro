# TikTok VJ Studio Pro

Visuales 3D reactivos a la música para vídeos verticales 9:16 (Electron + Three.js). 12 ecualizadores 3D, 6 mallas, paletas propias para cada uno, exportación a MP4 (H.264 + AAC) 720×1280.

## Uso
- Carga una canción (MP3/WAV/OGG) o usa el Beat Synth.
- Elige el inicio de la música haciendo clic en la onda, y la duración (15/30/45/60 s, pista completa o manual).
- Exporta desde la pestaña **Export**. La grabación es en tiempo real (MediaRecorder): a 30 FPS salen entre 26 y 30 fotogramas efectivos en un i5-5200U.

## Desarrollo
Requiere Node 22+. Instala `electron`, `electron-builder`, `three` y `vite` con las versiones de `package.json`.

```powershell
npm run build        # Vite -> dist/
npm start            # Electron
npm run test:e2e     # prueba real en Electron (74 comprobaciones)
npm run dist         # instalador NSIS + portable en release/
node scripts/make-icon.mjs   # regenera el icono 3D
node scripts/sheet.mjs       # hoja de contactos y cobertura del encuadre
```

Las pruebas usan `ffprobe`/`ffmpeg` (ruta configurada en `scripts/e2e.mjs`) para verificar las exportaciones.

## Notas
- Sin red: todo (Three.js incluido) va empaquetado. CSP estricta, `contextIsolation` y `sandbox` activos.
- El GUID del instalador (`nsis.guid`) se mantiene para actualizar en sitio la versión 1.0.1 original.
