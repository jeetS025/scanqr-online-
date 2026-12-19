(() => {
  'use strict';

  const ZXING_UMD = 'https://' + 'https://unpkg.com';
  const HISTORY_KEY = 'scanfast_history_v1';
  const HISTORY_ENABLED_KEY = 'scanfast_history_enabled_v1';
  const MAX_HISTORY = 100;

  let zxingReadyPromise = null;
  let codeReader = null;
  let activeStream = null;
  let videoDevices = [];
  let currentDeviceIndex = 0;
  let torchOn = false;
  let deferredInstallPrompt = null;
  let activeObjectUrl = null;
  let flashBannerTimer = null;

  const els = {
    tabImage: document.getElementById('tabImage'),
    tabCamera: document.getElementById('tabCamera'),
    panelImage: document.getElementById('panelImage'),
    panelCamera: document.getElementById('panelCamera'),
    tabFlashBanner: document.getElementById('tabFlashBanner'),
    activeModeIndicator: document.getElementById('activeModeIndicator'),
    dropZone: document.getElementById('dropZone'),
    fileInput: document.getElementById('fileInput'),
    chooseImageBtn: document.getElementById('chooseImageBtn'),
    pasteImageBtn: document.getElementById('pasteImageBtn'),
    replaceImageBtn: document.getElementById('replaceImageBtn'),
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
    zoomValue: document.getElementById('zoomValue'),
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
    safetyNotice: document.getElementById('safetyNotice'),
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

  function getZXing() {
    if (zxingReadyPromise) return zxingReadyPromise;
    showStatus('Loading decoder engine...');
    zxingReadyPromise = new Promise((resolve, reject) => {
      if (window.ZXing) {
        codeReader = new window.ZXing.BrowserMultiFormatReader();
        resolve({ ZXing: window.ZXing, reader: codeReader });
        return;
      }
      const script = document.createElement('script');
      script.src = ZXING_UMD;
      script.onload = () => {
        codeReader = new window.ZXing.BrowserMultiFormatReader();
        resolve({ ZXing: window.ZXing, reader: codeReader });
      };
      script.onerror = () => {
        zxingReadyPromise = null;
        reject(new Error('Failed to load scanner library.'));
      };
      document.head.appendChild(script);
    });
    return zxingReadyPromise;
  }

  function showStatus(msg, isError = false) {
    if (!els.scannerStatus) return;
    els.scannerStatus.textContent = msg;
    els.scannerStatus.classList.toggle('error', isError);
    els.scannerStatus.hidden = false;
  }

  function hideStatus() {
    if (els.scannerStatus) els.scannerStatus.hidden = true;
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } catch (_) {}
  }

  function triggerTabFlash(tabBtn, label) {
    if (tabBtn) {
      tabBtn.classList.remove('tab-flash');
      void tabBtn.offsetWidth;
      tabBtn.classList.add('tab-flash');
    }

    if (els.activeModeIndicator) {
      els.activeModeIndicator.textContent = `Mode: ${label}`;
      els.activeModeIndicator.classList.remove('flash');
      void els.activeModeIndicator.offsetWidth;
      els.activeModeIndicator.classList.add('flash');
    }

    if (els.tabFlashBanner) {
      clearTimeout(flashBannerTimer);
      els.tabFlashBanner.textContent = `Active Tab: ${label}`;
      els.tabFlashBanner.hidden = false;
      els.tabFlashBanner.style.animation = 'none';
      void els.tabFlashBanner.offsetWidth;
      els.tabFlashBanner.style.animation = '';
      flashBannerTimer = setTimeout(() => {
        if (els.tabFlashBanner) els.tabFlashBanner.hidden = true;
      }, 1700);
    }
  }

  function switchTab(mode, shouldFlash = true) {
    const isImage = mode === 'image';
    const activeBtn = isImage ? els.tabImage : els.tabCamera;
    const label = activeBtn?.dataset.tabLabel || (isImage ? 'Scan Image' : 'Live Camera');

    els.tabImage?.classList.toggle('active', isImage);
    els.tabImage?.setAttribute('aria-selected', String(isImage));
    if (els.panelImage) els.panelImage.hidden = !isImage;

    els.tabCamera?.classList.toggle('active', !isImage);
    els.tabCamera?.setAttribute('aria-selected', String(!isImage));
    if (els.panelCamera) els.panelCamera.hidden = isImage;

    if (shouldFlash) {
      triggerTabFlash(activeBtn, label);
    }

    if (isImage) stopCamera();
    hideStatus();
  }

  els.tabImage?.addEventListener('click', () => switchTab('image', true));
  els.tabCamera?.addEventListener('click', () => switchTab('camera', true));

  document.querySelectorAll('[data-mode="image"]').forEach((link) => {
    link.addEventListener('click', () => switchTab('image', true));
  });

  function releaseActiveObjectUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  }
  async function decodeImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showStatus('Please choose a valid image file (PNG, JPG, WEBP, GIF, BMP).', true);
      return;
    }

    if (els.panelImage?.hidden) switchTab('image', false);

    releaseActiveObjectUrl();
    activeObjectUrl = URL.createObjectURL(file);

    if (els.previewImg) els.previewImg.src = activeObjectUrl;
    if (els.dropPrompt) els.dropPrompt.hidden = true;
    if (els.imagePreviewWrap) els.imagePreviewWrap.hidden = false;

    try {
      const { ZXing, reader } = await getZXing();
      await waitForImageLoad(els.previewImg);
      showStatus('Scanning image...');

      try {
        const result = await reader.decodeFromImageElement(els.previewImg);
        hideStatus();
        handleDecodeSuccess(result, 'Standard pass');
        return;
      } catch (_) {}

      showStatus('Enhancing contrast & retrying...');
      const canvas = renderHighContrastCanvas(els.previewImg);
      const luminanceSource = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
      const binaryBitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(luminanceSource));
      const multiReader = new ZXing.MultiFormatReader();
      const retryResult = multiReader.decode(binaryBitmap);
      hideStatus();
      handleDecodeSuccess(retryResult, 'High-contrast pass');
    } catch (_) {
      showStatus('No QR code or barcode detected. Ensure the code is sharp and uncropped.', true);
    }
  }

  function waitForImageLoad(imgEl) {
    if (!imgEl) return Promise.reject(new Error('No image element'));
    if (imgEl.complete && imgEl.naturalWidth > 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      imgEl.onload = resolve;
      imgEl.onerror = reject;
    });
  }

  function renderHighContrastCanvas(imgEl) {
    const canvas = document.createElement('canvas');
    const maxDim = 1600;
    let w = imgEl.naturalWidth;
    let h = imgEl.naturalHeight;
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
      const adj = Math.min(255, Math.max(0, gray * contrast + intercept));
      d[i] = d[i + 1] = d[i + 2] = adj;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  els.chooseImageBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    els.fileInput?.click();
  });

  els.replaceImageBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    els.fileInput?.click();
  });

  els.dropZone?.addEventListener('click', () => {
    if (els.imagePreviewWrap?.hidden) {
      els.fileInput?.click();
    }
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
    e.preventDefault();
    e.stopPropagation();
    if (els.fileInput) els.fileInput.value = '';
    els.previewImg?.removeAttribute('src');
    releaseActiveObjectUrl();
    if (els.imagePreviewWrap) els.imagePreviewWrap.hidden = true;
    if (els.dropPrompt) els.dropPrompt.hidden = false;
    hideStatus();
  });

  els.pasteImageBtn?.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        showStatus('On mobile, tap Choose Image to pick a screenshot, or press Ctrl+V / Cmd+V on a keyboard.');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          decodeImageFile(blob);
          return;
        }
      }
      showStatus('No image found in clipboard. Copy a screenshot first or tap Choose Image.');
    } catch (_) {
      showStatus('Browser blocked button paste. Press Ctrl+V / Cmd+V directly on the page, or tap Choose Image.');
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

  els.startCameraBtn?.addEventListener('click', () => startCamera());
  els.stopCameraBtn?.addEventListener('click', () => stopCamera());

  els.switchCameraBtn?.addEventListener('click', async () => {
    if (videoDevices.length < 2) return;
    currentDeviceIndex = (currentDeviceIndex + 1) % videoDevices.length;
    await startCamera(videoDevices[currentDeviceIndex].deviceId);
  });

  async function startCamera(preferredDeviceId = null) {
    try {
      const { reader } = await getZXing();
      stopCamera();
      showStatus('Starting camera...');

      if (!videoDevices.length) {
        videoDevices = await reader.listVideoInputDevices();
        const backIdx = videoDevices.findIndex((d) => /back|rear|environment/i.test(d.label));
        if (backIdx !== -1) currentDeviceIndex = backIdx;
      }

      const deviceId = preferredDeviceId || videoDevices[currentDeviceIndex]?.deviceId || null;
      if (els.switchCameraBtn) els.switchCameraBtn.hidden = videoDevices.length < 2;

      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = true;
      if (els.cameraVideo) els.cameraVideo.hidden = false;
      if (els.scanReticle) els.scanReticle.hidden = false;
      if (els.cameraControls) els.cameraControls.hidden = false;

      reader.decodeFromVideoDevice(deviceId, els.cameraVideo, (result) => {
        if (result) {
          hideStatus();
          handleDecodeSuccess(result, 'Live camera');
          stopCamera();
        }
      });

      setTimeout(() => {
        hideStatus();
        setupCameraTrackCapabilities();
      }, 600);
    } catch (_) {
      stopCamera();
      showStatus('Unable to access camera. Check browser permissions or use Scan Image.', true);
    }
  }

  function setupCameraTrackCapabilities() {
    activeStream = els.cameraVideo?.srcObject;
    const track = activeStream?.getVideoTracks?.()?.[0];
    if (!track || typeof track.getCapabilities !== 'function') return;

    const caps = track.getCapabilities();

    if (caps.zoom && els.zoomWrap && els.zoomSlider) {
      els.zoomWrap.hidden = false;
      els.zoomSlider.min = caps.zoom.min ?? 1;
      els.zoomSlider.max = Math.min(caps.zoom.max ?? 5, 5);
      els.zoomSlider.step = caps.zoom.step ?? 0.1;
      els.zoomSlider.value = caps.zoom.min ?? 1;
      if (els.zoomValue) els.zoomValue.textContent = `${Number(els.zoomSlider.value).toFixed(1)}×`;

      els.zoomSlider.oninput = () => {
        const val = Number(els.zoomSlider.value);
        if (els.zoomValue) els.zoomValue.textContent = `${val.toFixed(1)}×`;
        track.applyConstraints({ advanced: [{ zoom: val }] }).catch(() => {});
      };
    }

    if (caps.torch && els.torchBtn) {
      els.torchBtn.hidden = false;
      els.torchBtn.onclick = async () => {
        torchOn = !torchOn;
        await track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(() => {});
        els.torchBtn.textContent = torchOn ? 'Flashlight: On' : 'Flashlight: Off';
      };
    }
  }

  function stopCamera() {
    if (codeReader) {
      try { codeReader.reset(); } catch (_) {}
    }
    const stream = els.cameraVideo?.srcObject || activeStream;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    if (els.cameraVideo) {
      els.cameraVideo.srcObject = null;
      els.cameraVideo.hidden = true;
    }
    torchOn = false;
    if (els.torchBtn) {
      els.torchBtn.hidden = true;
      els.torchBtn.textContent = 'Flashlight: Off';
    }
    if (els.zoomWrap) els.zoomWrap.hidden = true;
    if (els.scanReticle) els.scanReticle.hidden = true;
    if (els.cameraControls) els.cameraControls.hidden = true;
    if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = false;
  }
  function handleDecodeSuccess(result, passLabel) {
    const text = result.getText().trim();
    const format = result.getBarcodeFormat ? String(result.getBarcodeFormat()) : 'CODE';

    playBeep();
    if (navigator.vibrate) navigator.vibrate(70);

    if (els.resultPanel) els.resultPanel.hidden = false;
    if (els.resultPassInfo) els.resultPassInfo.textContent = passLabel;
    if (els.resultText) els.resultText.textContent = text;
    if (els.wifiDetails) {
      els.wifiDetails.hidden = true;
      els.wifiDetails.innerHTML = '';
    }
    if (els.safetyNotice) {
      els.safetyNotice.hidden = true;
      els.safetyNotice.innerHTML = '';
    }
    if (els.smartActions) els.smartActions.innerHTML = '';

    let category = 'Text';

    if (/^(https?:\/\/)?(wa\.me\/|api\.whatsapp\.com|chat\.whatsapp\.com)|^whatsapp:\/\//i.test(text)) {
      category = 'WhatsApp';
      const href = /^http|^whatsapp:/i.test(text) ? text : `https://${text}`;
      els.smartActions.appendChild(createActionLink('Open in WhatsApp', href));
    } else if (/^https?:\/\//i.test(text)) {
      category = 'Website URL';
      inspectUrlSafety(text);
      els.smartActions.appendChild(createActionLink('Open Link', text));
    } else if (/^upi:\/\/pay/i.test(text)) {
      category = 'UPI Payment';
      try {
        const upiUrl = new URL(text);
        const pa = upiUrl.searchParams.get('pa') || 'Unknown VPA';
        const pn = upiUrl.searchParams.get('pn') || '';
        const am = upiUrl.searchParams.get('am') || '';
        if (els.wifiDetails) {
          els.wifiDetails.hidden = false;
          els.wifiDetails.innerHTML = `<strong>UPI ID:</strong> <code>${escapeHtml(pa)}</code>${pn ? ` &bull; <strong>Payee:</strong> ${escapeHtml(pn)}` : ''}${am ? `<br><strong>Amount:</strong> ₹${escapeHtml(am)}` : ''}`;
        }
      } catch (_) {}
      els.smartActions.appendChild(createActionLink('Pay via UPI App', text));
    } else if (/^WIFI:/i.test(text)) {
      category = 'Wi-Fi';
      const ssid = (text.match(/S:([^;]*)/) || [])[1] || 'Unknown';
      const pass = (text.match(/P:([^;]*)/) || [])[1] || '';
      const sec = (text.match(/T:([^;]*)/) || [])[1] || 'None';
      if (els.wifiDetails) {
        els.wifiDetails.hidden = false;
        els.wifiDetails.innerHTML = `<strong>Network:</strong> ${escapeHtml(ssid)} &bull; <strong>Security:</strong> ${escapeHtml(sec)}<br><strong>Password:</strong> <code>${escapeHtml(pass || '(None)')}</code>`;
      }
      if (pass) {
        els.smartActions.appendChild(createCopyButton('Copy Password', pass));
      }
    } else if (/^BEGIN:VCARD/i.test(text)) {
      category = 'Contact Card';
      const fn = (text.match(/FN:([^\r\n]*)/i) || [])[1] || 'Contact';
      const vcfBtn = document.createElement('button');
      vcfBtn.type = 'button';
      vcfBtn.className = 'btn btn-primary btn-sm';
      vcfBtn.textContent = `Save Contact (${fn})`;
      vcfBtn.addEventListener('click', () => downloadBlob(`${fn.replace(/\s+/g, '_')}.vcf`, text, 'text/vcard'));
      els.smartActions.appendChild(vcfBtn);
    } else if (/^mailto:/i.test(text)) {
      category = 'Email';
      els.smartActions.appendChild(createActionLink('Send Email', text));
    } else if (/^tel:/i.test(text)) {
      category = 'Phone Number';
      els.smartActions.appendChild(createActionLink('Call Number', text));
    } else if (/^smsto?:|^sms:/i.test(text)) {
      category = 'SMS Message';
      els.smartActions.appendChild(createActionLink('Send SMS', text));
    } else if (/^\d{8,14}$/.test(text)) {
      category = 'Product Barcode';
      const searchUrl = ['https:', '', 'google.com', 'search?q='].join('/') + encodeURIComponent(text);
      els.smartActions.appendChild(createActionLink('Search Product', searchUrl));
    }

    if (els.resultBadge) els.resultBadge.textContent = `${category} (${format})`;
    els.smartActions.appendChild(createCopyButton('Copy Text', text));

    saveToHistory(text, category);
  }

  function inspectUrlSafety(rawUrl) {
    if (!els.safetyNotice) return;
    try {
      const parsed = new URL(rawUrl);
      const shorteners = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'rb.gy'];
      const isShort = shorteners.some((d) => parsed.hostname === d || parsed.hostname.endsWith('.' + d));
      const isHttp = parsed.protocol === 'http:';

      els.safetyNotice.hidden = false;
      if (isShort || isHttp) {
        els.safetyNotice.innerHTML = `<strong>Safety Check:</strong> Destination host is <code>${escapeHtml(parsed.hostname)}</code> (${isHttp ? 'unencrypted HTTP' : 'shortened link'}). Verify you trust this source before opening.`;
      } else {
        els.safetyNotice.innerHTML = `<strong>Verified HTTPS Domain:</strong> <code>${escapeHtml(parsed.hostname)}</code>`;
      }
    } catch (_) {}
  }

  function createActionLink(label, url) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.className = 'btn btn-primary btn-sm';
    a.textContent = label;
    return a;
  }

  function createCopyButton(label, value) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = label;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
        btn.textContent = 'Copied!';
        setTimeout(() => (btn.textContent = label), 1500);
      } catch (_) {}
    });
    return btn;
  }

  function escapeHtml(str) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return str.replace(/[&<>"']/g, (m) => map[m]);
  }

  function loadHistory() {
    try {
      const data = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (_) {
      return [];
    }
  }

  function saveToHistory(text, type) {
    if (localStorage.getItem(HISTORY_ENABLED_KEY) === 'false') return;
    const list = loadHistory();
    list.unshift({ type, text, timestamp: new Date().toISOString() });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
    renderHistory();
  }

  function renderHistory() {
    const list = loadHistory();
    if (els.historyCount) els.historyCount.textContent = String(list.length);
    if (!els.historyList) return;

    els.historyList.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('li');
      empty.className = 'history-item';
      empty.textContent = 'No scans recorded yet.';
      els.historyList.appendChild(empty);
      return;
    }

    list.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';

      const metaWrap = document.createElement('div');
      metaWrap.className = 'history-item-meta';

      const timeEl = document.createElement('div');
      timeEl.className = 'history-item-time';
      timeEl.textContent = `${item.type} • ${new Date(item.timestamp).toLocaleString()}`;

      const textEl = document.createElement('span');
      textEl.className = 'history-item-text';
      textEl.textContent = item.text;

      metaWrap.append(timeEl, textEl);
      li.append(metaWrap, createCopyButton('Copy', item.text));
      els.historyList.appendChild(li);
    });
  }

  els.historyToggleBtn?.addEventListener('click', () => {
    if (!els.historyDrawer) return;
    const isHidden = els.historyDrawer.hidden;
    els.historyDrawer.hidden = !isHidden;
    els.historyToggleBtn.setAttribute('aria-expanded', String(isHidden));
    if (isHidden) renderHistory();
  });

  if (els.historyEnabledToggle) {
    els.historyEnabledToggle.checked = localStorage.getItem(HISTORY_ENABLED_KEY) !== 'false';
    els.historyEnabledToggle.addEventListener('change', (e) => {
      localStorage.setItem(HISTORY_ENABLED_KEY, e.target.checked ? 'true' : 'false');
    });
  }

  els.clearHistoryBtn?.addEventListener('click', () => {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  });

  els.exportJsonBtn?.addEventListener('click', () => {
    downloadBlob('scan-history.json', JSON.stringify(loadHistory(), null, 2), 'application/json');
  });

  els.exportCsvBtn?.addEventListener('click', () => {
    const rows = [
      ['Type', 'Timestamp', 'Content'],
      ...loadHistory().map((i) => [i.type, i.timestamp, `"${i.text.replace(/"/g, '""')}"`])
    ];
    downloadBlob('scan-history.csv', rows.map((r) => r.join(',')).join('\n'), 'text/csv');
  });

  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (els.installAppBtn) els.installAppBtn.hidden = false;
  });

  els.installAppBtn?.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
    } else {
      alert('To install: tap your browser menu (⋮ or Share) and select "Add to Home Screen" or "Install App".');
    }
  });

  function syncActiveNavTab() {
    const path = window.location.pathname.split('/').pop() || 'index.html';
    const hash = window.location.hash;
    const navLinks = document.querySelectorAll('.main-nav .nav-link');

    navLinks.forEach((link) => {
      link.classList.remove('active');
      link.removeAttribute('aria-current');
      const href = link.getAttribute('href') || '';

      if (hash && href.endsWith(hash)) {
        link.classList.add('active');
        link.setAttribute('aria-current', 'page');
      } else if (!hash && (href === path || (path === 'index.html' && href === 'index.html'))) {
        link.classList.add('active');
        link.setAttribute('aria-current', 'page');
      }
    });
  }

  document.querySelectorAll('.main-nav .nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.main-nav .nav-link').forEach((l) => {
        l.classList.remove('active');
        l.removeAttribute('aria-current');
      });
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    });
  });

  window.addEventListener('hashchange', syncActiveNavTab);
  syncActiveNavTab();
  renderHistory();
})();
