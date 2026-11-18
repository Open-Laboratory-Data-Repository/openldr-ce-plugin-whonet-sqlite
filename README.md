# whonet-sqlite

An OpenLDR CE plugin that reads a WHONET SQLite file and turns its isolates into FHIR R4
resources: Patient, Specimen, Observation and ServiceRequest. It runs in CE's sandbox as wasm.

It gives CE two ways in:

- `convert`, used by `openldr ingest <file> --plugin whonet-sqlite`.
- A workflow node, **WHONET → items**, which takes the file's bytes and gives FHIR resources or the
  parsed rows.

Until 2026-11-18 this code lived in OpenLDR CE under `wasm/whonet-sqlite`. The plugin SDK still lives
in CE; `Cargo.toml` pins it to one CE commit.

## Build

SQLite is compiled into the wasm, so the build needs the Rust `wasm32-wasip1` target, clang and a
WASI sysroot.

```bash
CLANG_BIN=/usr/bin WASI_SYSROOT=/usr node scripts/build.mjs
```

This writes `dist/plugin.wasm` and an unsigned `dist/manifest.json`.

## Test

```bash
cargo test
```

## Release

1. Set the version in `Cargo.toml`, then build.
2. Sign on the machine that holds the reference publisher key, from an OpenLDR CE checkout:
   `openldr artifact pack <dist folder> --key <path to the .priv file> --out <signed folder>`.
   Never open or copy the key file.
3. Add the signed folder to the marketplace repository as `bundles/whonet-sqlite-<version>/` and
   point `index.json` at it, on a branch. Prove a clean install on a test CE, then push.
