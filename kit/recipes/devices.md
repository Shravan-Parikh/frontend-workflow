# Devices and live data

How to build what Figma shows as a still image but the app has to do live. Each item has a real
implementation behind an interface, plus a mock for dev, the gate and demos. A screen that only
simulates a device (a fake "Captured" state with no camera) counts as unbuilt.

This list comes from the RM-PM comparison (run 3 against the team app). The team app had these
pieces and run 3 didn't.

| Need | Build | Mock / gate |
|---|---|---|
| Photo capture | `src/shared/device/camera.ts`: `getUserMedia({ video: { facingMode: 'environment' } })` → `<video>` → canvas → `Blob`. Fall back to `<input type="file" accept="image/*" capture="environment">` when permission is denied, there's no camera, or the page isn't HTTPS. Release the stream on unmount. | Dev and gate: the file-input path, with a fixture image. Ask the designer for denied, no-camera and retake states. |
| Upload | `http.ts` multipart helper with progress, size/type limits from the developer answers, and retry. | MSW handler returns the stored URL. `error` scenario fails the upload. |
| Live video stream | `StreamPlayer` behind an interface (`src: string`, `status: 'connecting' \| 'live' \| 'stalled' \| 'offline'`). WebRTC (WHEP), HLS or MJPEG, depending on the developer's answer. Reconnect with backoff. The UI shows every status. | `VITE_STREAM_ENABLED=false` renders the offline/poster state. The gate checks each status through `?state=`. |
| Polling / live lists | TanStack Query `refetchInterval` per query, from the developer's interval answers. Pause when the tab is hidden (`refetchIntervalInBackground: false`). Never poll in a loop by hand. | Unchanged. The gate's `slow` scenario still has to show a skeleton only on the first load. |
| Heartbeat / network quality | `useHeartbeat()`: ping an endpoint every N s and measure round-trip time. Expose `online \| slow \| offline` from measured values, never as a constant. The team app showed "Poor" on every screen. | MSW health handler. `navigator.onLine` events. |
| Connection lost mid-flow | Keep form state; disable submit with a reason; retry on reconnect. Never drop what the user typed. | `error` scenario on submit: the form keeps its values and shows ErrorState or a toast with retry. |
| Barcode / QR | Keyboard-wedge scanners type then press Enter: a focused input with `onKeyDown` Enter. For a camera scanner, use `BarcodeDetector` where available, else a library approved by the developer. | Typing into the input in tests. |
| PLC / IoT status | Read-only status polled or pushed over SSE/WebSocket, behind the same `status` interface as the stream. | MSW handler with scenario-driven status. |

Ask about every row in the developer questions (Behaviour, Devices). The default is the complete
option: build it real, with the mock behind it.
