# Paperclipper

Run a personal [Paperclip](https://github.com/paperclipai/paperclip) workspace in an Electron window. The standard build includes the board, local server, database, migrations and host runner. It uses installed agent CLIs. You can also build a copy with selected provider binaries.

## Try it on Mac

1. Open a successful [Mac desktop run](https://github.com/EyePair/paperclipper/actions/workflows/mac.yml). Download the `Paperclipper-mac-arm64` artifact for Apple Silicon.
2. Extract the artifact, open the disk image and drag Paperclipper into Applications. These are development builds with a local ad hoc signature. Apple has not notarized them. If macOS blocks a download, build from source on your Mac.
3. Launch the app and create a company for your personal projects. The first launch initializes PostgreSQL. Choose a CLI-based agent you have installed and authenticated, or configure a provider in Paperclip. A bundled executable still needs credentials.

Closing the last window on macOS leaves the server running. Reopen from the Dock or use Command-Q to shut down. The Workspace menu reveals the data folder and server log. There is no automatic updater.

### Local data and trust

The default Mac home is `~/Library/Application Support/Paperclipper/paperclip`. It has its own database and keys, separate from a standalone Paperclip installation. The app applies upstream migrations automatically. Quit and back up the entire folder, including its keys, before changing versions.

Paperclip runs in local trusted mode on IPv4 loopback, starting at port 3100. Other local processes can reach the board. Use it on a trusted single-user machine and keep the ports private. Agent processes can access their configured working directories and send data to their providers. The app turns off Paperclip telemetry and does not inherit arbitrary API keys or database configuration from the parent shell.

## Build from source

Use Node.js 24.11 or newer and npm on the target machine. On Apple Silicon, use native arm64 Node.js and the system signing and disk image utilities. No global installation of Paperclip is needed.

```sh
npm ci --ignore-scripts
npm test
npm run prepare:runtime
npm run smoke
npm start
```

Quit the app, then run `npm run package`. On macOS this creates a development DMG in `out/` for Apple Silicon. The accompanying JSON records file sizes in bytes and the DMG SHA-256. The `savedBytes` section breaks down the reduction in uncompressed runtime files by category.

### Include selected providers

After staging and before packaging, run one of these commands to add the corresponding upstream native packages to your local build.

```sh
npm run providers -- codex
npm run providers -- claude
npm run providers -- codex claude
```

The build reads platform-specific versions and SHA-512 digests from the runtime lock. Bundled tools take precedence over local commands. Review each provider's terms before distributing a custom build. Run `npm run stage` to return to the small build.

For installed tools, Paperclipper checks the inherited PATH and common Homebrew, local bin and Bun directories. Use an absolute command path if a login shell or version manager supplies the CLI. Select a CLI engine when using external commands. Engines that require a specific packaged provider, remote Linux runners and providers outside the selected set may be unavailable.

## Size and architecture

- Electron launches a supervised child using its own Node runtime. No second Node distribution is included. The server reports its selected port over IPC and the app checks health before loading the UI.
- The renderer is sandboxed with no Node access. External HTTPS links require confirmation and open in the system browser.
- The upstream database uses PostgreSQL-specific migrations, queries and notifications. The app ships embedded PostgreSQL. A SQLite port would require maintaining a different database layer.
- Staging selects one runner, strips declarations, tests and source maps, and keeps only the target CPU slice of universal Mac PostgreSQL binaries. The build verifies the runner digest and restores relative library links.
- Staging removes third-party TypeScript sources, documentation, examples, foreign Bare prebuilds and unused Three.js, Cursor and OpenTelemetry builds. esbuild compacts whitespace in large server JavaScript files. The original installation in `runtime/node_modules` remains intact.
- `scripts/bundle.mjs` collects static imports from the server and bundles selected AI, AWS, chat, authentication and utility libraries as shared ESM chunks. It preserves native packages, worker paths and dependencies used by other packages. Review the selection and dynamic imports when upgrading Paperclip. The build report lists the bundle size and net reduction in `savedBytes.bundle`.
- After bundling, `scripts/compact-dependencies.mjs` minifies remaining library JavaScript and compacts ACP schemas. Cursor's CommonJS entry points load the same ESM build as the desktop adapter. Both Claude Node SDK versions stay in place. The unused Claude browser and bridge entry points are omitted, so recheck these imports when updating Paperclip or its SDKs.
- Keep the ICU data library with PostgreSQL. Both `initdb` and `postgres` link to ICU libraries that depend on it.
- The upstream server bundles a Claude SDK version that conflicts with an internal adapter's npm metadata. The runtime install uses `npm install --no-save` with lifecycle scripts disabled and checks the installed registry package integrities against the committed lock. Target-native packages use their own lock. The guarded changes in `scripts/port.mjs` restrict database startup and interface discovery to loopback.
- `npm run smoke` loads all bundled entry points and tests provider factories offline. It also checks the Cursor, Claude and Codex adapters and compares both ACP launcher hashes with the runner profiles. It uses temporary data, checks the board and an asset, creates a company, then restarts the server and checks persistence. It makes no agent calls.

### Platform scope

Apple Silicon is the only supported Mac target. Linux x64 has a directory build and a backend smoke test. Windows x64 has dependency selection and packaging scaffolding. The pinned server lacks a Windows runner daemon. Windows support, Linux installers, remote deployments and signed public releases are outside this first build.

## License

The desktop host is Apache-2.0. Paperclip is separately licensed under MIT, reproduced in [PAPERCLIP-LICENSE](PAPERCLIP-LICENSE). Electron and third-party packages retain their own licenses.
