# Socket.IO Local Load Test Results (200 Concurrent Connections)

## Scenario & Setup

- **Target server**: Tickety Express + Socket.IO (`initSocketServer`) backed by in-memory MongoDB (`mongodb-memory-server`), authenticating every WebSocket handshake with JWT verification and User session check, followed by authorized `room:join` (`event:<id>`) and a synchronized `ticket:availability` broadcast fan-out via `emitEventUpdate`.
- **Reproducible runner**: `node server/scripts/load-test-sockets.js` (from `event-management/`)
- **Artillery scenario config**: `server/tests/load/socket-load.yml` (`socketio-v3` engine, `maxVusers: 200`, `room:join` / `room:leave`).

## Measured Local Results (`2026-12-18`)

Executed locally on Windows with `LOAD_SOCKETS=200` over WebSocket transport (`transports: ['websocket']`):

| Metric | Measured Result |
| --- | --- |
| Concurrent authenticated sockets | **200** |
| Connected & joined `event:<id>` | **200 / 200** (`0` errors) |
| Total connect + room-join burst duration | **1395.57 ms** |
| Handshake connect latency (p50 / p95 / p99) | **914.28 ms** / **1182.84 ms** / **1252.46 ms** |
| Authorized `room:join` ack latency (p50 / p95 / p99) | **326.09 ms** / **498.23 ms** / **515.5 ms** |
| `ticket:availability` fan-out delivery | **200 / 200 delivered in 61.7 ms** |
| Process memory (RSS during load) | **187.4 MB** |

## Observations

1. **Zero dropped connections under burst handshake**: All 200 simultaneous JWT-authenticated handshakes and MongoDB user lookups completed without socket errors or timeouts.
2. **Sub-70ms room broadcast fan-out**: Once joined, pushing `ticket:availability` reached all 200 room subscribers in **61.7 ms**.
3. **Production scaling note**: When scaling horizontally beyond a single Node process, attach the Redis Streams adapter (`@socket.io/redis-adapter`) and run a persistent Node host without sleep/idle spin-down so long-lived sockets and hold-expiry sweeps remain continuous.
