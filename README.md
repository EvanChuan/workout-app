# 健身紀錄

在手機上快速記錄重訓的網頁 app：照上次的菜單開始，做完打勾，自動計算組間休息，並備份到自己的私人 GitHub repo。

**目前進度**：資料邏輯與動作資料庫已完成並有測試；操作介面設計中，還不能在手機上使用。

## 架構

| 檔案 | 用途 |
|---|---|
| `js/store.js` | 介面唯一需要呼叫的入口：狀態、儲存、排程備份 |
| `js/workout.js` | 訓練流程：開始、預填、換動作、打勾、休息計時、結束、更新課表 |
| `js/catalog.js` | 動作搜尋、篩選、替代動作建議 |
| `js/core.js` | 資料格式、檔案路徑、衝突合併 |
| `js/sync.js` | GitHub 備份 |
| `js/csv.js` | CSV 匯入（例如 Motra 匯出檔） |
| `js/db.js` | 手機端儲存（IndexedDB） |
| `data/catalog.json` | 內建動作資料庫，由 `tools/build-catalog.mjs` 產生 |

沒有外部套件，也沒有打包步驟。規則細節見 [docs/SPEC.md](docs/SPEC.md)。

## 測試

需要 Node.js 22 以上：`npm test`

## 更新動作資料庫

中文名稱、別名、是否分左右寫在 `tools/zh.tsv`；資料庫沒有的動作加在 `tools/extra.json`。改完後執行：

```
git clone --depth 1 https://github.com/yuhonas/free-exercise-db /tmp/free-exercise-db
node tools/build-catalog.mjs /tmp/free-exercise-db/dist/exercises.json
```

動作資料改編自 [free-exercise-db](https://github.com/yuhonas/free-exercise-db)（Unlicense，公共領域）。該專案的圖片版權不明，因此沒有使用。

## 隱私

這個 repo 只放程式，不放任何訓練資料。訓練紀錄存在手機和你自己的私人 repo；程式會拒絕備份到公開的 repo。
