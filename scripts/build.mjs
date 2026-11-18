// Builds the whonet-sqlite plugin: the wasm and the artifact manifest, both into dist/.
// Run from the root of this repository with `node scripts/build.mjs`.
//
// SQLite is compiled into the wasm (rusqlite "bundled"), so the build needs clang and a WASI
// sysroot. On Linux with the distro packages: CLANG_BIN=/usr/bin WASI_SYSROOT=/usr. On Windows the
// defaults below match LLVM from winget and the wasi-sdk sysroot under ~/.wasi-sdk.
//
// Sign the result on the machine that holds the reference publisher key, from an OpenLDR CE checkout:
//   openldr artifact pack dist --key <path to the .priv file> --out <signed folder>
import { execSync } from 'node:child_process';
import { mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

const root = process.cwd();
const id = 'whonet-sqlite';
const outDir = join(root, 'dist');

const clangBin = process.env.CLANG_BIN ?? (process.platform === 'win32' ? 'C:\\Program Files\\LLVM\\bin' : '/usr/bin');
const wasiSysroot = process.env.WASI_SYSROOT
  ?? (existsSync('/usr/lib/wasm32-wasip1') ? '/usr' : join(homedir(), '.wasi-sdk', 'wasi-sysroot-33.0+m'));
if (!existsSync(wasiSysroot)) {
  process.stderr.write(`WASI sysroot not found at ${wasiSysroot}. Install the wasi-sdk sysroot or set WASI_SYSROOT.\n`);
  process.exit(1);
}
const env = {
  ...process.env,
  PATH: `${clangBin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`,
  CC_wasm32_wasip1: process.env.CC_wasm32_wasip1 ?? 'clang',
  AR_wasm32_wasip1: process.env.AR_wasm32_wasip1 ?? 'llvm-ar',
  WASI_SYSROOT: wasiSysroot,
};

execSync('cargo build --release --target wasm32-wasip1', { cwd: root, stdio: 'inherit', env });

const built = join(root, 'target', 'wasm32-wasip1', 'release', 'whonet_sqlite.wasm');
mkdirSync(outDir, { recursive: true });
const staged = join(outDir, 'plugin.wasm');
copyFileSync(built, staged);
const sha = createHash('sha256').update(readFileSync(staged)).digest('hex');
const ver = (readFileSync(join(root, 'Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m) || [])[1];
if (!ver) throw new Error('no version found in Cargo.toml');

// The unsigned artifact manifest. `openldr artifact pack` fills the publisher key fingerprint and
// the signature. emit-fhir is enforced at persist, so it must list every type the plugin emits.
const manifest = {
  schemaVersion: 1,
  type: 'plugin',
  id,
  version: ver,
  description: 'WHONET SQLite -> FHIR R4 AMR reference plugin',
  readme: '',
  license: 'Apache-2.0',
  publisher: { id: 'openldr-ref', name: 'OpenLDR Reference Publisher', keyFingerprint: '0'.repeat(64) },
  compatibility: { ceVersion: '*' },
  capabilities: [
    { kind: 'read-input', formats: ['sqlite'] },
    { kind: 'emit-fhir', resourceTypes: ['Patient', 'Specimen', 'Observation', 'ServiceRequest'] },
  ],
  payload: {
    kind: 'plugin',
    pluginKind: 'source',
    wasmSha256: sha,
    entrypoint: 'convert',
    entrypoints: ['wf_convert'],
    // SQLite (bundled, wasm32-wasip1) imports wasi_snapshot_preview1, so the sandbox must enable WASI.
    wasi: true,
    limits: { memoryMb: 256, timeoutMs: 30000 },
    workflowNodes: [
      {
        id: 'convert', label: 'WHONET → items', kind: 'transform', entrypoint: 'wf_convert', abi: 'bytes', binaryField: 'file',
        capabilities: [],
        ports: { inputs: [{ name: 'file' }], outputs: [{ name: 'out' }] },
        config: [
          { key: 'output', label: 'Output', type: 'select', required: true, default: 'fhir',
            options: [{ value: 'fhir', label: 'FHIR resources' }, { value: 'rows', label: 'Parsed rows' }] },
        ],
      },
    ],
  },
};
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`staged ${outDir}/ (wasm ${sha.slice(0, 12)}) + manifest.json\n`);
