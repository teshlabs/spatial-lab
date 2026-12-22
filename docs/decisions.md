# Decisions

Choices made while building, with the reason for each.

## Hosting: GitHub Pages
The build is static, so any host works. Pages is free for a public repository, needs no new account
or key, and deploys from the same workflow that runs the tests. The workflow pushes the built site
to the `gh-pages` branch.

## Toolchain: Emscripten 7.0.5, standalone WebAssembly
The engine is built as a plain `.wasm` file with no JavaScript glue, so the audio thread and the
export worker can load the same bytes and call the same C functions.

## Interface: Svelte 5, TypeScript, Vite
Small download and little code between a touch and the screen.
