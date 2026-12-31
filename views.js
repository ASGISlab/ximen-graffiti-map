// 把照片切成適合辨識的視角：一般照片取整張與局部，環景照片投影成四個方向的平面影像。

export async function loadImage(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`影像讀取失敗（${r.status}）`);
  return createImageBitmap(await r.blob());
}

function canvasOf(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.round(w); c.height = Math.round(h);
  return c;
}

function crop(img, x, y, w, h, max = 448) {
  const k = Math.min(1, max / Math.max(w, h)), c = canvasOf(w * k, h * k);
  c.getContext("2d").drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

// 等距圓柱環景 → 指定水平方向的平面視角。yaw 0 是環景影像的中央。
export function panoView(img, yaw, { fov = 90, pitch = 5, size = 448 } = {}) {
  const src = canvasOf(img.width, img.height), sctx = src.getContext("2d", { willReadFrequently: true });
  sctx.drawImage(img, 0, 0);
  const from = new Uint32Array(sctx.getImageData(0, 0, src.width, src.height).data.buffer);
  const out = canvasOf(size, size), octx = out.getContext("2d"), data = octx.createImageData(size, size);
  const to = new Uint32Array(data.data.buffer);
  const rad = Math.PI / 180, f = size / 2 / Math.tan((fov / 2) * rad);
  const sp = Math.sin(pitch * rad), cp = Math.cos(pitch * rad);
  for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) {
    const x = u + 0.5 - size / 2, up = size / 2 - v - 0.5;
    const y = up * cp + f * sp, z = f * cp - up * sp;
    const lon = Math.atan2(x, z) + yaw * rad, lat = Math.atan2(y, Math.hypot(x, z));
    const px = Math.floor((((lon / (2 * Math.PI) + 0.5) % 1) + 1) % 1 * src.width);
    const py = Math.min(src.height - 1, Math.floor((0.5 - lat / Math.PI) * src.height));
    to[v * size + u] = from[py * src.width + px];
  }
  octx.putImageData(data, 0, 0);
  return out;
}

export function viewsOf(img, isPano) {
  if (isPano) return [0, 90, 180, 270].map((yaw) => ({ yaw, canvas: panoView(img, yaw) }));
  const { width: w, height: h } = img, s = Math.min(w, h) * 0.6, y = h - s;
  return [
    { part: "full", canvas: crop(img, 0, 0, w, h) },
    { part: "left", canvas: crop(img, 0, y, s, s) },
    { part: "center", canvas: crop(img, (w - s) / 2, y, s, s) },
    { part: "right", canvas: crop(img, w - s, y, s, s) },
  ];
}
