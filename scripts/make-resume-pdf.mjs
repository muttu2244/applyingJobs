// Generate a simple multi-page PDF from resume_extracted.txt using built-in Helvetica.
// Run: bun scripts/make-resume-pdf.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const raw = readFileSync('resume_extracted.txt', 'utf8');

const sanitized = raw
  .replace(/■/g, '-')
  .replace(/—/g, '-')
  .replace(/–/g, '-')
  .replace(/•/g, '*')
  .replace(/[^\x20-\x7E\n\r\t]/g, '');

// Wrap long lines
function wrap(text, max) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.length <= max) { out.push(line); continue; }
    let cur = '';
    for (const word of line.split(/(\s+)/)) {
      if (cur.length + word.length > max && cur.trim()) { out.push(cur.trimEnd()); cur = word; }
      else cur += word;
    }
    if (cur.trim()) out.push(cur.trimEnd());
  }
  return out;
}

const lines = wrap(sanitized, 96);

// Escape PDF text
function esc(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

const PAGE_LINES = 46;
const pages = [];
for (let i = 0; i < lines.length; i += PAGE_LINES) {
  pages.push(lines.slice(i, i + PAGE_LINES));
}

// Build PDF
const objects = [];
function addObj(body) { objects.push(body); return objects.length; }

const catalogIdx = addObj('<< /Type /Catalog /Pages 2 0 R >>'); // placeholder, fix later
// We'll rebuild properly:
objects.length = 0;

// 1: Catalog (pages = 2)
// 2: Pages
// 3..: Page objects
// last: Font

const fontIdx = 3 + pages.length + 1; // font object index (1-based): pages(2) + pages*page + font
// Let's just build sequentially.

const objs = [];
function push(s) { objs.push(s); }

// Catalog
push('<< /Type /Catalog /Pages 2 0 R >>'); // obj 1
// Pages (kids filled after)
push(null); // obj 2 placeholder

const pageObjIndices = [];
let contentIdx = 3;
for (let pi = 0; pi < pages.length; pi++) {
  pageObjIndices.push(contentIdx);
  contentIdx++;
}
const fontObjIdx = contentIdx; // font
contentIdx++;
// content streams: after font
const contentObjIndices = [];
for (let pi = 0; pi < pages.length; pi++) {
  contentObjIndices.push(contentIdx);
  contentIdx++;
}

// Now fill Pages object (obj 2)
const kids = pageObjIndices.map((i) => `${i} 0 R`).join(' ');
objs[1] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;

// Page objects
for (let pi = 0; pi < pages.length; pi++) {
  const pidx = pageObjIndices[pi];
  const cidx = contentObjIndices[pi];
  objs[pidx - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjIdx} 0 R >> >> /Contents ${cidx} 0 R >>`;
}

// Font object
objs[fontObjIdx - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

// Content streams
for (let pi = 0; pi < pages.length; pi++) {
  const cidx = contentObjIndices[pi];
  const pageLines = pages[pi];
  let stream = 'BT\n/F1 10 Tf\n14 TL\n50 760 Td\n';
  for (const ln of pageLines) {
    stream += `(${esc(ln)}) Tj\nT*\n`;
  }
  stream += 'ET\n';
  objs[cidx - 1] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
}

// Assemble with xref
let pdf = '%PDF-1.4\n';
const offsets = [0];
for (let i = 0; i < objs.length; i++) {
  offsets.push(pdf.length);
  pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
}
const xrefPos = pdf.length;
pdf += `xref\n0 ${objs.length + 1}\n`;
pdf += '0000000000 65535 f \n';
for (let i = 1; i <= objs.length; i++) {
  pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\n`;
pdf += `startxref\n${xrefPos}\n%%EOF\n`;

writeFileSync('resume.pdf', pdf, 'binary');
console.log('Wrote resume.pdf with', pages.length, 'pages,', lines.length, 'lines');
