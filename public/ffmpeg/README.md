# FFmpeg.wasm library (served as is)

These files are an unmodified copy of `node_modules/@ffmpeg/ffmpeg/dist/esm/*.js`
(@ffmpeg/ffmpeg 0.12.15). They are served from `public/` and loaded at runtime
with `import(/* webpackIgnore: true */ ...)` in `src/capture/CameraCapture.js`.

Why: when webpack bundles the library, it rewrites the library's
`new Worker(...)` and dynamic `import()` calls, and loading fails in the
browser with "Cannot find module". Served unbundled, the browser handles them
natively.

After upgrading @ffmpeg/ffmpeg, copy the files again:

    cp node_modules/@ffmpeg/ffmpeg/dist/esm/*.js public/ffmpeg/
