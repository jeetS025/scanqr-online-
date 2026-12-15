  (() => {
  'use strict';

  const ZXING_CDN = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm';
  const HISTORY_KEY = 'scanfast_history_v1';
  const HISTORY_ENABLED_KEY = 'scanfast_history_enabled_v1';
  const MAX_HISTORY = 100;

  let zxingModulePromise = null;
  let codeReader = null;
  let cameraControls = null;
  let videoDevices = [];
  let currentDeviceIndex = 0;
  let torchOn = false;
  let deferredInstallPrompt = null;
  let activeObjectUrl = null;

  // DOM Elements
  const els = {
    tabImage: document.getElementById('tabImage'),
    tabCamera: document.getElementById('tabCamera'),
    panelImage: document.getElementById('panelImage'),
    panelCamera: document.getElementById('panelCamera'),
    dropZone: document.getElementById('dropZone'),
    fileInput: document.getElementById('fileInput'),
    chooseImageBtn: document.getElementById('chooseImageBtn'),
    pasteImageBtn: document.getElementById('pasteImageBtn'),
    dropPrompt: document.getElementById('dropPrompt'),
    imagePreviewWrap: document.getElementById('imagePreviewWrap'),
    previewImg: document.getElementById('previewImg'),
    clearImageBtn: document.getElementById('clearImageBtn'),
    startCameraBtn: document.getElementById('startCameraBtn'),
    stopCameraBtn: document.getElementById('stopCameraBtn'),
    switchCameraBtn: document.getElementById('switchCameraBtn'),
    torchBtn: document.getElementById('torchBtn'),
    zoomWrap: document.getElementById('zoomWrap'),
    zoomSlider: document.getElementById('zoomSlider'),
    cameraPlaceholder: document.getElementById('cameraPlaceholder'),
    cameraVideo: document.getElementById('cameraVideo'),
    scanReticle: document.getElementById('scanReticle'),
    cameraControls: document.getElementById('cameraControls'),
    scannerStatus: document.getElementById('scannerStatus'),
    resultPanel: document.getElementById('resultPanel'),
    resultBadge: document.getElementById('resultBadge'),
    resultPassInfo: document.getElementById('resultPassInfo'),
    resultText: document.getElementById('resultText'),
    wifiDetails: document.getElementById('wifiDetails'),
    smartActions: document.getElementById('smartActions'),
    historyToggleBtn: document.getElementById('historyToggleBtn'),
    historyDrawer: document.getElementById('historyDrawer'),
    historyCount: document.getElementById('historyCount'),
    historyEnabledToggle: document.getElementById('historyEnabledToggle'),
    historyList: document.getElementById('historyList'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
    installAppBtn: document.getElementById('installAppBtn')
  };

  /* --------------------------------------------------------------------------
   * 1. Lazy-Loaded ZXing Engine
   * ----------------------------------------------------------------------- */
  async function getZXing() {
    if (!zxingModulePromise) {
      showStatus('Loading decoder engine...');
      zxingModulePromise = import(ZXING_CDN);
    }
    const mod = await zxingModulePromise;
    if (!codeReader) {
      codeReader = new mod.BrowserMultiFormatReader();
    }
    return { mod, reader: codeReader };
  }

  function showStatus(msg, isError = false) {
    if (!els.scannerStatus) return;
    els.scannerStatus.textContent = msg;
    els.scannerStatus.classList.toggle('error', isError);
    els.scannerStatus.hidden = false;
  }

  function hideStatus() {
    if (!els.scannerStatus) return;
    els.scannerStatus.hidden = true;
  }

  /* --------------------------------------------------------------------------
   * 2. Mode Switcher (Scan Image vs Camera)
   * ----------------------------------------------------------------------- */
  function switchTab(mode) {
    const isImage = mode === 'image';
    els.tabImage?.classList.toggle('active', isImage);
    els.tabImage?.setAttribute('aria-selected', String(isImage));
    if (els.panelImage) els.panelImage.hidden = !isImage;

    els.tabCamera?.classList.toggle('active', !isImage);
    els.tabCamera?.setAttribute('aria-selected', String(!isImage));
    if (els.panelCamera) els.panelCamera.hidden = isImage;

    if (isImage) {
      stopCamera();
    }
    hideStatus();
  }

  els.tabImage?.addEventListener('click', () => switchTab('image'));
  els.tabCamera?.addEventListener('click', () => switchTab('camera'));

  /* --------------------------------------------------------------------------
   * 3. Dual-Engine Image Decoder (Pass 1: Raw, Pass 2: High-Contrast Canvas)
   * ----------------------------------------------------------------------- */
  function releaseActiveObjectUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  }

  async function decodeImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showStatus('Please provide a valid image file (PNG, JPG, WEBP, GIF, BMP).', true);
      return;
    }

    if (els.panelImage?.hidden) {
      switchTab('image');
    }

    releaseActiveObjectUrl();
    const objectUrl = URL.createObjectURL(file);
    activeObjectUrl = objectUrl;

    if (els.previewImg) els.previewImg.src = objectUrl;
    if (els.dropPrompt) els.dropPrompt.hidden = true;
    if (els.imagePreviewWrap) els.imagePreviewWrap.hidden = false;

    try {
      const { reader } = await getZXing();
      await waitForImageLoad(els.previewImg);
      showStatus('Scanning image...');

      // Pass 1: Direct decode on original image
      try {
        const result = await reader.decodeFromImageElement(els.previewImg);
        hideStatus();
        handleDecodeSuccess(result, 'Standard pass');
        return;
      } catch (_) {
        // Fallback to Pass 2
      }

      // Pass 2: High-contrast grayscale HTML5 Canvas retry
      showStatus('Enhancing contrast & retrying...');
      const enhancedCanvas = renderHighContrastCanvas(els.previewImg);
      const retryResult = reader.decodeFromCanvas(enhancedCanvas);
      hideStatus();
      handleDecodeSuccess(retryResult, 'High-contrast pass');
    } catch (_) {
      showStatus('No QR code or barcode found. Ensure the code is clear and uncropped.', true);
    }
  }

  function waitForImageLoad(imgEl) {
    if (!imgEl) return Promise.reject(new Error('Missing preview element'));
    if (imgEl.complete && imgEl.naturalWidth > 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      imgEl.onload = () => resolve();
      imgEl.onerror = () => reject(new Error('Failed to load image'));
    });
  }

  function renderHighContrastCanvas(imgEl) {
    const canvas = document.createElement('canvas');
    const maxDim = 1600;
    let { naturalWidth: w, naturalHeight: h } = imgEl;

    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const contrast = 1.75;
    const intercept = 128 * (1 - contrast);

    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const adjusted = Math.min(255, Math.max(0, gray * contrast + intercept));
      d[i] = adjusted;
      d[i + 1] = adjusted;
      d[i + 2] = adjusted;
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  // Drag-and-Drop & File Input
  els.chooseImageBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    els.fileInput?.click();
  });

  els.dropZone?.addEventListener('click', () => {
    if (els.imagePreviewWrap?.hidden) els.fileInput?.click();
  });

  els.dropZone?.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && els.imagePreviewWrap?.hidden) {
      e.preventDefault();
      els.fileInput?.click();
    }
  });

  els.fileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      decodeImageFile(e.target.files[0]);
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    els.dropZone?.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropZone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    els.dropZone?.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropZone.classList.remove('drag-over');
    });
  });

  els.dropZone?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) decodeImageFile(file);
  });

  els.clearImageBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (els.fileInput) els.fileInput.value = '';
    els.previewImg?.removeAttribute('src');
    releaseActiveObjectUrl();
    if (els.imagePreviewWrap) els.imagePreviewWrap.hidden = true;
    if (els.dropPrompt) els.dropPrompt.hidden = false;
    hideStatus();
  });

  // Clipboard Paste Button & Global Ctrl+V / Cmd+V Listener
  els.pasteImageBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        showStatus('Clipboard button unsupported here—press Ctrl+V or Cmd+V instead.', true);
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          decodeImageFile(blob);
          return;
        }
      }
      showStatus('No image found in clipboard.', true);
    } catch (_) {
      showStatus('Clipboard permission denied. Press Ctrl+V or Cmd+V anywhere on the page.', true);
    }
  });

  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) decodeImageFile(file);
        return;
      }
    }
  });

  /* --------------------------------------------------------------------------
   * 4. Camera Mode (On-Demand Start, Zoom, Torch, Switch Camera)
   * ----------------------------------------------------------------------- */
  els.startCameraBtn?.addEventListener('click', () => startCamera());
  els.stopCameraBtn?.addEventListener('click', () => stopCamera());

  els.switchCameraBtn?.addEventListener('click', async () => {
    if (videoDevices.length < 2) return;
    currentDeviceIndex = (currentDeviceIndex + 1) % videoDevices.length;
    await startCamera(videoDevices[currentDeviceIndex].deviceId);
  });

  async function startCamera(preferredDeviceId = null) {
    try {
      const { mod, reader } = await getZXing();
      stopCamera(false);
      showStatus('Starting camera...');

      if (!videoDevices.length) {
        videoDevices = await mod.BrowserCodeReader.listVideoInputDevices();
        const backIdx = videoDevices.findIndex((d) => /back|rear|environment/i.test(d.label));
        if (backIdx !== -1) currentDeviceIndex = backIdx;
      }

      const deviceId = preferredDeviceId || videoDevices[currentDeviceIndex]?.deviceId || undefined;
      if (els.switchCameraBtn) els.switchCameraBtn.hidden = videoDevices.length < 2;

      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = true;
      if (els.cameraVideo) els.cameraVideo.hidden = false;
      if (els.scanReticle) els.scanReticle.hidden = false;
      if (els.cameraControls) els.cameraControls.hidden = false;

      cameraControls = await reader.decodeFromVideoDevice(
        deviceId,
        els.cameraVideo,
        (result, _err, controls) => {
          if (result) {
            hideStatus();
            handleDecodeSuccess(result, 'Live camera');
            if (navigator.vibrate) navigator.vibrate(60);
            controls.stop();
            resetCameraUI();
          }
        }
      );

      hideStatus();
      setupCameraTrackCapabilities();
    } catch (_) {
      resetCameraUI();
      showStatus('Unable to access camera. Check browser permissions or use Scan Image.', true);
    }
  }

  function setupCameraTrackCapabilities() {
    const stream = els.cameraVideo?.srcObject;
    const track = stream?.getVideoTracks?.()?.[0];
    if (!track || typeof track.getCapabilities !== 'function') return;

    const caps = track.getCapabilities();

    if (caps.zoom && els.zoomWrap && els.zoomSlider) {
      els.zoomWrap.hidden = false;
      els.zoomSlider.min = caps.zoom.min ?? 1;
      els.zoomSlider.max = caps.zoom.max ?? 5;
      els.zoomSlider.step = caps.zoom.step ?? 0.1;
      els.zoomSlider.value = caps.zoom.min ?? 1;
      els.zoomSlider.oninput = () => {
        track.applyConstraints({ advanced: [{ zoom: Number(els.zoomSlider.value) }] }).catch(() => {});
      };
    } else if (els.zoomWrap) {
      els.zoomWrap.hidden = true;
    }

    if (caps.torch && els.torchBtn) {
      torchOn = false;
      els.torchBtn.hidden = false;
      els.torchBtn.textContent = 'Flashlight: Off';
      els.torchBtn.onclick = async () => {
        torchOn = !torchOn;
        try {
          await track.applyConstraints({ advanced: [{ torch: torchOn }] });
          els.torchBtn.textContent = `Flashlight: ${torchOn ? 'On' : 'Off'}`;
        } catch (_) {
          torchOn = !torchOn;
        }
      };
    } else if (els.torchBtn) {
      els.torchBtn.hidden = true;
    }
  }

  function stopCamera(resetUI = true) {
    if (cameraControls) {
      try {
        cameraControls.stop();
      } catch (_) {}
      cameraControls = null;
    }
    const stream = els.cameraVideo?.srcObject;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      if (els.cameraVideo) els.cameraVideo.srcObject = null;
    }
    if (resetUI) resetCameraUI();
  }

  function resetCameraUI() {
    if (els.cameraVideo) els.cameraVideo.hidden = true;
    if (els.scanReticle) els.scanReticle.hidden = true;
    if (els.cameraControls) els.cameraControls.hidden = true;
    if (els.zoomWrap) els.zoomWrap.hidden = true;
    if (els.torchBtn) els.torchBtn.hidden = true;
    if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = false;
  }

  /* --------------------------------------------------------------------------
   * 5. Smart Result Panel & Payload Parsers (URL, WhatsApp, UPI, Wi-Fi, 1D)
   * ----------------------------------------------------------------------- */
  function handleDecodeSuccess(result, passLabel) {
    const text = result.getText();
    const formatName = formatBarcodeName(result.getBarcodeFormat());

    if (els.resultBadge) els.resultBadge.textContent = formatName;
    if (els.resultPassInfo) els.resultPassInfo.textContent = passLabel;
    if (els.resultText) els.resultText.textContent = text;
    if (els.wifiDetails) {
      els.wifiDetails.hidden = true;
      els.wifiDetails.textContent = '';
    }
    if (els.smartActions) els.smartActions.innerHTML = '';

    buildSmartActions(text, formatName);
    if (els.resultPanel) els.resultPanel.hidden = false;

    saveToHistory({
      text,
      format: formatName,
      timestamp: new Date().toISOString()
    });
  }

  function formatBarcodeName(formatCode) {
    if (typeof formatCode === 'string' && formatCode.trim()) return formatCode;
    const map = {
      0: 'AZTEC',
      1: 'CODABAR',
      2: 'CODE_39',
      3: 'CODE_93',
      4: 'CODE_128',
      5: 'DATA_MATRIX',
      6: 'EAN_8',
      7: 'EAN_13',
      8: 'ITF',
      9: 'MAXICODE',
      10: 'PDF_417',
      11: 'QR_CODE',
      12: 'RSS_14',
      13: 'RSS_EXPANDED',
      14: 'UPC_A',
      15: 'UPC_E'
    };
    return map[formatCode] || String(formatCode || 'CODE');
  }

  function isWhatsAppUrl(str) {
    return /^(https?:\/\/((wa\.me\/)|(www\.|api\.|chat\.)?whatsapp\.com\/)|whatsapp:\/\/)/i.test(str);
  }

  function isSafeExternalUrl(str) {
    try {
      const parsed = new URL(str);
      return ['http:', 'https:', 'whatsapp:'].includes(parsed.protocol);
    } catch (_) {
      return false;
    }
  }

  function buildSmartActions(text, formatName) {
    if (!els.smartActions) return;
    const trimmed = text.trim();

    // 0. WhatsApp QR / Link Action
    if (isWhatsAppUrl(trimmed) && isSafeExternalUrl(trimmed)) {
      const waBtn = document.createElement('a');
      waBtn.href = trimmed;
      waBtn.target = '_blank';
      waBtn.rel = 'noopener noreferrer nofollow';
      waBtn.className = 'btn btn-primary btn-sm';
      waBtn.textContent = 'Open in WhatsApp';
      els.smartActions.appendChild(waBtn);
    } else if (/^https?:\/\//i.test(trimmed) && isSafeExternalUrl(trimmed)) {
      // 1. General URL Action
      const linkBtn = document.createElement('a');
      linkBtn.href = trimmed;
      linkBtn.target = '_blank';
      linkBtn.rel = 'noopener noreferrer nofollow';
      linkBtn.className = 'btn btn-primary btn-sm';
      linkBtn.textContent = 'Open Link';
      els.smartActions.appendChild(linkBtn);
    }

    // 2. UPI Payment Action
    if (/^upi:\/\/pay\?/i.test(trimmed)) {
      const upiBtn = document.createElement('a');
      upiBtn.href = trimmed;
      upiBtn.className = 'btn btn-primary btn-sm';
      upiBtn.textContent = 'Pay via UPI App';
      els.smartActions.appendChild(upiBtn);
    }

    // 3. Wi-Fi Credentials Parser (WIFI:T:...;S:...;P:...;;)
    if (/^WIFI:/i.test(trimmed)) {
      const wifi = parseWifiString(trimmed);
      if (wifi) {
        const wifiBtn = document.createElement('button');
        wifiBtn.type = 'button';
        wifiBtn.className = 'btn btn-primary btn-sm';
        wifiBtn.textContent = 'Show & Copy Wi-Fi Password';
        wifiBtn.addEventListener('click', () => {
          if (els.wifiDetails) {
            els.wifiDetails.hidden = false;
            els.wifiDetails.textContent = `Network (SSID): ${wifi.ssid || 'N/A'} | Security: ${wifi.type || 'None'} | Password: ${wifi.password || '(No password)'}`;
          }
          if (wifi.password) {
            copyText(wifi.password, wifiBtn, 'Password Copied!');
          }
        });
        els.smartActions.appendChild(wifiBtn);
      }
    }

    // 4. 1D Retail Product Barcode (EAN / UPC)
    const isRetail1D = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'].includes(formatName) || /^\d{8,14}$/.test(trimmed);
    if (isRetail1D) {
      const searchBtn = document.createElement('a');
      searchBtn.href = `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
      searchBtn.target = '_blank';
      searchBtn.rel = 'noopener noreferrer';
      searchBtn.className = 'btn btn-primary btn-sm';
      searchBtn.textContent = 'Search Product';
      els.smartActions.appendChild(searchBtn);
    }

    // 5. Default Copy Text Button
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-secondary btn-sm';
    copyBtn.textContent = 'Copy Text';
    copyBtn.addEventListener('click', () => copyText(trimmed, copyBtn, 'Copied!'));
    els.smartActions.appendChild(copyBtn);
  }

  function parseWifiString(raw) {
    const body = raw.replace(/^WIFI:/i, '');
    const getField = (key) => {
      const match = body.match(new RegExp(`(?:^|;)${key}:((?:\\\\;|[^;])*)`, 'i'));
      return match ? match[1].replace(/\\([\\;,:"])/g, '$1') : '';
    };
    return {
      type: getField('T'),
      ssid: getField('S'),
      password: getField('P')
    };
  }

  async function copyText(str, btnEl, successLabel) {
    try {
      await navigator.clipboard.writeText(str);
      const orig = btnEl.textContent;
      btnEl.textContent = successLabel;
      setTimeout(() => {
        btnEl.textContent = orig;
      }, 1600);
    } catch (_) {
      showStatus('Could not copy automatically. Please select and copy the text manually.', true);
    }
  }

  /* --------------------------------------------------------------------------
   * 6. Privacy-First Local History Drawer (Max 100 items in localStorage)
   * ----------------------------------------------------------------------- */
  function isHistoryEnabled() {
    const val = localStorage.getItem(HISTORY_ENABLED_KEY);
    return val === null ? true : val === 'true';
  }

  function getHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveToHistory(entry) {
    if (!isHistoryEnabled()) return;
    const list = getHistory();
    list.unshift(entry);
    if (list.length > MAX_HISTORY) list.length = MAX_HISTORY;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    renderHistory();
  }

  function renderHistory() {
    const list = getHistory();
    if (els.historyCount) els.historyCount.textContent = String(list.length);
    if (!els.historyList) return;
    els.historyList.innerHTML = '';

    if (!list.length) {
      const empty = document.createElement('li');
      empty.className = 'history-item';
      empty.textContent = 'No local scans saved yet.';
      els.historyList.appendChild(empty);
      return;
    }

    list.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';

      const meta = document.createElement('div');
      meta.className = 'history-item-meta';

      const textSpan = document.createElement('span');
      textSpan.className = 'history-item-text';
      textSpan.textContent = item.text;

      const timeSpan = document.createElement('span');
      timeSpan.className = 'history-item-time';
      timeSpan.textContent = `${item.format} • ${new Date(item.timestamp).toLocaleString()}`;

      meta.append(textSpan, timeSpan);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-secondary btn-sm';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => copyText(item.text, copyBtn, 'Copied'));

      li.append(meta, copyBtn);
      els.historyList.appendChild(li);
    });
  }

  els.historyToggleBtn?.addEventListener('click', () => {
    if (!els.historyDrawer) return;
    const isHidden = els.historyDrawer.hidden;
    els.historyDrawer.hidden = !isHidden;
    els.historyToggleBtn.setAttribute('aria-expanded', String(isHidden));
  });

  if (els.historyEnabledToggle) {
    els.historyEnabledToggle.checked = isHistoryEnabled();
    els.historyEnabledToggle.addEventListener('change', (e) => {
      localStorage.setItem(HISTORY_ENABLED_KEY, String(e.target.checked));
    });
  }

  els.clearHistoryBtn?.addEventListener('click', () => {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  });

  els.exportJsonBtn?.addEventListener('click', () => {
    const data = JSON.stringify(getHistory(), null, 2);
    downloadFile(data, 'scan-history.json', 'application/json');
  });

  function sanitizeCsvCell(val) {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  }

  els.exportCsvBtn?.addEventListener('click', () => {
    const rows = [['Timestamp', 'Format', 'Text']];
    getHistory().forEach((item) => {
      rows.push([
        sanitizeCsvCell(item.timestamp),
        sanitizeCsvCell(item.format),
        sanitizeCsvCell(item.text)
      ]);
    });
    const csv = rows.map((r) => r.join(',')).join('\n');
    downloadFile(csv, 'scan-history.csv', 'text/csv;charset=utf-8;');
  });

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* --------------------------------------------------------------------------
   * 7. PWA Install Prompt Handler
   * ----------------------------------------------------------------------- */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  els.installAppBtn?.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
    } else {
      showStatus('To install: open your browser menu and select "Add to Home Screen" or "Install App".');
    }
  });

  // Initial History Render
  renderHistory();
})();l 
    