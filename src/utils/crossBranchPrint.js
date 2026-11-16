import joahCompanyLogo from '../assets/joah-company-logo.png';

const PRINT_FONT_FAMILY = "'Phetsarath OT', 'Phetsarath_OT', 'Noto Sans Lao', 'Saysettha OT', sans-serif";

let cachedMonochromeLogoPromise = null;

const escapeHtml = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const formatDateTime = (value) => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Convert the company logo to high-contrast black & white PNG data URL once
 * so monochrome A4 printouts stay sharp even if browser skips CSS print filters.
 */
const getMonochromeLogoUrl = () => {
  if (cachedMonochromeLogoPromise) return cachedMonochromeLogoPromise;

  cachedMonochromeLogoPromise = new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 400;
          canvas.height = img.naturalHeight || img.height || 400;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(joahCompanyLogo);
            return;
          }
          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imageData.data;

          for (let i = 0; i < d.length; i += 4) {
            const alpha = d[i + 3];
            if (alpha < 15) continue;

            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const whiteDistance = 255 - Math.min(r, g, b);
            const ink = Math.max(0, Math.min(255, 255 - Math.round(whiteDistance * 1.18)));
            d[i] = ink;
            d[i + 1] = ink;
            d[i + 2] = ink;
          }

          ctx.putImageData(imageData, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(joahCompanyLogo);
        }
      };
      img.onerror = () => resolve(joahCompanyLogo);
      img.src = joahCompanyLogo;
    } catch {
      resolve(joahCompanyLogo);
    }
  });

  return cachedMonochromeLogoPromise;
};

/**
 * Format rack list consistently from store_requests item metadata or SVL lookup.
 */
export const formatRackListForPrint = (item) => {
  if (!item) return '-';
  if (Array.isArray(item.rack_details) && item.rack_details.length > 0) {
    return item.rack_details
      .map((r) => `${r.rack}${r.qty !== undefined ? ` (${r.qty})` : ''}`)
      .join(', ');
  }
  if (Array.isArray(item.sivilayWhLocations) && item.sivilayWhLocations.length > 0) {
    return item.sivilayWhLocations
      .map((r) => `${r.rack}${r.qty !== undefined ? ` (${r.qty})` : ''}`)
      .join(', ');
  }
  if (item.rackText) return String(item.rackText);
  if (item.rack_location && item.rack_location !== 'N/A' && item.rack_location !== '-') {
    return String(item.rack_location);
  }
  return '-';
};

const getItemStatusText = (item) => {
  if (!item) return '-';
  if (item.store_confirmed_at) return 'ຮັບເຂົ້າແລ້ວ';
  if (item.status === 'accepted' || item.status === 'approved') return 'ອະນຸມັດແລ້ວ';
  if (item.status === 'rejected') return 'ປະຕິເສດ';
  if (item.status === 'pending') return 'ລໍຖ້າດຳເນີນການ';
  return item.status || '-';
};

const deriveBatchStatusText = (items, explicitStatus) => {
  if (explicitStatus) return explicitStatus;
  if (!items || items.length === 0) return '-';
  const hasPending = items.some((i) => i.status === 'pending');
  if (hasPending) return 'ລໍຖ້າອະນຸມັດ';
  const allRejected = items.every((i) => i.status === 'rejected');
  if (allRejected) return 'ປະຕິເສດທັງໝົດ';
  const allConfirmed = items.every((i) => Boolean(i.store_confirmed_at));
  if (allConfirmed) return 'ປາຍທາງຮັບຄົບແລ້ວ';
  return 'ອະນຸມັດແລ້ວ (ລໍຖ້າປາຍທາງຮັບ)';
};

const buildA4PrintHtml = ({
  logoSrc,
  docTitle,
  docSubtitle,
  batchId,
  createdAt,
  printedAt,
  sourceBranch,
  targetBranch,
  isCrossBranch,
  requestBy,
  acceptedBy,
  requestNote,
  replyNote,
  statusText,
  printedBy,
  items,
}) => {
  const safeBatch = batchId && !String(batchId).startsWith('legacy') ? batchId : 'REQ-DOC';
  const totalQty = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  const rowsHtml = items
    .map((item, idx) => {
      const rackStr = formatRackListForPrint(item);
      const rowStatus = getItemStatusText(item);
      return `
        <tr>
          <td class="col-no center">${idx + 1}</td>
          <td class="col-barcode mono">${escapeHtml(item.barcode || '-')}</td>
          <td class="col-name">${escapeHtml(item.product_name || item.itemName || '-')}</td>
          <td class="col-rack mono">${escapeHtml(rackStr)}</td>
          <td class="col-qty center bold">${Number(item.qty || 0).toLocaleString()}</td>
          <td class="col-check center">&#9744; ______</td>
          <td class="col-status center">${escapeHtml(rowStatus)}</td>
        </tr>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="lo">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(`JOAH-${safeBatch}`)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 11mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: ${PRINT_FONT_FAMILY};
      font-size: 11px;
      line-height: 1.45;
    }

    .sheet {
      width: 100%;
      max-width: 190mm;
      margin: 0 auto;
    }

    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding-bottom: 8px;
      border-bottom: 2px solid #000000;
    }

    .brand-block {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .brand-logo {
      width: 68px;
      height: auto;
      max-height: 54px;
      object-fit: contain;
      filter: grayscale(100%) contrast(1.4);
      flex-shrink: 0;
    }

    .title-wrap h1 {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
      color: #000000;
      line-height: 1.25;
    }

    .title-wrap p {
      margin: 2px 0 0;
      font-size: 10px;
      color: #222222;
    }

    .doc-meta-box {
      border: 1.5px solid #000000;
      padding: 6px 10px;
      min-width: 195px;
      font-size: 10.5px;
      background: #ffffff;
    }

    .doc-meta-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 2px;
    }

    .doc-meta-row:last-child {
      margin-bottom: 0;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 8px;
    }

    .meta-card {
      border: 1px solid #000000;
      padding: 6px 9px;
      background: #fafafa;
    }

    .meta-card-title {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      border-bottom: 1px solid #999999;
      padding-bottom: 2px;
      margin-bottom: 4px;
      color: #000000;
    }

    .meta-line {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 10.5px;
      margin-bottom: 2px;
    }

    .meta-line:last-child {
      margin-bottom: 0;
    }

    .notes-box {
      border: 1px solid #000000;
      padding: 6px 9px;
      margin-top: 8px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .note-row {
      font-size: 10.5px;
      margin-bottom: 3px;
      word-break: break-word;
    }

    .note-row:last-child {
      margin-bottom: 0;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 9px;
      font-size: 10.5px;
    }

    thead {
      display: table-header-group;
    }

    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    th, td {
      border: 1px solid #000000;
      padding: 5px 6px;
      vertical-align: middle;
    }

    th {
      background: #eeeeee;
      font-weight: 700;
      text-align: center;
      font-size: 10px;
      color: #000000;
    }

    .col-no { width: 28px; }
    .col-barcode { width: 102px; word-break: break-all; }
    .col-name { word-break: break-word; }
    .col-rack { width: 110px; word-break: break-word; font-size: 9.5px; }
    .col-qty { width: 52px; font-size: 12px; }
    .col-check { width: 68px; white-space: nowrap; }
    .col-status { width: 72px; font-size: 9.5px; }

    .center { text-align: center; }
    .bold { font-weight: 700; }
    .mono { font-family: 'Courier New', Courier, monospace; font-weight: 700; }

    .summary-row td {
      background: #f3f3f3;
      font-weight: 800;
      font-size: 11px;
    }

    .signature-section {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-top: 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .sig-box {
      border: 1px solid #000000;
      padding: 8px 8px 6px;
      text-align: center;
      min-height: 76px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }

    .sig-title {
      font-size: 10px;
      font-weight: 700;
    }

    .sig-line {
      border-top: 1px dotted #000000;
      margin-top: 28px;
      padding-top: 3px;
      font-size: 9.5px;
      color: #222222;
    }

    .doc-footer {
      margin-top: 8px;
      padding-top: 4px;
      border-top: 1px dashed #888888;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #333333;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="doc-header">
      <div class="brand-block">
        <img class="brand-logo" src="${logoSrc}" alt="JOAH Company Logo" />
        <div class="title-wrap">
          <h1>${escapeHtml(docTitle)}</h1>
          <p>${escapeHtml(docSubtitle)}</p>
        </div>
      </div>

      <div class="doc-meta-box">
        <div class="doc-meta-row">
          <span class="bold">ເລກທີ (Doc):</span>
          <span class="mono">${escapeHtml(safeBatch)}</span>
        </div>
        <div class="doc-meta-row">
          <span class="bold">ວັນທີສ້າງ:</span>
          <span>${escapeHtml(formatDateTime(createdAt))}</span>
        </div>
        <div class="doc-meta-row">
          <span class="bold">ສະຖານະ:</span>
          <span class="bold">${escapeHtml(statusText)}</span>
        </div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-card">
        <div class="meta-card-title">${isCrossBranch ? 'ສາຂາຕົ້ນທາງ (ຜູ້ຈ່າຍສິນຄ້າ)' : 'ສາງຈ່າຍສິນຄ້າ'}</div>
        <div class="meta-line">
          <span>ສາຂາ / ສາງ:</span>
          <span class="bold">${escapeHtml(targetBranch || '-')}</span>
        </div>
        <div class="meta-line">
          <span>ຜູ້ຈັດ &amp; ອະນຸມັດ:</span>
          <span>${escapeHtml(acceptedBy || '..................................')}</span>
        </div>
      </div>

      <div class="meta-card">
        <div class="meta-card-title">${isCrossBranch ? 'ສາຂາປາຍທາງ (ຜູ້ຂໍເບີກ)' : 'ໜ້າຮ້ານຜູ້ຂໍເບີກ'}</div>
        <div class="meta-line">
          <span>ສາຂາ:</span>
          <span class="bold">${escapeHtml(sourceBranch || '-')}</span>
        </div>
        <div class="meta-line">
          <span>ຜູ້ຂໍເບີກ:</span>
          <span>${escapeHtml(requestBy || '-')}</span>
        </div>
      </div>
    </div>

    <div class="notes-box">
      <div class="note-row">
        <span class="bold">ຂໍ້ຄວາມຜູ້ຂໍ (${escapeHtml(sourceBranch || '-')}):</span>
        <span>${escapeHtml(requestNote || '-')}</span>
      </div>
      <div class="note-row">
        <span class="bold">ຂໍ້ຄວາມຕອບກັບ (${escapeHtml(targetBranch || '-')}):</span>
        <span>${escapeHtml(replyNote || '-')}</span>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="col-no">ລ/ດ</th>
          <th class="col-barcode">ບາໂຄ້ດ (Barcode)</th>
          <th class="col-name">ຊື່ສິນຄ້າ (Product Name)</th>
          <th class="col-rack">ໂລເຄຊັ້ນ (Rack)</th>
          <th class="col-qty">ຈຳນວນ</th>
          <th class="col-check">ກວດນັບຈິງ</th>
          <th class="col-status">ສະຖານະ</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="summary-row">
          <td colspan="4" class="center">ລວມທັງໝົດ (${items.length} ລາຍການ / SKU)</td>
          <td class="center">${totalQty.toLocaleString()}</td>
          <td colspan="2" class="center">ຊິ້ນ</td>
        </tr>
      </tbody>
    </table>

    <div class="signature-section">
      <div class="sig-box">
        <div class="sig-title">ຜູ້ຂໍເບີກ (${escapeHtml(sourceBranch || '-')})</div>
        <div class="sig-line">ລາຍເຊັນ / ວັນທີ: ____/____/______</div>
      </div>
      <div class="sig-box">
        <div class="sig-title">ຜູ້ຈັດສິນຄ້າ / ອະນຸມັດ (${escapeHtml(targetBranch || '-')})</div>
        <div class="sig-line">ລາຍເຊັນ / ວັນທີ: ____/____/______</div>
      </div>
      <div class="sig-box">
        <div class="sig-title">ຜູ້ຂົນສົ່ງ / ຜູ້ກວດຮັບປາຍທາງ</div>
        <div class="sig-line">ລາຍເຊັນ / ວັນທີ: ____/____/______</div>
      </div>
    </div>

    <div class="doc-footer">
      <span>JOAH! Warehouse Management System · A4 Black &amp; White Copy</span>
      <span>ພິມເມື່ອ: ${escapeHtml(formatDateTime(printedAt))}${printedBy ? ` · ໂດຍ: ${escapeHtml(printedBy)}` : ''}</span>
    </div>
  </div>
</body>
</html>`;
};

/**
 * Print an optional A4 monochrome requisition / transfer slip using Phetsarath OT.
 * Renders cleanly inside an isolated off-screen iframe so dark mode or modals never bleed in.
 */
export const printA4RequisitionDocument = async ({
  title,
  subtitle,
  batchId,
  createdAt,
  sourceBranch,
  targetBranch,
  isCrossBranch = true,
  requestBy,
  acceptedBy,
  requestNote,
  replyNote,
  statusLabel,
  items = [],
  printedBy,
}) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('ບໍ່ມີລາຍການສິນຄ້າສຳລັບພິມ');
  }

  const logoSrc = await getMonochromeLogoUrl();
  const docTitle = title || (isCrossBranch
    ? 'ໃບຂໍເບີກ ແລະ ສົ່ງມອບສິນຄ້າຂ້າມສາຂາ'
    : 'ໃບຂໍເບີກສິນຄ້າ (Store Requisition)');
  const docSubtitle = subtitle || (isCrossBranch
    ? `Cross-Branch Stock Requisition & Transfer Slip (${targetBranch || '-'} → ${sourceBranch || '-'})`
    : `Internal Store Requisition (${sourceBranch || '-'})`);

  const html = buildA4PrintHtml({
    logoSrc,
    docTitle,
    docSubtitle,
    batchId,
    createdAt,
    printedAt: new Date().toISOString(),
    sourceBranch,
    targetBranch,
    isCrossBranch,
    requestBy,
    acceptedBy,
    requestNote,
    replyNote,
    statusText: deriveBatchStatusText(items, statusLabel),
    printedBy,
    items,
  });

  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '210mm';
    iframe.style.height = '297mm';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      setTimeout(() => {
        try {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        } catch {
          // ignore cleanup failure
        }
      }, 300);
    };

    const triggerPrint = async () => {
      try {
        const win = iframe.contentWindow;
        const doc = iframe.contentDocument || win?.document;
        if (doc?.fonts?.ready) {
          await Promise.race([
            doc.fonts.ready,
            new Promise((r) => setTimeout(r, 800)),
          ]);
        }
        win?.focus();
        if (win) {
          win.onafterprint = cleanup;
          win.print();
        }
      } finally {
        setTimeout(cleanup, 60000);
        resolve(true);
      }
    };

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      cleanup();
      resolve(false);
      return;
    }

    iframe.onload = () => {
      setTimeout(triggerPrint, 60);
    };

    doc.open();
    doc.write(html);
    doc.close();
  });
};

