<img src="icons/icon.svg" width="96" alt="">

# 健身紀錄

**重訓用的手機筆記本：照上次的菜單開始，做完一組打一個勾。**

不用再重複打字記動作、重量和次數。免費、免註冊、沒有廣告，用手機瀏覽器就能開。

### 👉 [打開健身紀錄](https://evanchuan.github.io/workout-app/)

| 選擇今天的課表 | 看整份清單 | 記錄每一組 |
|:---:|:---:|:---:|
| ![首頁，列出課表和最近紀錄](docs/images/home.png) | ![今日清單，每個動作顯示完成幾組](docs/images/list.png) | ![臥推紀錄，每組可打勾和修改重量次數](docs/images/record.png) |

## 可以做什麼

- **照上次再練一次**：任何一次紀錄都能直接當成今天的菜單，重量和次數都先填好，有變再改。
- **安排固定課表**：例如推日、拉日、腿日。也可以空白開始，到現場再決定。
- **隨時調整**：器材被占用或沒力了，可以換動作、改順序，已完成的組會保留。
- **自動計算組間休息**：打勾就開始計時，不用另外按碼表。
- **分得清楚**：暖身、正式、冷卻用不同顏色；單手動作可以左右分開記；公斤和磅都支援。
- **內建 600 多個動作**：每個都有中英文名稱，用中文、英文或「胸 啞鈴」都找得到，也可以新增自己的。
- **不認得動作也沒關係**：240 多個動作有示意圖，每個動作都能一鍵搜尋中英文教學影片。
- **記錄身體狀況**：精神、痠痛、睡眠、體重和身高。
- **資料帶得走**：全部紀錄可以匯出成 Excel。
- **沒網路也能用**：在手機上開過一次後，訊號不好的健身房也能記錄。

## 開始使用

**iPhone**：用 Safari 打開[這個網址](https://evanchuan.github.io/workout-app/)，按「分享」→「加入主畫面」。

**Android**：用 Chrome 打開，按右上角選單 →「加到主畫面」。

之後從主畫面的圖示打開，按「空白開始」就能記第一次訓練。

## 我的資料存在哪裡？

存在你自己的手機裡。這個網站不會收集你的訓練紀錄，作者也看不到。

因此**刪除 app 圖示、清除瀏覽器資料或換手機，紀錄就可能消失**。建議定期匯出 Excel 留存，或設定下面的自動備份。Excel 適合查看和保存，不能再匯回 app；需要還原的話請用自動備份。

## 自動備份（選用）

需要一個免費的 GitHub 帳號。紀錄會備份到只有你看得到的空間，換手機時可以還原。

1. [建立一個 repo](https://github.com/new)（存放檔案的空間），名稱填 `workout-data`，選 **Private**，並勾選加入 README。
2. [建立金鑰](https://github.com/settings/personal-access-tokens/new)：Repository access 選 **Only select repositories**，只勾 `workout-data`；Permissions 加入 **Contents**，設為 **Read and write**。
3. 從主畫面打開 app，到「設定」把 repo 改成「你的帳號/workout-data」，貼上金鑰，按「連接並備份」。

金鑰就像密碼，只會存在你的手機，請不要傳給別人。如果備份的 repo 是公開的，app 會拒絕備份。

## 常見問題

**可以自動計算次數嗎？** 不行，次數要自己記，但會先帶入上次的數字。

**可以連接 Apple Watch 或 Garmin 嗎？** 目前不行。

**遇到問題或有建議？** 歡迎到 [Issues](https://github.com/EvanChuan/workout-app/issues) 留言。那裡是公開的，請不要貼上金鑰或個人資料。

---

想了解程式怎麼運作，請看[開發說明](docs/DEVELOPMENT.md)和[規格](docs/SPEC.md)。動作資料改編自 [free-exercise-db](https://github.com/yuhonas/free-exercise-db)，示意圖改自 [Everkinetic](https://github.com/everkinetic/data)（[CC BY-SA 4.0](img/LICENSE.txt)），字型為 [LXGW WenKai TC](https://github.com/lxgw/LxgwWenkaiTC)。
