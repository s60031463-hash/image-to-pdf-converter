const $ = (id) => document.getElementById(id);
const drop = $('drop'), input = $('file'), preview = $('preview'),
      download = $('download'), status = $('status');
let latest = 0; // ignores older conversions that finish late
let pdfUrl;

document.addEventListener('paste', (e) => {
  const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
  if (item) convert(item.getAsFile());
  else showError('The clipboard has no image. Copy an image, then paste again.');
});
input.addEventListener('change', () => {
  if (input.files[0]) convert(input.files[0]);
  input.value = '';
});
['dragover', 'drop'].forEach((type) => window.addEventListener(type, (e) => e.preventDefault()));
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  drop.classList.remove('over');
  if (e.dataTransfer.files[0]) convert(e.dataTransfer.files[0]);
});

function showError(message) {
  latest++;
  preview.hidden = download.hidden = true;
  status.hidden = false;
  status.textContent = message;
}

async function convert(file) {
  const job = ++latest;
  const source = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = source;
    await img.decode();

    // Very large images are scaled down to stay within browser canvas limits.
    const w = img.naturalWidth || 1000, h = img.naturalHeight || 1000;
    const scale = Math.min(1, 4096 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent areas become white
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    if (job !== latest) return;

    URL.revokeObjectURL(pdfUrl);
    pdfUrl = URL.createObjectURL(buildPdf(jpeg, canvas.width, canvas.height));
    preview.src = canvas.toDataURL('image/jpeg', 0.8);
    download.href = pdfUrl;
    download.download = (file.name || 'image').replace(/\.[^.]+$/, '') + '.pdf';
    preview.hidden = download.hidden = false;
    status.hidden = true;
  } catch {
    if (job === latest) showError('This browser can’t open that file. Try a PNG or JPG.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

// Writes a one-page PDF, sized to the image, with the JPEG embedded in it.
function buildPdf(jpeg, width, height) {
  const w = width * 0.75, h = height * 0.75; // pixels to points at 96 DPI
  const enc = new TextEncoder();
  const parts = [], offsets = [];
  let length = 0;
  const add = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (body) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n`);
    body();
    add('\nendobj\n');
  };
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;

  add('%PDF-1.4\n');
  obj(() => add('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(() => add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(() => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
  obj(() => {
    add(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    add(jpeg);
    add('\nendstream');
  });
  obj(() => add(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));

  const xref = length;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((o) => add(`${String(o).padStart(10, '0')} 00000 n \n`));
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
