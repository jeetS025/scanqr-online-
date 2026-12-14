import QRCodeStyling from 'https://cdn.jsdelivr.net/npm/qr-code-styling/+esm';
import 'https://cdn.jsdelivr.net/npm/jsbarcode@3.12.3/dist/JsBarcode.all.min.js';

(() => {
  'use strict';

  const els = {
    tabs: Array.from(document.querySelectorAll('.template-tabs .tab-btn')),
    fieldSections: Array.from(document.querySelectorAll('.template-fields')),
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
    previewBox: document.getElementById('previewBox'),
    qrPreviewContainer: document.getElementById('qrPreviewContainer'),
    barcodeSvg: document.getElementById('barcodeSvg'),
    barcodeCanvas: document.getElementById('barcodeCanvas'),
    encodedPreviewLabel: document.getElementById('encodedPreviewLabel'),
    downloadPngBtn: document.getElementById('downloadPngBtn'),
    downloadSvgBtn: document.getElementById('downloadSvgBtn'),
    shareImageBtn: document.getElementById('shareImageBtn'),
    installAppBtn: document.getElementById('installAppBtn')
  };

  let activeTemplate = 'url';
  let currentBarcodeValue = '';
  let deferredInstallPrompt = null;

  const qrInstance = new QRCodeStyling({
    width: 240,
    height: 240,
    type: 'svg',
    data: 'https://example.com',
    margin: 8,
    qrOptions: {
      errorCorrectionLevel: 'M'
    },
    dotsOptions: {
      color: '#0f172a',
      type: 'square'
    },
    backgroundOptions: {
      color: '#ffffff'
    },
    cornersSquareOptions: {
      color: '#0f172a',
      type: 'square'
    },
    cornersDotOptions: {
      color: '#0f172a',
      type: 'square'
    }
  });

  qrInstance.append(els.qrPreviewContainer);

  /* --------------------------------------------------------------------------
   * 1. Template Tabs & Payload Builders
   * ----------------------------------------------------------------------- */
  function setTemplate(template) {
    activeTemplate = template;

    els.tabs.forEach((tab) => {
      const selected = tab.dataset.template === template;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
    });

    els.fieldSections.forEach((section) => {
      section.hidden = section.dataset.fields !== template;
    });

    const isBarcode = template === 'barcode';
    els.eccGroup.hidden = isBarcode;
    els.qrPreviewContainer.hidden = isBarcode;
    els.barcodeSvg.hidden = !isBarcode;

    renderPreview();
  }

  els.tabs.forEach((tab) => {
    tab.addEventListener('click', () => setTemplate(tab.dataset.template));
  });

  function escapeWifiField(val) {
    return String(val || '').replace(/([\\;,:"])/g, '\\$1');
  }

  function buildQrPayload() {
    switch (activeTemplate) {
      case 'url': {
        const raw = els.urlInput.value.trim();
        if (!raw) return 'https://example.com';
        return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      }
      case 'text':
        return els.plainTextInput.value || ' ';
      case 'upi': {
        const pa = encodeURIComponent(els.upiIdInput.value.trim() || 'merchant@upi');
        const pn = encodeURIComponent(els.upiNameInput.value.trim() || 'Payee');
        const amtRaw = els.upiAmountInput.value.trim();
        const am = amtRaw && Number(amtRaw) > 0 ? `&am=${encodeURIComponent(Number(amtRaw).toFixed(2))}` : '';
        return `upi://pay?pa=${pa}&pn=${pn}${am}&cu=INR`;
      }
      case 'wifi': {
        const type = els.wifiSecurityInput.value;
        const ssid = escapeWifiField(els.wifiSsidInput.value);
        const pass = escapeWifiField(els.wifiPasswordInput.value);
        const hiddenFlag = 'false';
        return type === 'nopass'
          ? `WIFI:T:nopass;S:${ssid};H:${hiddenFlag};;`
          : `WIFI:T:${type};S:${ssid};P:${pass};H:${hiddenFlag};;`;
      }
      case 'vcard': {
        const name = els.vcardNameInput.value.trim() || 'Contact';
        const tel = els.vcardPhoneInput.value.trim();
        const email = els.vcardEmailInput.value.trim();
        const org = els.vcardOrgInput.value.trim();
        const lines = [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `FN:${name}`,
          `N:${name};;;;`
        ];
        if (org) lines.push(`ORG:${org}`);
        if (tel) lines.push(`TEL;TYPE=CELL:${tel}`);
        if (email) lines.push(`EMAIL:${email}`);
        lines.push('END:VCARD');
        return lines.join('\n');
      }
      default:
        return 'https://example.com';
    }
  }

  /* --------------------------------------------------------------------------
   * 2. EAN-13 Checksum Validation & Barcode Rendering
   * ----------------------------------------------------------------------- */
  function computeEan13CheckDigit(twelveDigits) {
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
      const digit = Number(twelveDigits[i]);
      sum += i % 2 === 0 ? digit : digit * 3;
    }
    return (10 - (sum % 10)) % 10;
  }

  function resolveBarcodeInput(format, rawInput) {
    const trimmed = rawInput.trim();
    if (format === 'CODE128') {
      const val = trimmed || 'SCAN-128-2026';
      els.checksumStatus.textContent = `Code 128 encodes ${val.length} character(s).`;
      els.checksumStatus.classList.remove('invalid');
      return { valid: true, value: val };
    }

    // EAN-13 expects 12 or 13 numeric digits
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length === 12) {
      const check = computeEan13CheckDigit(digitsOnly);
      const full13 = `${digitsOnly}${check}`;
      els.checksumStatus.textContent = `Computed EAN-13 check digit: ${check} → ${full13}`;
      els.checksumStatus.classList.remove('invalid');
      return { valid: true, value: full13 };
    }

    if (digitsOnly.length === 13) {
      const expectedCheck = computeEan13CheckDigit(digitsOnly.slice(0, 12));
      const actualCheck = Number(digitsOnly[12]);
      if (expectedCheck === actualCheck) {
        els.checksumStatus.textContent = `Valid EAN-13 checksum (check digit ${actualCheck}).`;
        els.checksumStatus.classList.remove('invalid');
        return { valid: true, value: digitsOnly };
      }
      els.checksumStatus.textContent = `Invalid EAN-13 checksum: expected ${expectedCheck}, got ${actualCheck}.`;
      els.checksumStatus.classList.add('invalid');
      return { valid: false, value: digitsOnly };
    }

    els.checksumStatus.textContent = 'EAN-13 requires 12 digits (auto-checksum) or 13 digits (verified checksum).';
    els.checksumStatus.classList.add('invalid');
    return { valid: false, value: digitsOnly };
  }

  /* --------------------------------------------------------------------------
   * 3. WCAG Contrast Ratio Check
   * ----------------------------------------------------------------------- */
  function hexToRgb(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return { r: 0, g: 0, b: 0 };
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function relativeLuminance({ r, g, b }) {
    const toLinear = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  }

  function checkContrast(fgHex, bgHex) {
    const l1 = relativeLuminance(hexToRgb(fgHex));
    const l2 = relativeLuminance(hexToRgb(bgHex));
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    const ratio = (lighter + 0.05) / (darker + 0.05);
    const isLowContrast = ratio < 3.0;
    els.contrastWarning.hidden = !isLowContrast;
  }

  /* --------------------------------------------------------------------------
   * 4. Live Preview Renderer
   * ----------------------------------------------------------------------- */
  function renderPreview() {
    const fg = els.fgColorInput.value;
    const bg = els.bgColorInput.value;
    const ecc = els.eccSelect.value;

    checkContrast(fg, bg);
    els.previewBox.style.backgroundColor = bg;

    if (activeTemplate === 'barcode') {
      const format = els.barcodeFormatSelect.value;
      const { valid, value } = resolveBarcodeInput(format, els.barcodeValueInput.value);
      currentBarcodeValue = value;

      if (!valid || !value) {
        els.barcodeSvg.innerHTML = '';
        els.encodedPreviewLabel.textContent = 'Enter a valid barcode number to render.';
        return;
      }

      try {
        if (typeof window.JsBarcode !== 'function') {
          throw new Error('JsBarcode not loaded');
        }
        window.JsBarcode(els.barcodeSvg, value, {
          format,
          lineColor: fg,
          background: bg,
          width: format === 'EAN13' ? 2 : 1.8,
          height: 90,
          displayValue: true,
          margin: 10
        });
        els.encodedPreviewLabel.textContent = `${format}: ${value}`;
      } catch (_) {
        els.barcodeSvg.innerHTML = '';
        els.encodedPreviewLabel.textContent = 'Unable to render barcode with current input.';
      }
      return;
    }

    const payload = buildQrPayload();
    els.encodedPreviewLabel.textContent = payload;

    qrInstance.update({
      data: payload,
      qrOptions: {
        errorCorrectionLevel: ecc
      },
      dotsOptions: {
        color: fg,
        type: 'square'
      },
      backgroundOptions: {
        color: bg
      },
      cornersSquareOptions: {
        color: fg,
        type: 'square'
      },
      cornersDotOptions: {
        color: fg,
        type: 'square'
      }
    });
  }

  // Bind live updates across all inputs
  const watchInputs = [
    els.urlInput,
    els.plainTextInput,
    els.upiIdInput,
    els.upiNameInput,
    els.upiAmountInput,
    els.wifiSsidInput,
    els.wifiPasswordInput,
    els.wifiSecurityInput,
    els.vcardNameInput,
    els.vcardPhoneInput,
    els.vcardEmailInput,
    els.vcardOrgInput,
    els.barcodeFormatSelect,
    els.barcodeValueInput,
    els.fgColorInput,
    els.bgColorInput,
    els.eccSelect
  ];

  watchInputs.forEach((input) => {
    input?.addEventListener('input', renderPreview);
    input?.addEventListener('change', renderPreview);
  });

  /* --------------------------------------------------------------------------
   * 5. Export Actions: Download PNG, Download SVG, Web Share Image
   * ----------------------------------------------------------------------- */
  function getSvgBlob() {
    if (activeTemplate === 'barcode') {
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(els.barcodeSvg);
      return new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    }
    return qrInstance.getRawData('svg');
  }

  async function getPngBlob() {
    if (activeTemplate === 'barcode') {
      const rect = els.barcodeSvg.getBoundingClientRect();
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(els.barcodeSvg);
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);

      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = els.barcodeCanvas;
          const scale = 2;
          const baseW = img.width || rect.width || 300;
          const baseH = img.height || rect.height || 130;
          canvas.width = Math.round(baseW * scale);
          canvas.height = Math.round(baseH * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('PNG export failed'));
          }, 'image/png');
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Image load failed'));
        };
        img.src = url;
      });
    }

    const raw = await qrInstance.getRawData('png');
    if (raw instanceof Blob) return raw;
    return new Blob([raw], { type: 'image/png' });
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  els.downloadPngBtn?.addEventListener('click', async () => {
    try {
      const blob = await getPngBlob();
      const baseName = activeTemplate === 'barcode' ? `barcode-${currentBarcodeValue || 'code'}` : `qr-${activeTemplate}`;
      triggerBlobDownload(blob, `${baseName}.png`);
    } catch (_) {
      els.encodedPreviewLabel.textContent = 'Could not generate PNG download.';
    }
  });

  els.downloadSvgBtn?.addEventListener('click', async () => {
    try {
      const raw = await getSvgBlob();
      const blob = raw instanceof Blob ? raw : new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
      const baseName = activeTemplate === 'barcode' ? `barcode-${currentBarcodeValue || 'code'}` : `qr-${activeTemplate}`;
      triggerBlobDownload(blob, `${baseName}.svg`);
    } catch (_) {
      els.encodedPreviewLabel.textContent = 'Could not generate SVG download.';
    }
  });

  els.shareImageBtn?.addEventListener('click', async () => {
    try {
      const pngBlob = await getPngBlob();
      const filename = activeTemplate === 'barcode' ? 'barcode.png' : 'qr-code.png';
      const file = new File([pngBlob], filename, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Generated Code',
          files: [file]
        });
      } else {
        triggerBlobDownload(pngBlob, filename);
      }
    } catch (_) {
      // User cancelled share or share API unavailable
    }
  });

  /* --------------------------------------------------------------------------
   * 6. PWA Install Prompt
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
      els.encodedPreviewLabel.textContent = 'Use your browser menu to install or add to home screen.';
    }
  });

  // Initial render
  setTemplate('url');
})();