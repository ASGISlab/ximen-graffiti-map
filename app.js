const TYPE = { mural: "壁畫", graffiti: "塗鴉", installation: "裝置" };
const STORE = "graffiti-map-photos";
const $ = (id) => document.getElementById(id);
const load = async (path, fallback) => {
  const r = await fetch(path);
  if (r.ok) return r.json();
  if (fallback !== undefined) return fallback;
  throw new Error(`無法讀取 ${path}`);
};
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---- 資料：照片中繼資料 + 模型辨識結果 + 目視複核 ----
const [mapillary, detections, review, lane] = await Promise.all([
  load("data/mapillary.json", []), load("data/detections.json", { items: [] }),
  load("data/review.json", {}), load("data/lane.json"),
]);
const found = new Map(detections.items.map((d) => [d.id, d]));
const works = mapillary.flatMap((c) => {
  const d = found.get(c.id), r = review[c.id];
  if (r?.duplicate_of || !(d?.is_art || r?.is_art)) return [];
  return [{ ...c, type: r?.type ?? d.type, confidence: d?.is_art ? d.confidence : null,
    bearing: d?.yaw != null && c.compass != null ? Math.round((c.compass + d.yaw + 360) % 360) : null,
    status: r ? (r.is_art ? "verified" : "rejected") : "unreviewed",
    title: r?.title ?? c.title, note: r?.note ?? "" }];
});
let mine = JSON.parse(localStorage.getItem(STORE) ?? "[]");

// ---- 地圖 ----
const map = L.map("map").setView([25.0451, 121.5038], 18);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 21, maxNativeZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 貢獻者',
}).addTo(map);
L.polyline(lane.line, { color: "#e8b400", weight: 9, opacity: 0.65 }).addTo(map).bindTooltip(lane.name);
const group = L.markerClusterGroup({
  maxClusterRadius: 24, showCoverageOnHover: false,
  iconCreateFunction: (c) => L.divIcon({ className: "", iconSize: [30, 30],
    html: `<div class="group" style="width:30px;height:30px">${c.getChildCount()}</div>` }),
}).addTo(map);
const markers = new Map();
let center = null, circle = null, placing = null;

const STATUS = { verified: "目視複核：確認", rejected: "目視複核：非街頭藝術", unreviewed: "尚未複核", mine: "自行加入" };
// 網站用影像在 images/；本機尚未匯出時，退回由 server.py 查詢 Mapillary。
function photo(w, alt) {
  const img = el("img", { src: w.source ? `images/${w.id}.jpg` : w.image, alt, loading: "lazy" });
  if (w.source) img.addEventListener("error", () => { img.src = w.image; }, { once: true });
  return img;
}
function popup(w) {
  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener", textContent: text });
  const box = el("div", { className: "popup" }, photo(w, w.title),
    el("h3", { textContent: w.title }),
    el("p", {}, el("span", { className: `type ${w.type}`, textContent: TYPE[w.type] }),
      w.confidence == null ? (w.status === "mine" ? "" : "・模型漏判，複核補上") : `・模型信心 ${Math.round(w.confidence * 100)}%`, `・${STATUS[w.status]}`));
  if (w.note) box.append(el("p", { textContent: w.note }));
  box.append(el("p", { textContent: `${w.lat.toFixed(6)}, ${w.lon.toFixed(6)}${w.date ? `・${w.date} 拍攝` : ""}${w.bearing != null ? `・朝向 ${w.bearing}°` : ""}` }));
  box.append(el("p", {}, link(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${w.lat},${w.lon}`, "在 Google 街景開啟此位置")));
  if (w.source) {
    box.append(el("p", { className: "credit" }, `照片：${w.author || "作者未註明"}，`,
      w.license_url ? link(w.license_url, w.license) : w.license, "，", link(w.source, "Mapillary 原始影像"), "（經裁切）"));
  } else {
    const del = el("button", { type: "button", textContent: "刪除這筆" });
    del.onclick = () => { mine = mine.filter((m) => m.id !== w.id); save(); refresh(); };
    box.append(del);
  }
  return box;
}

// ---- 查詢 ----
function query() {
  const q = $("q").value.trim().toLowerCase(), year = $("year").value, source = $("source").value, radius = Number($("radius").value);
  const types = new Set([...document.querySelectorAll("[name=type]:checked")].map((n) => n.value));
  return [...mine, ...works].filter((w) =>
    types.has(w.type) && ($("unverified").checked || w.status !== "rejected") &&
    (!year || w.date?.startsWith(year)) && (!source || w.id.startsWith(source)) &&
    (!q || [w.title, w.note, w.description, w.author, TYPE[w.type]].join(" ").toLowerCase().includes(q)) &&
    (!radius || !center || map.distance(center, [w.lat, w.lon]) <= radius));
}
let results = [];
function refresh() {
  const radius = Number($("radius").value);
  $("hint").hidden = !radius || !!center;
  circle?.remove(); circle = null;
  if (radius && center) circle = L.circle(center, { radius, color: "#1d1d1b", weight: 2, fillOpacity: 0.06, interactive: false }).addTo(map);

  results = query();
  group.clearLayers(); markers.clear();
  for (const w of results) {
    const icon = L.divIcon({ className: "", iconSize: [18, 18], html: `<div class="pin ${w.type} ${w.status}"></div>` });
    const m = L.marker([w.lat, w.lon], { icon, title: w.title, alt: w.title }).bindPopup(() => popup(w), { minWidth: 270, maxWidth: 300 });
    markers.set(w.id, m); group.addLayer(m);
  }
  $("count").textContent = `${results.length} 筆結果`;
  $("list").replaceChildren(...(results.length ? results.map((w) => {
    const b = el("button", { type: "button" }, photo(w, ""),
      el("span", {}, el("b", { textContent: w.title }), el("span", { className: `type ${w.type}`, textContent: TYPE[w.type] }),
        el("small", { textContent: ` ${w.date ?? "日期不明"}` })));
    b.onclick = () => group.zoomToShowLayer(markers.get(w.id), () => markers.get(w.id).openPopup());
    return el("li", {}, b);
  }) : [el("li", { className: "empty", textContent: "沒有符合條件的作品，請放寬條件。" })]));
}
function years() {
  const keep = $("year").value;
  const all = [...new Set([...mine, ...works].filter((w) => $("unverified").checked || w.status !== "rejected").map((w) => w.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  $("year").replaceChildren(new Option("全部", ""), ...all.map((y) => new Option(y, y)));
  $("year").value = all.includes(keep) ? keep : "";
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(mine)); }
  catch { $("photoStatus").textContent = "瀏覽器儲存空間不足，重新整理後這筆照片會消失。"; }
  years();
}
$("unverified").addEventListener("input", years);
$("filters").addEventListener("input", refresh);
$("filters").addEventListener("submit", (e) => e.preventDefault());
map.on("click", (e) => {
  if (placing) { const done = placing; placing = null; return done(e.latlng); }
  if ($("radius").value) { center = e.latlng; refresh(); }
});

// ---- 匯出 ----
function download(name, type, text) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const FIELDS = ["id", "title", "type", "lat", "lon", "date", "bearing", "confidence", "status", "note", "author", "license", "source"];
$("csv").onclick = () => {
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+@\t]|^-\D/.test(s)) s = "'" + s; return `"${s.replaceAll('"', '""')}"`; };
  download("graffiti-street.csv", "text/csv", "\ufeff" + [FIELDS, ...results.map((w) => FIELDS.map((f) => w[f]))].map((r) => r.map(cell).join(",")).join("\r\n"));
};
$("geojson").onclick = () => download("graffiti-street.geojson", "application/geo+json", JSON.stringify({
  type: "FeatureCollection",
  features: results.map((w) => ({ type: "Feature", geometry: { type: "Point", coordinates: [w.lon, w.lat] },
    properties: Object.fromEntries(FIELDS.filter((f) => f !== "lat" && f !== "lon").map((f) => [f, w[f] ?? null])) })),
}, null, 1));

// ---- 自己的照片 ----
async function thumbnail(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
  const c = el("canvas", { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}
$("photo").onchange = async (e) => {
  const files = [...e.target.files], say = (t) => { $("photoStatus").textContent = t; };
  $("photo").disabled = true;
  try {
    say("載入辨識模型中（第一次約需下載 150 MB）…");
    const [{ recognize }, exifr] = await Promise.all([import("./recognizer.js"), import("https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.esm.mjs")]);
    const log = [];
    for (const file of files) {
      say(`辨識 ${file.name}…`);
      const image = await thumbnail(file), r = await recognize(image);
      if (!r.is_art) { log.push(`${file.name}：判定不是街頭藝術，未加入`); continue; }
      const meta = await exifr.parse(file, { gps: true }).catch(() => null);
      let lat = meta?.latitude, lon = meta?.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        say(`${file.name} 沒有 GPS 座標，請在地圖上點出拍攝位置。`);
        ({ lat, lng: lon } = await new Promise((done) => { placing = done; }));
      }
      const taken = meta?.DateTimeOriginal;
      mine.unshift({ id: `mine-${crypto.randomUUID()}`, title: file.name.replace(/\.[^.]+$/, ""), type: r.type, lat, lon,
        date: taken instanceof Date && !isNaN(taken) ? `${taken.getFullYear()}-${String(taken.getMonth() + 1).padStart(2, "0")}-${String(taken.getDate()).padStart(2, "0")}` : null,
        confidence: r.confidence, status: "mine", note: "", image });
      log.push(`${file.name}：已加入（${TYPE[r.type]}）`);
      save(); refresh();
    }
    say(log.join("；"));
  } catch (err) { say("處理失敗：" + err.message); }
  finally { $("photo").disabled = false; e.target.value = ""; }
};

$("noMapillary").hidden = mapillary.length > 0;
years();
refresh();
