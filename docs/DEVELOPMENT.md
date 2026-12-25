# 開發說明

## 架構

| 檔案 | 用途 |
|---|---|
| `js/app.js` | 所有畫面與點按 |
| `js/dom.js` | 畫面更新、拖曳排序 |
| `app.css` | 訓練手帳風格：部位用色籤，組別用螢光筆 |
| `sw.js` | 離線使用 |
| `demo/` | 試用版的示範資料，正式版不會載入 |
| `js/store.js` | 介面唯一需要呼叫的入口：狀態、儲存、排程備份 |
| `js/workout.js` | 訓練流程：開始、預填、換動作、打勾、休息計時、結束、更新課表 |
| `js/catalog.js` | 動作搜尋、篩選、替代動作建議 |
| `js/core.js` | 資料格式、檔案路徑、衝突合併 |
| `js/sync.js` | GitHub 備份 |
| `js/csv.js` | CSV 匯入（例如 Motra 匯出檔） |
| `js/xlsx.js` | 匯出 Excel |
| `js/db.js` | 手機端儲存（IndexedDB） |
| `data/catalog.json` | 內建動作資料庫，由 `tools/build-catalog.mjs` 產生 |

沒有外部套件，也沒有打包步驟。規則細節見 [SPEC.md](SPEC.md)。

## 測試

需要 Node.js 22 以上：`npm test`

瀏覽器端對端測試另外需要 Playwright：`npm run test:e2e`

## 更新動作資料庫

中文名稱、別名、是否分左右寫在 `tools/zh.tsv`；資料庫沒有的動作加在 `tools/extra.json`。改完後執行：

```
git clone --depth 1 https://github.com/yuhonas/free-exercise-db /tmp/free-exercise-db
node tools/build-catalog.mjs /tmp/free-exercise-db/dist/exercises.json
```

動作資料改編自 [free-exercise-db](https://github.com/yuhonas/free-exercise-db)（Unlicense，公共領域）。該專案的圖片版權不明，因此沒有使用。

手寫感字型是 [LXGW WenKai TC](https://github.com/lxgw/LxgwWenkaiTC)，授權見 `fonts/OFL.txt`。
