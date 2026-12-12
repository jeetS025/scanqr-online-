document.addEventListener("DOMContentLoaded", () => {
  // --- DOM Elements ---
  const headerTitle = document.getElementById("header-title");
  const cameraStatus = document.getElementById("camera-status");
  const scannerHint = document.getElementById("scanner-hint");

  const navItems = document.querySelectorAll(".nav-item");
  const tabViews = document.querySelectorAll(".tab-view");

  const btnTorch = document.getElementById("btn-torch");
  const btnSwitchCam = document.getElementById("btn-switch-cam");
  const fileInput = document.getElementById("file-input");

  const resultCard = document.getElementById("result-card");
  const resultTypeBadge = document.getElementById("result-type");
  const resultTextEl = document.getElementById("result-text");
  const resultActionsEl = document.getElementById("result-actions");
  const btnCloseResult = document.getElementById("btn-close-result");
  const toastEl = document.getElementById("toast");

  // --- App State ---
  let html5QrCode = null;
  let cameras = [];
  let currentCameraIndex = 0;
  let isScanning = false;
  let isTorchOn = false;
  let lastScannedText = "";
  let lastScanTimestamp = 0;

  // --- Initialization ---
  initNavigation();
  initScanner();

  // --- 1. Bottom Tab Navigation ---
  function initNavigation() {
    navItems.forEach((btn) => {
      btn.addEventListener("click", async () => {
        const targetId = btn.dataset.target;

        // Update active tab button
        navItems.forEach((item) => item.classList.remove("active"));
        btn.classList.add("active");

        // Update active view
        tabViews.forEach((view) => view.classList.remove("active"));
        document.getElementById(targetId).classList.add("active");

        // Update Header Title
        headerTitle.textContent = btn.querySelector("span").textContent;

        // Pause/Resume camera to save battery when switching tabs
        if (targetId === "tab-scan") {
          cameraStatus.style.display = "inline-block";
          if (!isScanning && cameras.length > 0) {
            await startCamera(cameras[currentCameraIndex].id);
          }
        } else {
          cameraStatus.style.display = "none";
          if (isScanning) {
            await stopCamera();
          }
        }
      });
    });
  }

  // --- 2. Scanner Setup & Camera Lifecycle ---
  async function initScanner() {
    if (typeof Html5Qrcode === "undefined") {
      updateStatus("Library failed to load", false);
      return;
    }

    html5QrCode = new Html5Qrcode("qr-reader");

    try {
      cameras = await Html5Qrcode.getCameras();

      if (!cameras || cameras.length === 0) {
        updateStatus("No camera found", false);
        scannerHint.textContent = "No camera detected. Use 'Image' below to scan a file.";
        return;
      }

      // Prefer rear/back camera by default
      const backCamIdx = cameras.findIndex((cam) =>
        /back|rear|environment/i.test(cam.label)
      );
      currentCameraIndex = backCamIdx !== -1 ? backCamIdx : 0;

      if (cameras.length > 1) {
        btnSwitchCam.disabled = false;
      }

      await startCamera(cameras[currentCameraIndex].id);
    } catch (err) {
      console.error("Camera init error:", err);
      updateStatus("Camera blocked", false);
      scannerHint.textContent = "Please allow camera access or scan from an image.";
    }
  }

  async function startCamera(cameraId) {
    try {
      updateStatus("Starting...", false);
      isTorchOn = false;
      btnTorch.classList.remove("active");
      btnTorch.disabled = true;

      const config = {
        fps: 12,
        qrbox: { width: 230, height: 230 },
        aspectRatio: 1.0,
      };

      await html5QrCode.start(
        cameraId,
        config,
        onScanSuccess,
        () => {} // Ignore continuous frame decode misses
      );

      isScanning = true;
      updateStatus("Live", true);
      scannerHint.textContent = "Align QR code or barcode within the frame";
      checkTorchCapability();
    } catch (err) {
      console.error("Failed to start camera:", err);
      isScanning = false;
      updateStatus("Camera error", false);
    }
  }

  async function stopCamera() {
    if (!html5QrCode || !isScanning) return;
    try {
      await html5QrCode.stop();
      isScanning = false;
      isTorchOn = false;
      btnTorch.classList.remove("active");
      btnTorch.disabled = true;
    } catch (err) {
      console.error("Failed to stop camera:", err);
    }
  }

  function updateStatus(text, isLive) {
    cameraStatus.textContent = text;
    cameraStatus.classList.toggle("active", isLive);
  }

  // --- 3. Camera Controls (Torch, Switch, File Upload) ---
  function checkTorchCapability() {
    try {
      const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
      const torchFeature = capabilities.torchFeature();
      if (torchFeature && torchFeature.isSupported()) {
        btnTorch.disabled = false;
      }
    } catch {
      btnTorch.disabled = true;
    }
  }

  btnTorch.addEventListener("click", async () => {
    if (!isScanning) return;
    try {
      const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
      const torchFeature = capabilities.torchFeature();
      isTorchOn = !isTorchOn;
      await torchFeature.apply(isTorchOn);
      btnTorch.classList.toggle("active", isTorchOn);
    } catch (err) {
      console.error("Torch toggle error:", err);
      showToast("Flashlight unavailable on this camera");
    }
  });

  btnSwitchCam.addEventListener("click", async () => {
    if (cameras.length < 2) return;
    btnSwitchCam.disabled = true;
    await stopCamera();
    currentCameraIndex = (currentCameraIndex + 1) % cameras.length;
    await startCamera(cameras[currentCameraIndex].id);
    btnSwitchCam.disabled = false;
  });

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const wasLive = isScanning;
    if (wasLive) await stopCamera();

    try {
      const fileScanner = new Html5Qrcode("qr-file-reader");
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      handleScannedData(decodedText);
    } catch (err) {
      console.error("Image scan error:", err);
      showToast("No QR code or barcode found in image");
    } finally {
      fileInput.value = ""; // Reset input so same file can be chosen again
      if (wasLive && cameras.length > 0) {
        await startCamera(cameras[currentCameraIndex].id);
      }
    }
  });

  // --- 4. Scan Detection & Smart Result Card ---
  function onScanSuccess(decodedText) {
    const now = Date.now();
    // Prevent rapid-fire duplicate triggers for the same code within 2.5 seconds
    if (decodedText === lastScannedText && now - lastScanTimestamp < 2500) {
      return;
    }
    lastScannedText = decodedText;
    lastScanTimestamp = now;

    handleScannedData(decodedText);
  }

  function handleScannedData(text) {
    // Haptic feedback
    if ("vibrate" in navigator) {
      navigator.vibrate(100);
    }

    renderResultCard(text);
  }

  function renderResultCard(rawText) {
    const trimmed = rawText.trim();
    resultTextEl.textContent = trimmed;
    resultActionsEl.innerHTML = "";

    // Detect payload type
    const isUrl = /^https?:\/\/[^\s]+$/i.test(trimmed);
    const isUpi = /^upi:\/\/pay/i.test(trimmed);
    const isWifi = /^WIFI:/i.test(trimmed);

    if (isUpi) {
      resultTypeBadge.textContent = "UPI PAYMENT";
      const payBtn = createActionButton("Pay via UPI", "primary", () => {
        window.location.href = trimmed;
      });
      resultActionsEl.appendChild(payBtn);
    } else if (isUrl) {
      resultTypeBadge.textContent = "URL LINK";
      const openBtn = createActionButton("Open Link", "primary", () => {
        window.open(trimmed, "_blank", "noopener,noreferrer");
      });
      resultActionsEl.appendChild(openBtn);
    } else if (isWifi) {
      resultTypeBadge.textContent = "WI-FI NETWORK";
      const wifiData = parseWifiString(trimmed);
      if (wifiData.password) {
        const passBtn = createActionButton("Copy Password", "primary", () => {
          copyToClipboard(wifiData.password, "Wi-Fi password copied!");
        });
        resultActionsEl.appendChild(passBtn);
      }
    } else {
      resultTypeBadge.textContent = "TEXT / BARCODE";
    }

    // Always append general 'Copy Text' button
    const copyBtn = createActionButton(
      "Copy Text",
      resultActionsEl.children.length === 0 ? "primary" : "secondary",
      () => copyToClipboard(trimmed, "Copied to clipboard!")
    );
    resultActionsEl.appendChild(copyBtn);

    resultCard.classList.remove("hidden");
  }

  function createActionButton(label, variant, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `action-btn ${variant}`;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function parseWifiString(wifiStr) {
    // Standard format: WIFI:T:WPA;S:MyNetwork;P:MyPassword;;
    const ssidMatch = wifiStr.match(/S:([^;]*)/i);
    const passMatch = wifiStr.match(/P:([^;]*)/i);
    return {
      ssid: ssidMatch ? ssidMatch[1] : "",
      password: passMatch ? passMatch[1] : "",
    };
  }

  btnCloseResult.addEventListener("click", () => {
    resultCard.classList.add("hidden");
    lastScannedText = "";
  });

  // --- Utilities ---
  async function copyToClipboard(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMessage);
    } catch {
      // Fallback for older webviews
      const textarea = document.createElement("textarea");
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      showToast(successMessage);
    }
  }

  let toastTimeout;
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 2200);
  }
});

:root {
  --bg-primary: #0f172a;
  --bg-surface: #1e293b;
  --bg-surface-hover: #334155;
  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --accent: #3b82f6;
  --accent-hover: #2563eb;
  --accent-soft: rgba(59, 130, 246, 0.15);
  --success: #10b981;
  --warning-bg: rgba(245, 158, 11, 0.14);
  --warning-border: rgba(245, 158, 11, 0.5);
  --warning-text: #fbbf24;
  --border: #334155;
  --nav-height: 68px;
  --radius-md: 12px;
  --radius-lg: 18px;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  -webkit-tap-highlight-color: transparent;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  background-color: #020617;
  color: var(--text-primary);
  line-height: 1.5;
  display: flex;
  justify-content: center;
  min-height: 100dvh;
}

.app-shell {
  width: 100%;
  max-width: 480px;
  min-height: 100dvh;
  background-color: var(--bg-primary);
  display: flex;
  flex-direction: column;
  position: relative;
  box-shadow: 0 0 40px rgba(0, 0, 0, 0.6);
}

/* Header */
.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  background-color: var(--bg-primary);
  position: sticky;
  top: 0;
  z-index: 10;
}

.app-header h1 {
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.status-badge {
  font-size: 0.75rem;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 999px;
  background-color: var(--bg-surface);
  color: var(--text-secondary);
}

.status-badge.active {
  background-color: rgba(16, 185, 129, 0.15);
  color: var(--success);
}

/* Main Content */
.app-main {
  flex: 1;
  padding: 20px;
  padding-bottom: calc(var(--nav-height) + 24px + env(safe-area-inset-bottom));
  overflow-y: auto;
}

.tab-view {
  display: none;
  animation: fadeIn 0.2s ease-out;
}

.tab-view.active {
  display: block;
}

.hidden {
  display: none !important;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* Viewfinder */
.scanner-wrapper {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 20px;
}

.viewfinder-container {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  max-height: 340px;
  background-color: #000;
  border-radius: var(--radius-lg);
  overflow: hidden;
  border: 1px solid var(--border);
}

#qr-reader {
  width: 100% !important;
  height: 100% !important;
  border: none !important;
}

#qr-reader video {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
}

#qr-reader__scan_region img,
#qr-reader__dashboard {
  display: none !important;
}

.viewfinder-overlay {
  position: absolute;
  inset: 28px;
  pointer-events: none;
}

.corner {
  position: absolute;
  width: 28px;
  height: 28px;
  border-color: var(--accent);
  border-style: solid;
}

.top-left { top: 0; left: 0; border-width: 4px 0 0 4px; border-top-left-radius: 12px; }
.top-right { top: 0; right: 0; border-width: 4px 4px 0 0; border-top-right-radius: 12px; }
.bottom-left { bottom: 0; left: 0; border-width: 0 0 4px 4px; border-bottom-left-radius: 12px; }
.bottom-right { bottom: 0; right: 0; border-width: 0 4px 4px 0; border-bottom-right-radius: 12px; }

.scanner-hint {
  margin-top: 12px;
  font-size: 0.85rem;
  color: var(--text-secondary);
  text-align: center;
}

/* Camera Controls Row */
.controls-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-bottom: 20px;
}

.control-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 8px;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s, opacity 0.15s;
}

.control-btn:hover:not(:disabled) {
  background-color: var(--bg-surface-hover);
}

.control-btn.active {
  background-color: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}

.control-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Scan Result Card */
.result-card {
  background-color: var(--bg-surface);
  border: 1px solid var(--accent);
  border-radius: var(--radius-lg);
  padding: 16px;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
  animation: slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes slideUp {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}

.result-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.result-type-badge {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  padding: 3px 8px;
  border-radius: 6px;
  background-color: var(--accent-soft);
  color: var(--accent);
}

.icon-close {
  background: none;
  border: none;
  color: var(--text-secondary);
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 4px;
}

.result-body {
  background-color: var(--bg-primary);
  padding: 12px;
  border-radius: 8px;
  margin-bottom: 14px;
  max-height: 120px;
  overflow-y: auto;
  word-break: break-all;
}

.result-text {
  font-size: 0.92rem;
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.result-actions,
.preview-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.action-btn {
  flex: 1;
  min-width: 130px;
  padding: 11px 14px;
  border-radius: 10px;
  border: none;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-decoration: none;
  transition: transform 0.1s, background-color 0.15s, opacity 0.15s;
}

.action-btn:active:not(:disabled) {
  transform: scale(0.98);
}

.action-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.action-btn.primary {
  background-color: var(--accent);
  color: #fff;
}

.action-btn.primary:hover:not(:disabled) {
  background-color: var(--accent-hover);
}

.action-btn.secondary {
  background-color: var(--bg-surface-hover);
  color: var(--text-primary);
}

/* Generate Tab */
.gen-card,
.preview-card {
  background-color: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: 16px;
  margin-bottom: 18px;
}

.form-group {
  margin-bottom: 14px;
}

.form-group:last-child {
  margin-bottom: 0;
}

.form-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.form-control {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background-color: var(--bg-primary);
  color: var(--text-primary);
  font-size: 0.92rem;
  font-family: inherit;
  transition: border-color 0.15s;
}

.form-control:focus {
  outline: none;
  border-color: var(--accent);
}

textarea.form-control {
  resize: vertical;
  min-height: 76px;
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.color-swatch-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  background-color: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px 10px;
}

.color-swatch-wrap input[type="color"] {
  width: 30px;
  height: 30px;
  border: none;
  background: none;
  cursor: pointer;
  padding: 0;
}

.hex-label {
  font-size: 0.8rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  color: var(--text-secondary);
}

.contrast-warning {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background-color: var(--warning-bg);
  border: 1px solid var(--warning-border);
  color: var(--warning-text);
  font-size: 0.8rem;
  line-height: 1.4;
}

.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.preview-title {
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--text-primary);
}

.payload-pill {
  font-size: 0.72rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  color: var(--text-secondary);
  background-color: var(--bg-primary);
  padding: 3px 8px;
  border-radius: 6px;
  max-width: 210px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preview-stage {
  min-height: 230px;
  border-radius: var(--radius-md);
  background-color: var(--bg-primary);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 16px;
  margin-bottom: 14px;
  overflow-x: auto;
}

#qr-output canvas,
#qr-output svg {
  max-width: 100%;
  height: auto;
  border-radius: 8px;
}

#barcode-output {
  max-width: 100%;
  height: auto;
  border-radius: 8px;
}

.preview-status {
  font-size: 0.85rem;
  color: var(--text-secondary);
  text-align: center;
  margin-top: 8px;
}

/* Placeholder Views */
.placeholder-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 60px 20px;
  color: var(--text-secondary);
  background-color: var(--bg-surface);
  border-radius: var(--radius-lg);
  border: 1px dashed var(--border);
  margin-top: 20px;
}

.placeholder-box svg {
  margin-bottom: 16px;
  color: var(--accent);
  opacity: 0.8;
}

.placeholder-box h2 {
  color: var(--text-primary);
  font-size: 1.15rem;
  margin-bottom: 8px;
}

.placeholder-box p {
  font-size: 0.9rem;
  max-width: 260px;
}

/* Bottom Navigation */
.bottom-nav {
  position: fixed;
  bottom: 0;
  width: 100%;
  max-width: 480px;
  height: calc(var(--nav-height) + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  background-color: var(--bg-surface);
  border-top: 1px solid var(--border);
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  z-index: 20;
}

.nav-item {
  background: none;
  border: none;
  color: var(--text-secondary);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s;
}

.nav-item.active {
  color: var(--accent);
}

/* Toast Notification */
.toast {
  position: fixed;
  bottom: calc(var(--nav-height) + 16px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%) translateY(20px);
  background-color: #f8fafc;
  color: #0f172a;
  padding: 10px 18px;
  border-radius: 999px;
  font-size: 0.85rem;
  font-weight: 600;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s, transform 0.2s;
  z-index: 30;
}

.toast.show {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
