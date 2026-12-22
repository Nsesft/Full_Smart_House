const SUPABASE_URL = "https://rftleajtbfjouemmqozb.supabase.co";
const SUPABASE_KEY = "sb_publishable_jbp0lP1iz7nh50Qmct9npQ_BY47aj6l";
const POLL_INTERVAL_MS = 2500;

// Defaults to mDNS hostname; can be overridden via ?cam=http://192.168.178.xxx
const queryCamBase = new URLSearchParams(window.location.search).get("cam");
const CAMERA_BASE_URL = (queryCamBase || "http://esp32cam.local").replace(/\/+$/, "");
const CAMERA_STREAM_URL = `${CAMERA_BASE_URL}:81/stream`;
const CAMERA_CAPTURE_URL = `${CAMERA_BASE_URL}/capture`;

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation"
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
  const url = `${SUPABASE_URL}/rest/v1/sensor_data?select=id,created_at,recorded_at,temperature,humidity&order=id.desc&limit=1`;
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

  const timestamp = row.recorded_at || row.created_at || row.timestamp;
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
