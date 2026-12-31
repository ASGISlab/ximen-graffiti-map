"""用官方 API 取得塗鴉街沿線的 Mapillary 影像清單（只存中繼資料，不存影像）。

先在 config.local.json 填入 mapillary_token，再執行：python fetch_mapillary.py
輸出：data/mapillary.json
"""
import json
import math
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).parent
CONFIG = ROOT / "config.local.json"
MAX_DISTANCE = 40  # 只保留離巷道中心線 40 公尺內的影像
FIELDS = "id,geometry,computed_geometry,captured_at,compass_angle,computed_compass_angle,is_pano,creator"
TAIPEI = timezone(timedelta(hours=8))


def token():
    try:
        value = json.loads(CONFIG.read_text(encoding="utf-8-sig")).get("mapillary_token", "").strip()
    except FileNotFoundError:
        value = ""
    if not value:
        raise RuntimeError("尚未設定 Mapillary token，請填入 config.local.json 的 mapillary_token。")
    return value


def api(path, **params):
    req = urllib.request.Request(
        f"https://graph.mapillary.com/{path}?{urllib.parse.urlencode(params)}",
        headers={"Authorization": f"OAuth {token()}", "User-Agent": "street-art-map/0.1"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.load(r)


def distance_to_line(lat, lon, line):
    """點到折線的最短距離（公尺，小範圍平面近似）。"""
    kx, ky = 111320 * math.cos(math.radians(lat)), 110574
    pts = [((b - lon) * kx, (a - lat) * ky) for a, b in line]
    best = math.inf
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        dx, dy = x2 - x1, y2 - y1
        t = max(0, min(1, -(x1 * dx + y1 * dy) / ((dx * dx + dy * dy) or 1)))
        best = min(best, math.hypot(x1 + t * dx, y1 + t * dy))
    return best


def to_row(img, line):
    point = img.get("computed_geometry") or img.get("geometry")
    if not point:
        return None
    lon, lat = point["coordinates"]
    if distance_to_line(lat, lon, line) > MAX_DISTANCE:
        return None
    angle = img.get("computed_compass_angle", img.get("compass_angle"))
    taken = img.get("captured_at")
    date = datetime.fromtimestamp(taken / 1000, TAIPEI).strftime("%Y-%m-%d") if taken else None
    return dict(
        id=f"mapillary-{img['id']}", title=f"Mapillary 街景 {date or ''}".strip(), lat=lat, lon=lon, date=date,
        description="", author=(img.get("creator") or {}).get("username", ""),
        license="CC BY-SA 4.0", license_url="https://creativecommons.org/licenses/by-sa/4.0/",
        image=f"/mapillary/{img['id']}", source=f"https://www.mapillary.com/app/?pKey={img['id']}",
        is_pano=bool(img.get("is_pano")), compass=angle)


def main():
    line = json.loads((ROOT / "data" / "lane.json").read_text(encoding="utf-8"))["line"]
    pad = (MAX_DISTANCE + 10) / 100000
    lats, lons = [p[0] for p in line], [p[1] for p in line]
    bbox = f"{min(lons) - pad},{min(lats) - pad},{max(lons) + pad},{max(lats) + pad}"
    images = api("images", bbox=bbox, fields=FIELDS, limit=2000)["data"]
    rows = sorted(filter(None, (to_row(i, line) for i in images)), key=lambda r: r["id"])
    (ROOT / "data" / "mapillary.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"範圍內 {len(images)} 張，巷道 {MAX_DISTANCE} 公尺內 {len(rows)} 張，其中環景 {sum(r['is_pano'] for r in rows)} 張")
    print("下一步：開啟 http://localhost:8765/recognize.html 執行辨識")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        main()
    except RuntimeError as e:
        sys.exit(str(e))
    except urllib.error.HTTPError as e:
        sys.exit(f"Mapillary API 回應 {e.code}：{e.read(400).decode('utf-8', 'replace')}")
