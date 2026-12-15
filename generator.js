(() => { 
  'use strict';

  const QR_LIB_CDN = 'https://unpkg.com';
  const BARCODE_LIB_CDN = 'https://unpkg.com';

  let currentTemplate = 'url';
  let qrCodeInstance = null;
  let libsReadyPromise = null;
  let deferredInstallPrompt = null;

  const els = {
    tabBtns: document.querySelectorAll('.template-tabs .tab-btn'),
    fieldPanels: document.querySelectorAll('.template-fields'),
    urlInput: document.getElementById('urlInput'),
    plainTextInput: document.getElementById('plainTextInput'),
    upiIdInput: document.getElementById('upiIdInput'),
    upiNameInput: document.getElementById('upiNameInput'),
    upiAmountInput: document.getElementById('upiAmountInput'),
    wifiSsidInput: document.getElementById('wifiSsidInput'),
    wifiPasswordInput: document.getElementById('wifiPasswordInput'),
    wifiSecurityInput: document.getElementById('wifiSecurityInput'),
    vcardNameInput: document.getElementById('vcardNameInput'),
    vcardPhoneInput: document.getElementById('vcardPhoneInput'),
    vcardEmailInput: document.getElementById('vcardEmailInput'),
    vcardOrgInput: document.getElementById('vcardOrgInput'),
    barcodeFormatSelect: document.getElementById('barcodeFormatSelect'),
    barcodeValueInput: document.getElementById('barcodeValueInput'),
    checksumStatus: document.getElementById('checksumStatus'),
    fgColorInput: document.getElementById('fgColorInput'),
    bgColorInput: document.getElementById('bgColorInput'),
    eccGroup: document.getElementById('eccGroup'),
    eccSelect: document.getElementById('eccSelect'),
    contrastWarning: document.getElementById('contrastWarning'),
    qrPreviewContainer: document.getElementById('qrPreviewContainer'),
    barcodeSvg: document.getElementById('barcodeSvg'),
    barcodeCanvas: document.getElementById('barcodeCanvas'),
    encodedPreviewLabel: document.getElementById('encodedPreviewLabel'),
    downloadPngBtn: document.getElementById('downloadPngBtn'),
    downloadSvgBtn: document.getElementById('downloadSvgBtn'),
    shareImageBtn: document.getElementById('shareImageBtn'),
    installAppBtn: document.getElementById('installAppBtn')
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  function ensureLibraries() {
    if (libsReadyPromise) return libsReadyPromise;
    libsReadyPromise = Promise.all([
      window.QRCodeStyling ? Promise.resolve() : loadScript(QR_LIB_CDN),
      window.JsBarcode ? Promise.resolve() : loadScript(BARCODE_LIB_CDN)
    ]);
    return libsReadyPromise;
  }

  function selectTemplate(templateName) {
    currentTemplate = templateName;

    els.tabBtns.forEach((btn) => {
      const isMatch = btn.dataset.template === templateName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });

    els.fieldPanels.forEach((panel) => {
      panel.hidden = panel.dataset.fields !== templateName;
    });

    const isBarcode = templateName === 'barcode';
    if (els.eccGroup) els.eccGroup.hidden = isBarcode;
    if (els.qrPreviewContainer) els.qrPreviewContainer.hidden = isBarcode;
    if (els.barcodeSvg) els.barcodeSvg.hidden = !isBarcode;
  function selectTemplate(templateName) {
    currentTemplate = templateName;

    els.tabBtns.forEach((btn) => {
      const isMatch = btn.dataset.template === templateName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });

    els.fieldPanels.forEach((panel) => {
      panel.hidden = panel.dataset.fields !== templateName;
    });

    const isBarcode = templateName === 'barcode';
    if (els.eccGroup) els.eccGroup.hidden = isBarcode;
    if (els.qrPreviewContainer) els.qrPreviewContainer.hidden = isBarcode;
    if (els.barcodeSvg) els.barcodeSvg.hidden = !isBarcode;

    // Sync top nav highlight between QR Generator and Barcode Generator
    document.querySelectorAll('.main-nav .nav-link').forEach((link) => {
      const href = link.getAttribute('href') || '';
      if (href.includes('qr-code-generator.html')) {
        const isBarcodeLink = href.includes('#barcode-1d');
        const active = isBarcode ? isBarcodeLink : !isBarcodeLink;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    });

    renderCode();
  }


    renderCode();
  }

  els.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectTemplate(btn.dataset.template);
    });
  });

  function computeEan13CheckDigit(twelveDigits) {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      const digit = Number(twelveDigits[i]);
      sum += i % 2 === 0 ? digit : digit * 3;
    }
    return (10 - (sum % 10)) % 10;
  }

  function validateAndFormatBarcode(format, rawValue) {
    const val = (rawValue || '').trim();
    if (!els.checksumStatus) return { valid: Boolean(val), value: val };

    if (format === 'CODE128') {
      els.checksumStatus.textContent = val ? 'Code 128 ready (supports letters, numbers, and symbols).' : 'Enter text or numbers.';
      els.checksumStatus.classList.toggle('invalid', !val);
      return { valid: Boolean(val), value: val };
    }

    // EAN-13 Validation
    const digitsOnly = val.replace(/\D/g, '');
    if (digitsOnly.length === 12) {
      const check = computeEan13CheckDigit(digitsOnly);
      const full13 = `${digitsOnly}${check}`;
      els.checksumStatus.textContent = `Auto-computed check digit: ${check} → Full EAN-13: ${full13}`;
      els.checksumStatus.classList.remove('invalid');
      return { valid: true, value: full13 };
    }

    if (digitsOnly.length === 13) {
      const expected = computeEan13CheckDigit(digitsOnly.slice(0, 12));
      const actual = Number(digitsOnly[12]);
      if (expected === actual) {
        els.checksumStatus.textContent = `Valid EAN-13 checksum (${actual}).`;
        els.checksumStatus.classList.remove('invalid');
        return { valid: true, value: digitsOnly };
      } else {
        els.checksumStatus.textContent = `Invalid EAN-13 check digit (${actual}). Expected ${expected}.`;
        els.checksumStatus.classList.add('invalid');
        return { valid: false, value: digitsOnly };
      }
    }

    els.checksumStatus.textContent = `EAN-13 requires 12 or 13 numeric digits (currently ${digitsOnly.length}).`;
    els.checksumStatus.classList.add('invalid');
    return { valid: false, value: digitsOnly };
  }

  function buildPayload() {
    switch (currentTemplate) {
      case 'url':
        return (els.urlInput?.value || '').trim() || 'https://pages.dev';

      case 'text':
        return (els.plainTextInput?.value || '').trim() || 'Hello from ScanFast';

      case 'upi': {
        const pa = encodeURIComponent((els.upiIdInput?.value || '').trim() || 'merchant@upi');
        const pn = encodeURIComponent((els.upiNameInput?.value || '').trim() || 'Merchant');
        const am = (els.upiAmountInput?.value || '').trim();
        let uri = `upi://pay?pa=${pa}&pn=${pn}&cu=INR`;
        if (am && Number(am) > 0) uri += `&am=${encodeURIComponent(am)}`;
        return uri;
      }

      case 'wifi': {
        const ssid = (els.wifiSsidInput?.value || '').replace(/([\\;,:])/g, '\\$1');
        const pass = (els.wifiPasswordInput?.value || '').replace(/([\\;,:])/g, '\\$1');
        const sec = els.wifiSecurityInput?.value || 'WPA';
        return sec === 'nopass'
          ? `WIFI:T:nopass;S:${ssid};;`
          : `WIFI:T:${sec};S:${ssid};P:${pass};;`;
      }

      case 'vcard': {
        const name = (els.vcardNameInput?.value || '').trim();
        const phone = (els.vcardPhoneInput?.value || '').trim();
        const email = (els.vcardEmailInput?.value || '').trim();
        const org = (els.vcardOrgInput?.value || '').trim();
        return [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `FN:${name}`,
          org ? `ORG:${org}` : '',
          phone ? `TEL;TYPE=CELL:${phone}` : '',
          email ? `EMAIL:${email}` : '',
          'END:VCARD'
        ].filter(Boolean).join('\n');
      }

      case 'barcode': {
        const fmt = els.barcodeFormatSelect?.value || 'CODE128';
        return validateAndFormatBarcode(fmt, els.barcodeValueInput?.value);
      }

      default:
        return 'https://pages.dev';
    }
  }
function getRelativeLuminance(hex) {
    const clean = hex.replace('#', '');
    const rgb = [0, 2, 4].map((offset) => {
      const v = parseInt(clean.slice(offset, offset + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  function checkContrast(fgHex, bgHex) {
    if (!els.contrastWarning) return;
    const l1 = getRelativeLuminance(fgHex);
    const l2 = getRelativeLuminance(bgHex);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const isLightOnDark = l1 > l2;
    els.contrastWarning.hidden = ratio >= 3.0 && !isLightOnDark;
  }

  async function renderCode() {
    try {
      await ensureLibraries();
    } catch (err) {
      if (els.encodedPreviewLabel) els.encodedPreviewLabel.textContent = err.message;
      return;
    }

    const fg = els.fgColorInput?.value || '#0f172a';
    const bg = els.bgColorInput?.value || '#ffffff';
    checkContrast(fg, bg);

    if (currentTemplate === 'barcode') {
      const fmt = els.barcodeFormatSelect?.value || 'CODE128';
      const result = buildPayload();
      if (els.encodedPreviewLabel) els.encodedPreviewLabel.textContent = result.value || '';

      if (!result.valid || !result.value) {
        if (els.barcodeSvg) els.barcodeSvg.innerHTML = '';
        return;
      }

      try {
        window.JsBarcode(els.barcodeSvg, result.value, {
          format: fmt,
          lineColor: fg,
          background: bg,
          width: 2,
          height: 90,
          displayValue: true,
          margin: 12
        });
      } catch (_) {
        if (els.checksumStatus) {
          els.checksumStatus.textContent = 'Invalid characters for selected barcode format.';
          els.checksumStatus.classList.add('invalid');
        }
      }
      return;
    }

    // QR Code Rendering
    const payload = buildPayload();
    const ecc = els.eccSelect?.value || 'M';
    if (els.encodedPreviewLabel) {
      els.encodedPreviewLabel.textContent = payload.length > 90 ? `${payload.slice(0, 90)}…` : payload;
    }

    const options = {
      width: 240,
      height: 240,
      type: 'svg',
      data: payload,
      margin: 8,
      qrOptions: { errorCorrectionLevel: ecc },
      dotsOptions: { color: fg, type: 'rounded' },
      backgroundOptions: { color: bg },
      cornersSquareOptions: { color: fg, type: 'extra-rounded' },
      cornersDotOptions: { color: fg }
    };

    if (!qrCodeInstance) {
      qrCodeInstance = new window.QRCodeStyling(options);
      if (els.qrPreviewContainer) {
        els.qrPreviewContainer.innerHTML = '';
        qrCodeInstance.append(els.qrPreviewContainer);
      }
    } else {
      qrCodeInstance.update(options);
    }
  }

  // Export Helpers (PNG, SVG, Share)
  function svgToPngBlob(svgEl, scale = 2) {
    return new Promise((resolve, reject) => {
      const serializer = new XMLSerializer();
      const svgStr = serializer.serializeToString(svgEl);
      const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();

      img.onload = () => {
        const bbox = svgEl.getBoundingClientRect();
        const w = (Number(svgEl.getAttribute('width')) || bbox.width || 300) * scale;
        const h = (Number(svgEl.getAttribute('height')) || bbox.height || 150) * scale;
        const canvas = els.barcodeCanvas || document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to rasterize SVG'));
      };
      img.src = url;
    });
  }

  async function getPngBlob() {
    if (currentTemplate === 'barcode') {
      return svgToPngBlob(els.barcodeSvg, 2);
    }
    if (!qrCodeInstance) throw new Error('QR code not ready');
    return qrCodeInstance.getRawData('png');
  }

  async function getSvgBlob() {
    if (currentTemplate === 'barcode') {
      const svgStr = new XMLSerializer().serializeToString(els.barcodeSvg);
      return new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    }
    if (!qrCodeInstance) throw new Error('QR code not ready');
    return qrCodeInstance.getRawData('svg');
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  els.downloadPngBtn?.addEventListener('click', async () => {
    try {
      const blob = await getPngBlob();
      triggerDownload(blob, `scanfast-${currentTemplate}.png`);
    } catch (err) {
      alert(err.message);
    }
  });

  els.downloadSvgBtn?.addEventListener('click', async () => {
    try {
      const blob = await getSvgBlob();
      triggerDownload(blob, `scanfast-${currentTemplate}.svg`);
    } catch (err) {
      alert(err.message);
    }
  });

  els.shareImageBtn?.addEventListener('click', async () => {
    try {
      const blob = await getPngBlob();
      const file = new File([blob], `scanfast-${currentTemplate}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'ScanFast Code',
          text: 'Generated with ScanFast QR & Barcode Generator',
          files: [file]
        });
      } else {
        triggerDownload(blob, `scanfast-${currentTemplate}.png`);
      }
    } catch (_) {}
  });

  // Bind live updates to all inputs
  document.querySelectorAll('.generator-controls input, .generator-controls select, .generator-controls textarea').forEach((el) => {
    el.addEventListener('input', renderCode);
    el.addEventListener('change', renderCode);
  });

  // Switch to barcode tab automatically if URL hash is #barcode-1d
  function handleHashRoute() {
    if (window.location.hash === '#barcode-1d') {
      selectTemplate('barcode');
    }
  }
  window.addEventListener('hashchange', handleHashRoute);

  // PWA Install Prompt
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

  // Initial Render
  if (window.location.hash === '#barcode-1d') {
    selectTemplate('barcode');
  } else {
    renderCode();
  }
})();