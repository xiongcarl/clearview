# 淨頁 Clearview 5.7.0

2026-12-27

## 改了什麼 · What changed
- **第一次造訪的誤藏**：清單對某些網站關閉「通用元素隱藏」，5.6.6 要造訪過一次才學會，第一次仍會套用。現在 1,461 個網站在安裝時就排除；只有 `site.*` 這類要看到實際網址才知道的規則仍靠學習。
- **設定覆蓋**：設定頁開著時，用彈出視窗或右鍵改的設定會在設定頁儲存時被蓋掉。現在以開啟時的內容為基準做三方合併。匯入備份仍是整份取代。
- **復原隱藏**：彈出視窗可復原此網站上一個手動隱藏的元素。
- **選取元素**：內容腳本不在頁面上時（例如剛更新擴充功能）會先補上再啟動。
- **網頁資料規則**：支援 uBlock Origin 的 json-edit、fetch／xhr 回應編輯、jsonl 與 prevent-dom-bypass，共 116 條；JSONPath 實作取自 uBlock Origin（GPL-3.0-or-later）。
- **部分適用的規則**：同一條規則混有無法支援的網站寫法時，保留可支援的網站，不再整條丟掉。
- **過濾清單**：更新到 2026-12-27。
- Generic hiding is off from the first visit on the 1,461 sites whose lists ask for it (it used to take one visit to learn). Settings are merged three ways instead of overwritten. The popup can undo the last hidden element. The picker injects its content script when missing. 116 page-data rules are supported. Rules that mix supported and unsupported site forms keep the supported ones.

## 量測 · Measurements
- 第一次造訪抽測 21 個網站：5.7.0 修正前 20 個誤藏測試元素，修正後 0 個。名單與引擎比對 5,758 組一致。
- 設定同步 12 項：5.6.6 失敗 9 項，5.7.0 全過。
- 本機小頁面 DOM-interactive 中位數（140 次）：不裝 3.0 ms，5.6.6 與 5.7.0 都是 5.4 ms。
- 14 個真實網站比對不裝／5.6.6／5.7.0：沒有看到 5.7.0 新增的版面損壞。nytimes、yelp 在測試瀏覽器中三種情況都是空白，不算數。
- superadblocktest.com 88%（441／482），adblock-tester.com 96，adblock.turtlecute.org 130／130。
- 逐站引擎與完整比對 26,931 組一致。

## 限制 · Limits
- Facebook、HK01、愛奇藝與手機版 YouTube 的新規則以模擬資料測試，沒有在登入後的真實網站驗證。
- 仍有 267 條腳本規則無法轉換。
- The new page-data rules were tested with simulated data, not on logged-in sites. 267 scriptlet rules still cannot be converted.
