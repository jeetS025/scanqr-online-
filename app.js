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