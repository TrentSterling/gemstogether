# Private room rejoin over native Chromium WebRTC

This opt-in fixture does not join, contact, or test a production room or relay. It uses fresh muted Chromium profiles, one bound loopback-only WebSocket tracker that forwards one offer/answer per pair, unmodified npm Trystero Torrent 0.21.0 modules, and real encrypted native RTC data channels with empty ICE-server lists. The fixture injects only the locally hosted module and relay/ICE configuration; app protocol, board sync, room handling and motion run from the supplied game checkout. The guest uses a mobile viewport and emulated browser touch, not an Android WebView/tablet. The offline event comes from Chrome CDP; the native guest channel is explicitly closed to make the transport loss deterministic. No off-LAN, production discovery or TURN claim.

From a scratch working directory, place tools dependencies in a dedicated absolute path outside the product checkout. Acquire the two exact npm tarballs (the runner checks SHA-256):
- https://registry.npmjs.org/trystero/-/trystero-0.21.0.tgz saved as trystero-0.21.0.tgz, extract at the dependency root (package/src/torrent.js).
- https://registry.npmjs.org/ws/-/ws-8.18.3.tgz saved as ws.tgz, extract under ws with --strip-components=1 (ws/wrapper.mjs).

With Node 22+ and a locally installed Chrome, run node <checkout>/tests/private-real-rtc.mjs <game-root> <dependency-root> <receipt-label>. The file <dependency-root>/<receipt-label>.json contains content hashes, channel stats, game snapshots, and clean-exit receipts. Browser profiles and launch logs are created by the existing release driver in tools/out under the working directory. On pre-fix game bb5f161 the first real connection passes, but after going offline the visible status is "Host disconnected", not "Offline / solo available". On 2312372, check the latter and continue: host changes its board while the guest is offline; the guest automatically rejoins the same code with a fresh native connection, recovers the exact host board, and sends a touch move that settles with equal hashes on both peers.

The localhost tracker is intentionally a minimal fixture, not a deployable tracker or a replacement for the production Torrent relays. Real browser-to-Android and off-LAN split-network tests remain distinct.

## Optional signed-asset cold restart check

Extract only the six files under assets/game/ from the signed Dev APK into a dedicated directory; keep their exact bytes and record the APK SHA-256. Pass that directory as the fourth positional argument after the receipt label. The desktop uses the pinned game checkout; the emulated mobile guest uses those exact embedded web files from an isolated localhost route. The original warm loss/rejoin checks still run first. Then close the guest browser gracefully, prove another process is using the same isolated profile and retained local storage, confirm solo boot without automatic room join, explicitly rejoin the surviving host by the same private code, and prove another touch move settles on both boards. The receipt records each HTML SHA-256, retained-profile evidence and browser shutdowns.

This is a Chromium process restart and browser asset-parity check, not Android WebView, Android force-stop, production discovery or off-LAN/relay qualification. The private room and tracker stay on loopback; neither real accounts nor user saves are accessed.
