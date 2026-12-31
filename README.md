# 西門町塗鴉街電子地圖

從街景影像自動辨識武昌街二段120巷的壁畫與塗鴉，結合座標，提供地圖查詢。

網站是純靜態網頁，可直接放在 GitHub Pages，不需要 token。以下步驟只有在重新抓取或辨識影像時才需要，使用 Python 3.9 以上，不必安裝其他套件。

## 更新資料

1. 啟動：`python server.py`，再開啟 <http://localhost:8765>。
2. 設定 Mapillary：
   1. 登入 Mapillary，在 <https://www.mapillary.com/dashboard/developers> 註冊應用程式，取得 client token。
   2. 把 `config.example.json` 複製成 `config.local.json`，填入 `mapillary_token`。這個檔案已列入 `.gitignore`，請勿上傳。
   3. 執行 `python fetch_mapillary.py`，取得巷道 40 公尺內的影像清單。
   4. 開啟 <http://localhost:8765/recognize.html>，按「開始辨識」。
   5. 完成後按「匯出網站用影像」，更新 `images/`。

## 運作方式

| 步驟 | 檔案 | 說明 |
|---|---|---|
| 取得影像 | `fetch_mapillary.py` | 以官方 API 取得影像編號、座標、日期、方位，不存影像 |
| 切視角 | `views.js` | 360° 環景投影成四個方向；一般照片取整張與三個局部 |
| 辨識 | `recognizer.js` | CLIP 零樣本分類，在瀏覽器執行 |
| 複核 | `data/review.json` | 修正類型、標題，或以 `"is_art": false` 排除誤判 |
| 匯出影像 | `images/` | 依最佳視角裁切的小圖，供網站顯示 |
| 查詢 | `index.html`、`app.js` | 關鍵字、類型、來源、年份、範圍查詢；匯出 CSV、GeoJSON |

`data/lane.json` 是武昌街二段120巷的線形，取自 OpenStreetMap（way 281122494）。

## 限制

- 座標是拍攝位置，不是牆面位置。Mapillary 結果另附朝向，可推估作品在哪一側。
- 同一件作品可能被多張街景拍到，會出現多筆。
- 塗鴉常被覆蓋，請留意拍攝日期。
- 模型會誤判，未複核的結果會標示「尚未複核」。

## 為什麼不用 Google 街景

Google 的 [Geo Guidelines](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) 禁止用程式分析街景影像或從中建立資料，學術與非營利專案也適用；[Maps Platform 條款](https://cloud.google.com/maps-platform/terms) 3.2.3 對付費 API 有同樣限制。地圖只提供連結，在新分頁開啟該位置的 Google 街景。

## 授權

`images/` 內的影像來自 Mapillary 貢獻者，經裁切、縮小，環景影像另經投影轉換，採 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 授權；各張的拍攝者與原始連結列在 `data/mapillary.json`。Mapillary 標誌為其所有者的商標。底圖 © OpenStreetMap 貢獻者。
