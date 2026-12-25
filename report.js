// PDF report for «Планировщик задач»: draws the report with jsPDF + AutoTable and downloads it directly,
// without the browser print dialog. Loaded on demand together with ./vendor/*. Text is vector and selectable.
(function () {
  "use strict";
  const C = {
    ink: [26, 28, 30], muted: [96, 100, 108], line: [214, 218, 224], head: [68, 71, 78], red: [198, 40, 40],
    card: [246, 248, 251], kinds: { active: [91, 143, 209], today: [240, 164, 0], late: [211, 47, 47], done: [76, 175, 80], failed: [138, 143, 150] },
  };
  const PT = 25.4 / 72; // mm per point
  let fontsB64 = null;

  async function b64(url) {
    const res = await fetch(url); if (!res.ok) throw new Error(url);
    const buf = await res.arrayBuffer();
    let s = ""; const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function fonts(doc) {
    if (!fontsB64) fontsB64 = await Promise.all([b64("./vendor/Roboto-Regular.ttf"), b64("./vendor/Roboto-Bold.ttf")]);
    doc.addFileToVFS("Roboto-Regular.ttf", fontsB64[0]); doc.addFont("Roboto-Regular.ttf", "Roboto", "normal");
    doc.addFileToVFS("Roboto-Bold.ttf", fontsB64[1]); doc.addFont("Roboto-Bold.ttf", "Roboto", "bold");
    doc.setFont("Roboto", "normal");
  }

  // Cells with several styled lines, wrapped here with the real fonts so the row height is exact:
  // { content, lines: [{ t, bold, color, size }] } — one entry per printed line.
  let wrapDoc = null;
  function multi(spec, width) {
    const lines = [];
    spec.forEach((l) => {
      wrapDoc.setFont("Roboto", l.bold ? "bold" : "normal"); wrapDoc.setFontSize(l.size || 8.5);
      wrapDoc.splitTextToSize(l.t, width).forEach((t) => lines.push(Object.assign({}, l, { t })));
    });
    wrapDoc.setFont("Roboto", "normal");
    return { content: lines.map((l) => l.t).join("\n"), lines };
  }
  function hooks(doc) {
    return {
      willDrawCell(d) {
        const raw = d.cell.raw;
        if (d.section === "body" && raw && raw.lines) { raw._keep = d.cell.text; d.cell.text = []; }
      },
      didDrawCell(d) {
        const raw = d.cell.raw, cell = d.cell;
        if (d.section === "body" && d.column.index === 0 && d.row.raw && d.row.raw._kind) {
          doc.setFillColor.apply(doc, C.kinds[d.row.raw._kind] || C.kinds.active);
          doc.rect(cell.x, cell.y + 0.6, 1.2, cell.height - 1.2, "F");
        }
        if (d.section !== "body" || !raw || !raw.lines) return;
        const fs = cell.styles.fontSize, pitch = fs * 1.15 * PT;
        let y = cell.y + cell.padding("top") + fs * PT * 0.85;
        raw.lines.forEach((l) => {
          doc.setFont("Roboto", l.bold ? "bold" : "normal"); doc.setFontSize(l.size || fs);
          doc.setTextColor.apply(doc, l.color || C.ink);
          const x = cell.styles.halign === "right" ? cell.x + cell.width - cell.padding("right") : cell.x + cell.padding("left");
          doc.text(l.t, x, y, { align: cell.styles.halign === "right" ? "right" : "left" }); y += pitch;
        });
        doc.setFont("Roboto", "normal"); doc.setTextColor.apply(doc, C.ink);
      },
    };
  }

  async function make(m) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    await fonts(doc);
    doc.setProperties({ title: m.fileName, subject: m.t.title, creator: "Планировщик задач" });
    // a character that the font does not have (an emoji, for example) prints as «□» instead of vanishing
    const has = doc.getFont("Roboto", "normal").metadata.cmap.unicode.codeMap;
    const seen = (s) => Array.from(String(s || "").replace(/[\uFE0E\uFE0F\u200D]/g, "")).map((ch) => (ch === "\n" || ch === "\t" || has[ch.codePointAt(0)] ? ch : "□")).join("");
    m.tasks.forEach((t) => { t.title = seen(t.title); t.note = seen(t.note); t.proj = seen(t.proj); });
    if (m.projects) m.projects.rows = m.projects.rows.map((r) => [seen(r[0])].concat(r.slice(1)));
    m.selLine = seen(m.selLine);
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), X = 14, CW = W - 2 * X;
    let y = 18;
    const text = (s, x, yy, size, bold, color, opt) => { doc.setFont("Roboto", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor.apply(doc, color || C.ink); doc.text(s, x, yy, opt || {}); };

    text(m.t.title, X, y, 18, true); y += 6;
    doc.setFontSize(8.5); doc.setFont("Roboto", "normal");
    [m.metaLine, m.selLine].forEach((s) => { doc.splitTextToSize(s, CW).forEach((ln) => { text(ln, X, y, 8.5, false, C.muted); y += 4; }); });

    // summary cards
    y += 4; text(m.t.sum, X, y, 11, true); y += 3;
    const cols = 4, gap = 3, cw = (CW - gap * (cols - 1)) / cols, ch = 14;
    m.cards.forEach(([v, l], i) => {
      const cx = X + (i % cols) * (cw + gap), cy = y + Math.floor(i / cols) * (ch + gap);
      doc.setDrawColor.apply(doc, C.line); doc.setFillColor.apply(doc, C.card); doc.setLineWidth(0.25);
      doc.roundedRect(cx, cy, cw, ch, 2, 2, "FD");
      text(String(v), cx + 3, cy + 6.5, 13, true); text(l, cx + 3, cy + 11.3, 8, false, C.muted);
    });
    y += Math.ceil(m.cards.length / cols) * (ch + gap) + 1;
    if (m.total) {
      doc.setFillColor(230, 233, 238); doc.roundedRect(X, y, CW, 2.2, 1.1, 1.1, "F");
      let bx = X; m.bar.forEach(([n, k]) => { if (!n) return; const bw = CW * n / m.total; doc.setFillColor.apply(doc, C.kinds[k]); doc.rect(bx, y, bw, 2.2, "F"); bx += bw; });
      y += 7;
    }

    const base = {
      theme: "plain", margin: { left: X, right: X, top: 16, bottom: 18 }, rowPageBreak: "avoid",
      styles: { font: "Roboto", fontSize: 8.5, textColor: C.ink, cellPadding: { top: 1.6, bottom: 1.6, left: 1.6, right: 1.6 }, lineColor: C.line, lineWidth: { bottom: 0.2 }, valign: "top" },
      headStyles: { fontStyle: "bold", textColor: C.head, fontSize: 8, lineColor: C.ink, lineWidth: { bottom: 0.4 } },
      ...hooks(doc),
    };

    if (m.projects) {
      text(m.t.byProj, X, y, 11, true); y += 1.5;
      doc.autoTable({ ...base, startY: y, head: [m.projects.head.map((h, i) => (i ? { content: h, styles: { halign: "right" } } : h))], body: m.projects.rows.map((r) => r.map((c, i) => (i === 4 && c !== "—" ? { content: c, styles: { textColor: C.red, fontStyle: "bold" } } : c))),
        columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } } });
      y = doc.lastAutoTable.finalY + 8;
    }

    if (y > H - 40) { doc.addPage(); y = 18; }
    text(m.t.tasks + " (" + m.tasks.length + ")", X, y, 11, true); y += 1.5;
    if (!m.tasks.length) { text(m.t.empty, X, y + 5, 9, false, C.muted); }
    else {
      wrapDoc = doc;
      const WD = { 0: 2.4, 1: 7, 3: 30, 4: 19, 5: 19, 6: 19, 7: 20, 8: 11 }, PAD = 3.2;
      const titleW = CW - Object.values(WD).reduce((a, b) => a + b, 0);
      const body = m.tasks.map((t) => {
        const row = [
          "", String(t.n),
          multi([{ t: t.title, bold: true }].concat(t.note ? [{ t: t.note, color: C.muted, size: 7.5 }] : []), titleW - PAD),
          t.proj,
          t.late ? multi([{ t: t.due }, { t: t.late, color: C.red, bold: true }], WD[4] - PAD) : t.due,
          t.prio, t.status,
          t.lateDone ? multi([{ t: t.doneOn }, { t: t.lateDone, color: C.red, bold: true }], WD[7] - PAD) : t.doneOn,
          t.hours,
        ];
        row._kind = t.kind; return row;
      });
      doc.autoTable({ ...base, startY: y, head: [[""].concat(m.t.col)], body,
        columnStyles: { 0: { cellWidth: 2.4, cellPadding: 0 }, 1: { cellWidth: 7, halign: "right" }, 2: { cellWidth: titleW, overflow: "visible" }, 3: { cellWidth: WD[3] }, 4: { cellWidth: WD[4], overflow: "visible" }, 5: { cellWidth: WD[5] }, 6: { cellWidth: WD[6] }, 7: { cellWidth: WD[7], overflow: "visible" }, 8: { cellWidth: WD[8], halign: "right" } },
        didParseCell(d) { if (d.section === "head" && (d.column.index === 1 || d.column.index === 8)) d.cell.styles.halign = "right"; } ,
        willDrawCell: base.willDrawCell, didDrawCell: base.didDrawCell });
      y = doc.lastAutoTable.finalY + 5;
      // legend
      if (y > H - 20) { doc.addPage(); y = 18; }
      let lx = X;
      m.legend.forEach(([k, label]) => {
        doc.setFillColor.apply(doc, C.kinds[k]); doc.roundedRect(lx, y - 2.3, 2.6, 2.6, 0.6, 0.6, "F");
        text(label, lx + 3.6, y, 7.5, false, C.muted); lx += 3.6 + doc.getTextWidth(label) + 5;
      });
    }
    if (m.offlineLine) { y += 6; text(m.offlineLine, X, Math.min(y, H - 14), 7.5, false, C.muted); }

    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor.apply(doc, C.line); doc.setLineWidth(0.2); doc.line(X, H - 11, W - X, H - 11);
      text(m.t.title + " · " + m.stamp, X, H - 7, 7.5, false, C.muted);
      text(i + " / " + n, W - X, H - 7, 7.5, false, C.muted, { align: "right" });
    }
    return doc;
  }

  window.PlannerReport = { make };
})();
