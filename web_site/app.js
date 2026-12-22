const SUPABASE_URL = "https://rftleajtbfjouemmqozb.supabase.co";
const SUPABASE_KEY = "sb_publishable_jbp0lP1iz7nh50Qmct9npQ_BY47aj6l";
const POLL_INTERVAL_MS = 2500;

// Defaults to mDNS hostname; can be overridden via ?cam=http://172.160.178.80
const queryCamBase = new URLSearchParams(window.location.search).get("cam");
const CAMERA_BASE_URL = (queryCamBase || "http://esp32cam.local").replace(/\/+$/, "");
const CAMERA_STREAM_URL = `${CAMERA_BASE_URL}:81/stream`;
const CAMERA_CAPTURE_URL = `${CAMERA_BASE_URL}/capture`;

const headers = {
  "apikey": SUPABASE_KEY,
  "Content-Type": "application/json",
  "Prefer": "return=representation"
};

const tempEl = document.getElementById("temp-value");
const humidityEl = document.getElementById("humidity-value");
const tempTimeEl = document.getElementById("temp-time");
const statusTextEl = document.getElementById("status-text");
const lightStateTextEl = document.getElementById("light-state-text");
const armedStatusTextEl = document.getElementById("armed-status-text");
const badgeEl = document.getElementById("connection-badge");

const cameraFeedEl = document.getElementById("camera-feed");
const cameraFallbackEl = document.getElementById("camera-fallback");
const cameraStatusTextEl = document.getElementById("camera-status-text");
const cameraHostTextEl = document.getElementById("camera-host-text");
const cameraModeTextEl = document.getElementById("camera-mode-text");

const btnLightOn = document.getElementById("btn-light-on");
const btnLightOff = document.getElementById("btn-light-off");
const btnArmDoor = document.getElementById("btn-arm-door");
const btnCamStream = document.getElementById("btn-cam-stream");
const btnCamSnap = document.getElementById("btn-cam-snap");
const btnCamReload = document.getElementById("btn-cam-reload");

let controlState = {
  id: 1,
  light_on: false,
  arm_on_door_open: false
};

let cameraMode = "stream";

function isHttpsMixedContentRisk(url) {
  return window.location.protocol === "https:" && url.startsWith("http://");
}

function setCameraStream() {
  cameraMode = "stream";
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent = "Connecting to MJPEG stream...";
  cameraModeTextEl.textContent = "Mode: MJPEG Stream";
  cameraHostTextEl.textContent = `Target: ${CAMERA_STREAM_URL}`;

  if (isHttpsMixedContentRisk(CAMERA_STREAM_URL)) {
    cameraFallbackEl.hidden = false;
    cameraStatusTextEl.textContent = "Blocked by HTTPS Mixed Content (use local HTTP)";
    return;
  }

  cameraFeedEl.src = `${CAMERA_STREAM_URL}?t=${Date.now()}`;
}

function setCameraSnapshot() {
  cameraMode = "snapshot";
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent = "Capturing snapshot...";
  cameraModeTextEl.textContent = "Mode: Snapshot";
  cameraHostTextEl.textContent = `Target: ${CAMERA_CAPTURE_URL}`;

  if (isHttpsMixedContentRisk(CAMERA_CAPTURE_URL)) {
    cameraFallbackEl.hidden = false;
    cameraStatusTextEl.textContent = "Blocked by HTTPS Mixed Content (use local HTTP)";
    return;
  }

  cameraFeedEl.src = `${CAMERA_CAPTURE_URL}?t=${Date.now()}`;
}

cameraFeedEl.addEventListener("load", () => {
  cameraFallbackEl.hidden = true;
  cameraStatusTextEl.textContent =
    cameraMode === "stream"
      ? `Live stream active (${new Date().toLocaleTimeString()})`
      : `Snapshot updated (${new Date().toLocaleTimeString()})`;
});

cameraFeedEl.addEventListener("error", () => {
  cameraFallbackEl.hidden = false;
  cameraStatusTextEl.textContent = "Stream unreachable";
});

function renderControlUI() {
  lightStateTextEl.textContent = `Current state: ${controlState.light_on ? "ON" : "OFF"}`;

  if (controlState.arm_on_door_open) {
    armedStatusTextEl.textContent =
      "ARMED — waiting for the door to open once, then the light will turn ON automatically.";
    btnArmDoor.textContent = "Armed (Click to Cancel)";
    btnArmDoor.classList.add("is-armed");
    badgeEl.textContent = "Door Armed";
    badgeEl.classList.add("armed");
  } else {
    armedStatusTextEl.textContent =
      "Disarmed — push the button to turn the light ON after the first time the door opens.";
    btnArmDoor.textContent = "Arm for Next Door Open";
    btnArmDoor.classList.remove("is-armed");
    badgeEl.textContent = "Live";
    badgeEl.classList.remove("armed");
  }
}

async function fetchLatestSensorData() {
  const url = `${SUPABASE_URL}/rest/v1/sensor_data?select=id,created_at,temperature,humidity&order=id.desc&limit=1`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`sensor_data fetch failed (${res.status})`);
  }
  const rows = await res.json();
  if (!rows.length) return null;
  return rows[0];
}

async function fetchControlState() {
  const url = `${SUPABASE_URL}/rest/v1/light_control?id=eq.1&select=*`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`light_control fetch failed (${res.status})`);
  }
  const rows = await res.json();
  if (rows.length > 0) {
    controlState = rows[0];
    renderControlUI();
  }
}

async function patchControlState(patchObj) {
  const url = `${SUPABASE_URL}/rest/v1/light_control?id=eq.1`;
  const res = await fetch(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify(patchObj)
  });
  if (!res.ok) {
    throw new Error(`light_control update failed (${res.status})`);
  }
  const rows = await res.json();
  if (rows.length > 0) {
    controlState = rows[0];
    renderControlUI();
  }
}

function renderSensorRow(row) {
  if (!row) return;

  if (typeof row.temperature === "number" && !Number.isNaN(row.temperature)) {
    tempEl.textContent = `${row.temperature.toFixed(1)} °C`;
  }
  if (typeof row.humidity === "number" && !Number.isNaN(row.humidity)) {
    humidityEl.textContent = `${row.humidity.toFixed(1)} %`;
  }

  const timestamp = row.created_at || row.timestamp;
  if (timestamp) {
    tempTimeEl.textContent = `Last update: ${new Date(timestamp).toLocaleTimeString()}`;
  } else {
    tempTimeEl.textContent = `Row #${row.id ?? "latest"}`;
  }
}

async function refreshAll() {
  try {
    await fetchControlState();
    const latest = await fetchLatestSensorData();
    if (latest) {
      renderSensorRow(latest);
    }
    statusTextEl.textContent = `Synced with Supabase at ${new Date().toLocaleTimeString()}`;
  } catch (err) {
    console.error(err);
    statusTextEl.textContent = `Sync error: ${err.message}`;
  }
}

btnLightOn.addEventListener("click", async () => {
  try {
    await patchControlState({ light_on: true });
  } catch (err) {
    statusTextEl.textContent = `Failed to turn light ON: ${err.message}`;
  }
});

btnLightOff.addEventListener("click", async () => {
  try {
    await patchControlState({ light_on: false });
  } catch (err) {
    statusTextEl.textContent = `Failed to turn light OFF: ${err.message}`;
  }
});

btnArmDoor.addEventListener("click", async () => {
  try {
    const nextArmed = !controlState.arm_on_door_open;
    await patchControlState({ arm_on_door_open: nextArmed });
  } catch (err) {
    statusTextEl.textContent = `Failed to toggle arm state: ${err.message}`;
  }
});

btnCamStream.addEventListener("click", setCameraStream);
btnCamSnap.addEventListener("click", setCameraSnapshot);
btnCamReload.addEventListener("click", () => {
  if (cameraMode === "snapshot") {
    setCameraSnapshot();
  } else {
    setCameraStream();
  }
});

setCameraStream();
refreshAll();
setInterval(refreshAll, POLL_INTERVAL_MS);
```[cite: 11]

### `web_site/index.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Smart Room Dashboard</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="container">
    <header class="header">
      <div>
        <h1>Smart Room Control</h1>
        <p id="status-text" class="muted">Connecting to Supabase...</p>
      </div>
      <span id="connection-badge" class="badge">Live</span>
    </header>

    <section class="grid-2">
      <article class="card">
        <span class="label">Temperature</span>
        <div id="temp-value" class="value">-- °C</div>
        <span id="temp-time" class="sub">Waiting for data</span>
      </article>

      <article class="card">
        <span class="label">Humidity</span>
        <div id="humidity-value" class="value">-- %</div>
        <span class="sub">DHT11 sensor</span>
      </article>
    </section>

    <section class="card camera-card">
      <div class="control-row">
        <div>
          <h2>ESP32-S3 Camera</h2>
          <p id="camera-status-text" class="muted">Connecting to stream...</p>
        </div>
        <div class="button-group">
          <button id="btn-cam-stream" class="btn btn-accent" type="button">Live Stream</button>
          <button id="btn-cam-snap" class="btn btn-secondary" type="button">Snapshot</button>
          <button id="btn-cam-reload" class="btn btn-secondary" type="button">Reconnect</button>
        </div>
      </div>

      <div class="camera-frame">
        <img
          id="camera-feed"
          src=""
          alt="ESP32-S3 camera feed"
          referrerpolicy="no-referrer"
        />
        <div id="camera-fallback" class="camera-fallback" hidden>
          Camera stream unavailable. Check that the ESP32-S3 is on the same Wi-Fi network, mDNS resolves to http://esp32cam.local, and the dashboard is opened over HTTP (not HTTPS Mixed Content).
        </div>
      </div>

      <div class="camera-meta">
        <span id="camera-host-text" class="sub">Target: http://esp32cam.local:81/stream</span>
        <span id="camera-mode-text" class="sub">Mode: MJPEG Stream</span>
      </div>
    </section>

    <section class="card controls-card">
      <div class="control-row">
        <div>
          <h2>Room Light</h2>
          <p id="light-state-text" class="muted">Current state: OFF</p>
        </div>
        <div class="button-group">
          <button id="btn-light-on" class="btn btn-primary" type="button">Light ON</button>
          <button id="btn-light-off" class="btn btn-secondary" type="button">Light OFF</button>
        </div>
      </div>

      <hr class="divider" />

      <div class="control-row">
        <div>
          <h2>Auto-On Next Door Open</h2>
          <p id="armed-status-text" class="muted">
            Disarmed — push the button to turn the light ON after the first time the door opens.
          </p>
        </div>
        <button id="btn-arm-door" class="btn btn-accent" type="button">
          Arm for Next Door Open
        </button>
      </div>
    </section>
  </main>

  <script src="app.js"></script>
</body>
</html>
```[cite: 12]

### `web_site/style.css`

```css
:root {
  --bg: #0f172a;
  --card: #1e293b;
  --card-border: #334155;
  --text: #f8fafc;
  --muted: #94a3b8;
  --accent: #38bdf8;
  --success: #22c55e;
  --warning: #f59e0b;
  --danger: #ef4444;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
  padding: 2rem 1rem;
}

.container {
  max-width: 860px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}

h1 {
  font-size: 1.6rem;
}

h2 {
  font-size: 1.1rem;
  margin-bottom: 0.25rem;
}

.muted {
  color: var(--muted);
  font-size: 0.92rem;
}

.sub {
  color: var(--muted);
  font-size: 0.82rem;
}

.badge {
  background: rgba(34, 197, 94, 0.15);
  color: var(--success);
  border: 1px solid rgba(34, 197, 94, 0.4);
  padding: 0.35rem 0.75rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
}

.badge.armed {
  background: rgba(245, 158, 11, 0.18);
  color: var(--warning);
  border-color: rgba(245, 158, 11, 0.45);
}

.grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 1rem;
}

.card {
  background: var(--card);
  border: 1px solid var(--card-border);
  border-radius: 14px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.camera-card {
  gap: 0.9rem;
}

.camera-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  background: #020617;
  border: 1px solid var(--card-border);
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.camera-frame img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.camera-frame img[src=""] {
  display: none;
}

.camera-fallback {
  padding: 1rem;
  text-align: center;
  color: var(--muted);
  font-size: 0.92rem;
  max-width: 420px;
}

.camera-meta {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.label {
  color: var(--muted);
  font-size: 0.85rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.value {
  font-size: 1.9rem;
  font-weight: 700;
}

.controls-card {
  gap: 1rem;
}

.control-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.button-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}

.btn {
  border: none;
  border-radius: 10px;
  padding: 0.65rem 1.1rem;
  font-size: 0.92rem;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s ease, transform 0.08s ease;
}

.btn:hover {
  opacity: 0.92;
}

.btn:active {
  transform: scale(0.98);
}

.btn-primary {
  background: var(--success);
  color: #052e16;
}

.btn-secondary {
  background: #475569;
  color: var(--text);
}

.btn-accent {
  background: var(--accent);
  color: #082f49;
}

.btn-accent.is-armed {
  background: var(--warning);
  color: #271500;
}

.divider {
  border: none;
  border-top: 1px solid var(--card-border);
}
