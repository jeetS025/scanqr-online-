document.addEventListener("DOMContentLoaded", () => {
  const THEME_STORAGE_KEY = "quickscan_theme_v1";

  // --- DOM Elements (Theme, Header & Nav) ---
  const rootEl = document.documentElement;
  const metaThemeColor = document.getElementById("meta-theme-color");
  const btnThemeToggle = document.getElementById("btn-theme-toggle");

  const headerTitle = document.getElementById("header-title");
  const cameraStatus = document.getElementById("camera-status");
  const scannerHint = document.getElementById("scanner-hint");
  const appMain = document.getElementById("app-main");

  const navIndicator = document.getElementById("nav-indicator");
  const navItems = Array.from(document.querySelectorAll(".nav-item"));
  const tabViews = document.querySelectorAll(".tab-view");

  // --- DOM Elements (Scanner) ---
  const viewfinderContainer = document.getElementById("viewfinder-container");
  const btnTorch = document.getElementById("btn-torch");
  const btnSwitchCam = document.getElementById("btn-switch-cam");
  const fileInput = document.getElementById("file-input");

  const resultCard = document.getElementById("result-card");
  const resultTypeBadge = document.getElementById("result-type");
  const resultTextEl = document.getElementById("result-text");
  const resultActionsEl = document.getElementById("result-actions");
  const btnCloseResult = document.getElementById("btn-close-result");
  const toastEl = document.getElementById("toast");

  // --- DOM Elements (Generator) ---
  const codeTypeSelect = document.getElementById("code-type");
  const btnClearFields = document.getElementById("btn-clear-fields");
  const btnSwapColors = document.getElementById("btn-swap-colors");

  const fieldsMap = {
    url: document.getElementById("fields-url"),
    text: document.getElementById("fields-text"),
    upi: document.getElementById("fields-upi"),
    wifi: document.getElementById("fields-wifi"),
    barcode: document.getElementById("fields-barcode"),
  };

  const inputUrl = document.getElementById("input-url");
  const inputText = document.getElementById("input-text");
  const inputUpiId = document.getElementById("input-upi-id");
  const inputUpiName = document.getElementById("input-upi-name");
  const inputUpiAmount = document.getElementById("input-upi-amount");
  const inputWifiSsid = document.getElementById("input-wifi-ssid");
  const inputWifiPass = document.getElementById("input-wifi-pass");
  const inputWifiSecurity = document.getElementById("input-wifi-security");
  const inputBarcodeFormat = document.getElementById("input-barcode-format");
  const inputBarcodeValue = document.getElementById("input-barcode-value");

  const colorFgInput = document.getElementById("color-fg");
  const colorBgInput = document.getElementById("color-bg");
  const colorFgHex = document.getElementById("color-fg-hex");
  const colorBgHex = document.getElementById("color-bg-hex");
  const contrastRatioValue = document.getElementById("contrast-ratio-value");
  const contrastWarningEl = document.getElementById("contrast-warning");

  const qrOutputEl = document.getElementById("qr-output");
  const barcodeOutputEl = document.getElementById("barcode-output");
  const previewStatusEl = document.getElementById("preview-status");
  const payloadPreviewEl = document.getElementById("payload-preview");
  const btnDownloadPng = document.getElementById("btn-download-png");
  const btnShareImg = document.getElementById("btn-share-img");

  // --- App State ---
  let html5QrCode = null;
  let fileScannerInstance = null;
  let cameras = [];
  let currentCameraIndex = 0;
  let isScanning = false;
  let isStartingCamera = false;
  let isTorchOn = false;
  let lastScannedText = "";
  let lastScanTimestamp = 0;

  let qrCodeInstance = null;
  let hasValidPreview = false;

  // --- Initialize ---
  initTheme();
  initNavigation();
  initScanner();
  initGenerator();

  // --- 0. Theme Toggle (Light / Dark) ---
  function initTheme() {
    let savedTheme = null;
    try {
      savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      savedTheme = null;
    }

    const prefersLight =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    const initialTheme = savedTheme || (prefersLight ? "light" : "dark");
    applyTheme(initialTheme, false);

    btnThemeToggle.addEventListener("click", () => {
      const nextTheme = rootEl.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(nextTheme, true);
      if ("vibrate" in navigator) navigator.vibrate(25);
    });
  }

  function applyTheme(theme, notify) {
    rootEl.setAttribute("data-theme", theme);
    metaThemeColor.setAttribute("content", theme === "dark" ? "#090d16" : "#f4f7fb");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage restrictions
    }
    if (notify) {
      showToast(theme === "dark" ? "Dark theme enabled" : "Light theme enabled");
    }
  }

  // --- 1. Bottom Tab Navigation with Sliding Pill ---
  function setNavIndicator(index) {
    if (!navIndicator) return;
    navIndicator.style.transform = `translateX(${index * 100}%)`;
  }

  function initNavigation() {
    setNavIndicator(0);

    navItems.forEach((btn, idx) => {
      btn.addEventListener("click", async () => {
        const targetId = btn.dataset.target;
        const tabIndex = Number(btn.dataset.index ?? idx);

        navItems.forEach((item) => item.classList.remove("active"));
        btn.classList.add("active");
        setNavIndicator(tabIndex);

        tabViews.forEach((view) => view.classList.remove("active"));
        document.getElementById(targetId).classList.add("active");
        appMain.scrollTo({ top: 0, behavior: "smooth" });

        headerTitle.textContent = btn.querySelector("span").textContent;

        if ("vibrate" in navigator) navigator.vibrate(20);

        if (targetId === "tab-scan") {
          cameraStatus.style.display = "inline-block";
          if (!isScanning && !isStartingCamera) {
            if (cameras.length > 0) {
              try {
                await startCamera(cameras[currentCameraIndex].id);
              } catch {
                // Handled in startCamera
              }
            } else {
              await initScanner();
            }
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
  function getDynamicQrBox(viewfinderWidth, viewfinderHeight) {
    const minEdge = Math.min(viewfinderWidth || 240, viewfinderHeight || 240);
    const size = Math.max(150, Math.min(240, Math.floor(minEdge * 0.72)));
    return { width: size, height: size };
  }

  async function initScanner() {
    if (typeof Html5Qrcode === "undefined") {
      updateStatus("Scanner unavailable", false);
      scannerHint.textContent = "Scanner library failed to load. Use 'Image' to scan a file.";
      return;
    }

    if (!html5QrCode) {
      html5QrCode = new Html5Qrcode("qr-reader", { verbose: false });
    }

    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        cameras = devices
          .filter((d) => d.kind === "videoinput")
          .map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `Camera ${idx + 1}`,
          }));
      } else if (typeof Html5Qrcode.getCameras === "function") {
        cameras = await Html5Qrcode.getCameras();
      }
    } catch {
      cameras = [];
    }

    const usableCameras = cameras.filter((c) => Boolean(c.id));
    if (usableCameras.length > 0) {
      cameras = usableCameras;
      const backCamIdx = cameras.findIndex((cam) =>
        /back|rear|environment/i.test(cam.label)
      );
      currentCameraIndex = backCamIdx !== -1 ? backCamIdx : 0;

      if (cameras.length > 1) {
        btnSwitchCam.disabled = false;
      }

      try {
        await startCamera(cameras[currentCameraIndex].id);
        return;
      } catch {
        // Fall through to facingMode constraint
      }
    }

    try {
      await startCamera({ facingMode: "environment" });
    } catch {
      updateStatus("Camera off", false);
      scannerHint.textContent = "Camera unavailable or blocked. Tap 'Image' to scan a photo.";
    }
  }

  async function startCamera(cameraIdOrConfig) {
    if (!html5QrCode || isStartingCamera) return;
    isStartingCamera = true;

    try {
      updateStatus("Starting...", false);
      isTorchOn = false;
      btnTorch.classList.remove("active");
      btnTorch.disabled = true;

      const config = {
        fps: 12,
        qrbox: getDynamicQrBox,
      };

      await html5QrCode.start(
        cameraIdOrConfig,
        config,
        onScanSuccess,
        () => {}
      );

      isScanning = true;
      viewfinderContainer.classList.add("scanning");
      updateStatus("Live", true);
      scannerHint.textContent = "Align QR code or barcode within the frame";
      checkTorchCapability();
    } catch (err) {
      isScanning = false;
      viewfinderContainer.classList.remove("scanning");
      updateStatus("Camera off", false);
      throw err;
    } finally {
      isStartingCamera = false;
    }
  }

  async function stopCamera() {
    viewfinderContainer.classList.remove("scanning");
    if (!html5QrCode || !isScanning) return;
    try {
      await html5QrCode.stop();
    } catch {
      // Ignore stop errors if already stopped
    } finally {
      isScanning = false;
      isTorchOn = false;
      btnTorch.classList.remove("active");
      btnTorch.disabled = true;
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
      const torchFeature = capabilities && capabilities.torchFeature && capabilities.torchFeature();
      if (torchFeature && torchFeature.isSupported()) {
        btnTorch.disabled = false;
      }
    } catch {
      btnTorch.disabled = true;
    }
  }

  btnTorch.addEventListener("click", async () => {
    if (!isScanning || !html5QrCode) return;
    try {
      const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
      const torchFeature = capabilities && capabilities.torchFeature && capabilities.torchFeature();
      if (!torchFeature || !torchFeature.isSupported()) {
        showToast("Flashlight unavailable on this device");
        return;
      }
      const nextState = !isTorchOn;
      await torchFeature.apply(nextState);
      isTorchOn = nextState;
      btnTorch.classList.toggle("active", isTorchOn);
    } catch {
      showToast("Flashlight unavailable on this device");
    }
  });

  btnSwitchCam.addEventListener("click", async () => {
    if (cameras.length < 2 || isStartingCamera) return;
    btnSwitchCam.disabled = true;
    await stopCamera();
    currentCameraIndex = (currentCameraIndex + 1) % cameras.length;
    try {
      await startCamera(cameras[currentCameraIndex].id);
    } catch {
      showToast("Unable to switch camera");
    } finally {
      if (cameras.length > 1) {
        btnSwitchCam.disabled = false;
      }
    }
  });

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || typeof Html5Qrcode === "undefined") return;

    const wasLive = isScanning;
    if (wasLive) {
      await stopCamera();
    }

    try {
      if (!fileScannerInstance) {
        fileScannerInstance = new Html5Qrcode("qr-file-reader", { verbose: false });
      }
      const decodedText = await fileScannerInstance.scanFile(file, false);
      handleScannedData(decodedText);
    } catch {
      showToast("No QR code or barcode found in image");
    } finally {
      fileInput.value = "";
      if (wasLive && document.getElementById("tab-scan").classList.contains("active")) {
        try {
          if (cameras.length > 0) {
            await startCamera(cameras[currentCameraIndex].id);
          } else {
            await startCamera({ facingMode: "environment" });
          }
        } catch {
          // Handled inside startCamera
        }
      }
    }
  });

  // --- 4. Scan Detection & Smart Result Card ---
  function onScanSuccess(decodedText) {
    const now = Date.now();
    if (decodedText === lastScannedText && now - lastScanTimestamp < 2500) {
      return;
    }
    lastScannedText = decodedText;
    lastScanTimestamp = now;

    handleScannedData(decodedText);
  }

  function handleScannedData(text) {
    if ("vibrate" in navigator) {
      navigator.vibrate([80, 40, 80]);
    }
    renderResultCard(text);
  }

  function renderResultCard(rawText) {
    const trimmed = rawText.trim();
    resultTextEl.textContent = trimmed;
    resultActionsEl.innerHTML = "";

    const isUrl = /^https?:\/\/[^\s]+$/i.test(trimmed);
    const isUpi = /^upi:\/\/pay/i.test(trimmed);
    const isWifi = /^WIFI:/i.test(trimmed);

    if (isUpi) {
      resultTypeBadge.textContent = "UPI PAYMENT";
      resultActionsEl.appendChild(
        createActionButton("Pay via UPI", "primary", () => {
          window.location.href = trimmed;
        })
      );
    } else if (isUrl) {
      resultTypeBadge.textContent = "URL LINK";
      resultActionsEl.appendChild(
        createActionButton("Open Link", "primary", () => {
          window.open(trimmed, "_blank", "noopener,noreferrer");
        })
      );
    } else if (isWifi) {
      resultTypeBadge.textContent = "WI-FI NETWORK";
      const wifiData = parseWifiString(trimmed);
      if (wifiData.password) {
        resultActionsEl.appendChild(
          createActionButton("Copy Password", "primary", () => {
            copyToClipboard(wifiData.password, "Wi-Fi password copied!");
          })
        );
      }
    } else {
      resultTypeBadge.textContent = "TEXT / BARCODE";
    }

    resultActionsEl.appendChild(
      createActionButton(
        "Copy Text",
        resultActionsEl.children.length === 0 ? "primary" : "secondary",
        () => copyToClipboard(trimmed, "Copied to clipboard!")
      )
    );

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
    const ssidMatch = wifiStr.match(/S:((?:\\.|[^;])*)/i);
    const passMatch = wifiStr.match(/P:((?:\\.|[^;])*)/i);
    return {
      ssid: ssidMatch ? ssidMatch[1].replace(/\\([\\;,:"])/g, "$1") : "",
      password: passMatch ? passMatch[1].replace(/\\([\\;,:"])/g, "$1") : "",
    };
  }

  btnCloseResult.addEventListener("click", () => {
    resultCard.classList.add("hidden");
    lastScannedText = "";
  });

  // --- 5. Generator Tab Logic ---
  function initGenerator() {
    if (typeof QRCodeStyling !== "undefined") {
      qrCodeInstance = new QRCodeStyling({
        width: 216,
        height: 216,
        type: "canvas",
        data: "https://example.com",
        dotsOptions: {
          color: colorFgInput.value,
          type: "rounded",
        },
        backgroundOptions: {
          color: colorBgInput.value,
        },
        cornersSquareOptions: {
          color: colorFgInput.value,
          type: "extra-rounded",
        },
        cornersDotOptions: {
          color: colorFgInput.value,
          type: "dot",
        },
      });
      qrCodeInstance.append(qrOutputEl);
    }

    codeTypeSelect.addEventListener("change", () => {
      const selectedType = codeTypeSelect.value;
      Object.entries(fieldsMap).forEach(([key, el]) => {
        el.classList.toggle("hidden", key !== selectedType);
      });
      updatePreview();
    });

    btnClearFields.addEventListener("click", () => {
      const type = codeTypeSelect.value;
      if (type === "url") inputUrl.value = "";
      if (type === "text") inputText.value = "";
      if (type === "upi") {
        inputUpiId.value = "";
        inputUpiName.value = "";
        inputUpiAmount.value = "";
      }
      if (type === "wifi") {
        inputWifiSsid.value = "";
        inputWifiPass.value = "";
      }
      if (type === "barcode") inputBarcodeValue.value = "";
      updatePreview();
      showToast("Fields cleared");
    });

    btnSwapColors.addEventListener("click", () => {
      const temp = colorFgInput.value;
      colorFgInput.value = colorBgInput.value;
      colorBgInput.value = temp;
      syncColorUI();
      updatePreview();
    });

    const liveInputs = [
      inputUrl,
      inputText,
      inputUpiId,
      inputUpiName,
      inputUpiAmount,
      inputWifiSsid,
      inputWifiPass,
      inputWifiSecurity,
      inputBarcodeFormat,
      inputBarcodeValue,
    ];

    liveInputs.forEach((input) => {
      input.addEventListener("input", updatePreview);
      input.addEventListener("change", updatePreview);
    });

    [colorFgInput, colorBgInput].forEach((picker) => {
      picker.addEventListener("input", () => {
        syncColorUI();
        updatePreview();
      });
    });

    btnDownloadPng.addEventListener("click", handleDownloadPng);
    btnShareImg.addEventListener("click", handleShareImage);

    syncColorUI();
    updatePreview();
  }

  function syncColorUI() {
    colorFgHex.textContent = colorFgInput.value.toUpperCase();
    colorBgHex.textContent = colorBgInput.value.toUpperCase();
    checkColorContrast();
  }

  function escapeWifiField(val) {
    return val.replace(/([\\;,:"])/g, "\\$1");
  }

  function getEncodedPayload() {
    const type = codeTypeSelect.value;

    switch (type) {
      case "url": {
        const val = inputUrl.value.trim();
        if (!val) return "";
        return /^https?:\/\//i.test(val) ? val : `https://${val}`;
      }
      case "text":
        return inputText.value;
      case "upi": {
        const pa = inputUpiId.value.trim();
        if (!pa) return "";
        const pn = inputUpiName.value.trim();
        const am = inputUpiAmount.value.trim();
        const params = new URLSearchParams();
        params.set("pa", pa);
        if (pn) params.set("pn", pn);
        if (am && Number(am) > 0) params.set("am", Number(am).toFixed(2));
        params.set("cu", "INR");
        return `upi://pay?${params.toString()}`;
      }
      case "wifi": {
        const ssid = inputWifiSsid.value.trim();
        if (!ssid) return "";
        const security = inputWifiSecurity.value;
        const pass = security === "nopass" ? "" : inputWifiPass.value;
        return `WIFI:T:${security};S:${escapeWifiField(ssid)};P:${escapeWifiField(pass)};;`;
      }
      case "barcode":
        return inputBarcodeValue.value.trim();
      default:
        return "";
    }
  }

  function updatePreview() {
    const type = codeTypeSelect.value;
    const payload = getEncodedPayload();
    const fg = colorFgInput.value;
    const bg = colorBgInput.value;

    payloadPreviewEl.textContent = payload || "Empty";
    setExportButtonsEnabled(false);
    hasValidPreview = false;
    previewStatusEl.classList.add("hidden");

    if (type === "barcode") {
      qrOutputEl.classList.add("hidden");
      barcodeOutputEl.classList.remove("hidden");

      if (typeof JsBarcode === "undefined") {
        previewStatusEl.textContent = "JsBarcode library failed to load.";
        previewStatusEl.classList.remove("hidden");
        return;
      }

      if (!payload) {
        barcodeOutputEl.innerHTML = "";
        previewStatusEl.textContent = "Enter a barcode value to generate.";
        previewStatusEl.classList.remove("hidden");
        return;
      }

      const format = inputBarcodeFormat.value;
      if (format === "EAN13" && !/^\d{12,13}$/.test(payload)) {
        barcodeOutputEl.innerHTML = "";
        previewStatusEl.textContent = "EAN-13 requires 12 or 13 digits.";
        previewStatusEl.classList.remove("hidden");
        return;
      }

      try {
        JsBarcode(barcodeOutputEl, payload, {
          format,
          lineColor: fg,
          background: bg,
          width: 2,
          height: 88,
          margin: 12,
          displayValue: true,
          fontSize: 14,
        });
        hasValidPreview = true;
        setExportButtonsEnabled(true);
      } catch {
        barcodeOutputEl.innerHTML = "";
        previewStatusEl.textContent = "Invalid characters for selected barcode format.";
        previewStatusEl.classList.remove("hidden");
      }
      return;
    }

    barcodeOutputEl.classList.add("hidden");
    qrOutputEl.classList.remove("hidden");

    if (!qrCodeInstance) {
      previewStatusEl.textContent = "QR library failed to load.";
      previewStatusEl.classList.remove("hidden");
      return;
    }

    if (!payload) {
      qrOutputEl.classList.add("hidden");
      previewStatusEl.textContent = "Enter details above to update the QR code.";
      previewStatusEl.classList.remove("hidden");
      return;
    }

    qrOutputEl.classList.remove("hidden");
    qrCodeInstance.update({
      data: payload,
      dotsOptions: { color: fg, type: "rounded" },
      backgroundOptions: { color: bg },
      cornersSquareOptions: { color: fg, type: "extra-rounded" },
      cornersDotOptions: { color: fg, type: "dot" },
    });

    hasValidPreview = true;
    setExportButtonsEnabled(true);
  }

  function setExportButtonsEnabled(enabled) {
    btnDownloadPng.disabled = !enabled;
    btnShareImg.disabled = !enabled;
  }

  // --- Color Contrast Calculation (WCAG 2.1 Relative Luminance) ---
  function hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  function relativeLuminance({ r, g, b }) {
    const channel = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }

  function getContrastRatio(hexA, hexB) {
    const lumA = relativeLuminance(hexToRgb(hexA));
    const lumB = relativeLuminance(hexToRgb(hexB));
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function checkColorContrast() {
    const ratio = getContrastRatio(colorFgInput.value, colorBgInput.value);
    contrastRatioValue.textContent = `${ratio.toFixed(1)}:1`;
    contrastWarningEl.classList.toggle("hidden", ratio >= 3.0);
  }

  // --- PNG Generation, Download, and Web Share ---
  async function getGeneratedPngBlob() {
    if (!hasValidPreview) return null;

    if (codeTypeSelect.value === "barcode") {
      return await svgElementToPngBlob(barcodeOutputEl);
    }

    if (qrCodeInstance && typeof qrCodeInstance.getRawData === "function") {
      const raw = await qrCodeInstance.getRawData("png");
      if (raw instanceof Blob) return raw;
      if (raw) return new Blob([raw], { type: "image/png" });
    }

    const canvas = qrOutputEl.querySelector("canvas");
    if (!canvas) return null;
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  function svgElementToPngBlob(svgEl) {
    return new Promise((resolve, reject) => {
      const clonedSvg = svgEl.cloneNode(true);
      const bbox = svgEl.getBoundingClientRect();
      const attrW = parseFloat(svgEl.getAttribute("width"));
      const attrH = parseFloat(svgEl.getAttribute("height"));
      const baseW = Number.isFinite(attrW) && attrW > 0 ? attrW : Math.max(200, Math.round(bbox.width || 300));
      const baseH = Number.isFinite(attrH) && attrH > 0 ? attrH : Math.max(90, Math.round(bbox.height || 140));

      clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clonedSvg.setAttribute("width", String(baseW));
      clonedSvg.setAttribute("height", String(baseH));

      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(clonedSvg);
      const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = baseW * scale;
        canvas.height = baseH * scale;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = colorBgInput.value;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => resolve(blob), "image/png");
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  async function handleDownloadPng() {
    const blob = await getGeneratedPngBlob();
    if (!blob) {
      showToast("Nothing to download yet");
      return;
    }

    const filename = `quickscan-${codeTypeSelect.value}-${Date.now()}.png`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("PNG downloaded");
  }

  async function handleShareImage() {
    const blob = await getGeneratedPngBlob();
    if (!blob) {
      showToast("Nothing to share yet");
      return;
    }

    const filename = `quickscan-${codeTypeSelect.value}.png`;
    const file = new File([blob], filename, { type: "image/png" });

    if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      try {
        await navigator.share({
          title: "QuickScan Code",
          text: getEncodedPayload(),
          files: [file],
        });
      } catch (err) {
        if (err.name !== "AbortError") {
          showToast("Unable to share image");
        }
      }
    } else {
      showToast("Share not supported here — use Download PNG");
    }
  }

  // --- Shared Utilities ---
  async function copyToClipboard(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMessage);
    } catch {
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
