# 用戶指南 User Guide

[繁體中文](#繁體中文) · [简体中文](#简体中文) · [English](#english)

---

# 繁體中文

## 首次設定

1. 用瀏覽器開啟程式。首次開啟需要網絡載入程式檔案，之後可離線使用（PWA）。
2. 跟住引導揀語言（繁體中文預設／简体中文／English）、填機構名稱。
3. 揀模式：唔肯定就用**一般模式**，之後隨時切換，資料唔會唔見。
4. 建議先載入**示範資料**試玩：開活動、點名、睇排班，熟悉後喺設定一鍵清除示範資料，再正式輸入真資料。
5. 手機／平板：瀏覽器選單揀「加入主畫面」，之後當 App 咁開。

## 一般模式三步

一般模式為接待同工同長者義工而設，大字大掣：

1. **揀活動** — 首頁揀今日嘅活動（例如主日崇拜、團契）。
2. **點名／報名** — 撳人名旁邊嘅大掣完成點名；新朋友撳「即場報名」填最少資料。
3. **完成** — 睇到出席人數，撳完成返首頁。

唔使記複雜操作；撳錯可以取消，唔會扣分、唔會唔見資料。

## 進階模式功能

俾教會幹事同管理員：

- **活動管理**：建立／編輯活動、名額上限、候補名單、活動分類
- **報名管理**：查看名單、匯出 CSV、處理候補遞補
- **奉獻紀錄**：記錄日期、類別、金額；彙總報表匯出（只紀錄，唔經手付款，唔代替會計）
- **義工排班**：崗位同班次設定、人員安排、排班表匯出
- **通告**：撰寫通告、用範本、一鍵複製貼去 WhatsApp；可選 AI 潤飾（見 AI-AGENTS.md）
- **設定**：機構資料、語言、字體大小、高對比、減少動畫、PIN、備份／還原、AI Key（最多 5 個）

## 報表生成中心（進階模式）

撳「報表」入報表生成中心，唔使再用 Excel 逐格計：

1. **填機構名稱**：會印喺報表抬頭，存喺本機設定。
2. **揀日期範圍**：本週／本月／本季／本年一撳即得，或者自訂開始同完結日期。
3. **揀報表類型**（六類）：
   - **綜合摘要**：月報／年報用——活動數、參加人次、出席率、新會員、義工時數、奉獻總額按基金
   - **活動報名與出席**：逐活動報名／候補／出席／遲到／缺席／出席率
   - **會員報表**：總數、按分組／標籤、新增、聯絡同意統計（預設唔列聯絡資料）
   - **奉獻報表**：按基金／方式／月份彙總、筆數、雙人核對未完成數（預設匿名彙總，唔列姓名）
   - **義工報表**：總時數、班次、空缺、逐人時數
   - **通告紀錄**：已發送／草稿、按對象分組
4. **睇預覽**：摘要卡＋圖表＋表格即時更新。
5. **輸出三選一**：匯出 CSV（Excel 開到）、列印／存 PDF（版面乾淨連抬頭日期範圍）、一鍵複製文字摘要（貼去董事會／同工會／WhatsApp，唔會自動對外發送）。

私隱：報表全部喺本機生成，唔上傳。奉獻明細連姓名、會員聯絡資料要自己勾選先會列出，匯出／列印／複製前會再提示確認；含金額嘅報表喺進階模式先睇到，開咗 PIN 敏感頁保護時要解鎖先入到。

## v1.2.0 新功能

- **備份提醒**：今日頁同設定頁會顯示上次備份幾多日前，逾期（預設 14 日，可改）會提示；匯出備份後自動記錄。
- **匯入唔怕覆蓋**：匯入備份前會預覽新增／缺少／唔同嘅紀錄數，你揀取代、合併（衝突保留現有或用匯入版）或唔匯入，唔會靜默覆蓋。
- **資料完整性檢查**：設定頁撳「檢查資料」，會列出孤兒報名、重複會員、兒童欠接送資料等問題；「一鍵安全修復」只做唔刪紀錄嘅修復（去重排班、補會員編號）。
- **兒童接送核對**：會員資料填授權接送人同接送碼（可選）；點名頁有接送清單，核對後記錄接送人，未核對會警告，可列印。清單只輔助記錄，唔代替機構人手核對程序。
- **條碼點名**：會員名冊撳「顯示條碼」出 Code 39 條碼（唔係 QR 碼）；點名頁撳「相機掃描點名」（瀏覽器支援 BarcodeDetector 先用到，影像唔上傳），唔支援就手動輸入編號。
- **義工換班**：排班撳「申請換班」揀接替義工，對方接受前會再檢查時間衝突；換班紀錄同提醒訊息複製齊全。
- **家庭／小組**：會員可填家庭單位；報表會員頁有按家庭彙總，活動報表有小組同家庭出席彙總。
- **通告範本庫**：崇拜／活動／義工／奉獻感謝／惡劣天氣範本，揀活動自動代入名稱、日期、時間、地點。

## 備份同還原（好重要）

資料只存喺你部裝置，**唔備份就冇得救**：

1. 定期（建議每星期同大型活動後）去設定撳「匯出備份」。
2. 備份檔案含會員同奉獻資料，當敏感文件保管；建議加密後先存去雲端或傳俾同事，密碼另行交接。
3. 匯出自動剔除 AI Key，換裝置要重新輸入 Key。
4. 還原：新裝置開啟程式，設定入面揀「匯入備份」，揀檔案確認。匯入會覆蓋現有資料，先備份再匯入。
5. 多部裝置交接靠匯出／匯入，唔好兩部機同時改同一份資料，會有版本衝突。

## PIN 鎖

- 設定入面可開 PIN，開程式要入 PIN 先睇到資料。
- PIN 只係基本保護，唔係帳號權限；裝置本身都要有鎖屏密碼。
- 唔記得 PIN 可能要清除資料重來——所以備份好重要。共用裝置建議只用一般模式。

## 無障礙

- **字體三檔**：標準／大／特大，設定即時生效。
- **高對比**：黑白強對比，適合弱視同戶外強光。
- **減少動畫**：關閉過場動畫，適合 SEN 同易暈嘅用家。
- **朗讀**：支援瀏覽器朗讀／螢幕閱讀器標籤；鍵盤可操作主要功能。
- **深色模式**：跟系統設定，夜晚唔刺眼。

## 三語操作

- 設定或頂部語言掣即時切換繁體／简体／English，程式記住選擇。
- 通告內容唔會自動翻譯；需要三語通告可用 AI 潤飾翻譯初稿，人手核對先發。

## 常見問題

- **資料唔見咗？** 清除瀏覽器資料會刪走本機紀錄。用備份還原；以後定期備份。
- **點解冇網上奉獻？** 本程式只做紀錄唔經手付款，減低合規風險；付款用機構原有渠道，之後喺程式記錄。
- **點解唔自動推送通告？** v1.0.0 未有推送；通告複製去 WhatsApp 發放，貼合香港習慣。
- **兒童活動點用？** 只記錄必要資料，通告唔好公開兒童全名聯絡；接送要人手核對，唔好單靠點名。

---

# 简体中文

## 首次设定

1. 用浏览器开启程序。首次开启需要网络载入程序档案，之后可离线使用（PWA）。
2. 跟着引导选语言（繁体中文预设／简体中文／English）、填机构名称。
3. 选模式：不肯定就用**一般模式**，之后随时切换，资料不会不见。
4. 建议先载入**示范资料**试玩：开活动、点名、看排班，熟悉后在设定一键清除示范资料，再正式输入真资料。
5. 手机／平板：浏览器选单选「加入主画面」，之后当 App 用。

## 一般模式三步

一般模式为接待同工和长者义工而设，大字大按钮：

1. **选活动** — 首页选今天的活动（例如主日崇拜、团契）。
2. **点名／报名** — 按人名旁边的大按钮完成点名；新朋友按「现场报名」填最少资料。
3. **完成** — 看到出席人数，按完成回首页。

不用记复杂操作；按错可以取消，不会扣分、不会不见资料。

## 进阶模式功能

给教会干事和管理员：

- **活动管理**：建立／编辑活动、名额上限、候补名单、活动分类
- **报名管理**：查看名单、汇出 CSV、处理候补递补
- **奉献记录**：记录日期、类别、金额；汇总报表汇出（只记录，不经手付款，不代替会计）
- **义工排班**：岗位和班次设定、人员安排、排班表汇出
- **通告**：撰写通告、用范本、一键复制贴到 WhatsApp；可选 AI 润饰（见 AI-AGENTS.md）
- **设定**：机构资料、语言、字体大小、高对比、减少动画、PIN、备份／还原、AI Key（最多 5 个）

## 报表生成中心（进阶模式）

按「报表」进入报表生成中心，不用再用 Excel 逐格计算：

1. **填机构名称**：会印在报表抬头，存在本机设定。
2. **选日期范围**：本周／本月／本季／本年一按即得，或者自订开始和结束日期。
3. **选报表类型**（六类）：
   - **综合摘要**：月报／年报用——活动数、参加人次、出席率、新会员、义工时数、奉献总额按基金
   - **活动报名与出席**：逐活动报名／候补／出席／迟到／缺席／出席率
   - **会员报表**：总数、按分组／标签、新增、联络同意统计（预设不列联络资料）
   - **奉献报表**：按基金／方式／月份汇总、笔数、双人核对未完成数（预设匿名汇总，不列姓名）
   - **义工报表**：总时数、班次、空缺、逐人时数
   - **通告纪录**：已发送／草稿、按对象分组
4. **看预览**：摘要卡＋图表＋表格即时更新。
5. **输出三选一**：导出 CSV（Excel 可开）、打印／存 PDF（版面干净连抬头日期范围）、一键复制文字摘要（贴到董事会／同工会／WhatsApp，不会自动对外发送）。

私隐：报表全部在本机生成，不上传。奉献明细连姓名、会员联络资料要自己勾选才会列出，导出／打印／复制前会再提示确认；含金额的报表在进阶模式才看到，开了 PIN 敏感页保护时要解锁才进入。

## v1.2.0 新功能

- **备份提醒**：今日页和设置页显示上次备份多少日前，逾期（预设 14 日，可改）会提示；导出备份后自动记录。
- **导入不怕覆盖**：导入前预览新增／缺少／不同的纪录数，可选取代、合并（冲突保留现有或用导入版）或不导入，不会静默覆盖。
- **资料完整性检查**：设置页按「检查资料」列出孤儿报名、重复会员、儿童欠接送资料等问题；「一键安全修复」只做不删纪录的修复。
- **儿童接送核对**：会员资料填授权接送人和接送码（可选）；点名页有接送清单，未核对会警告，可打印。清单只辅助记录，不代替机构人手核对程序。
- **条码点名**：会员名册按「显示条码」出 Code 39 条码（不是 QR 码）；点名页相机扫描（浏览器支持 BarcodeDetector 时，影像不上传），不支持就手动输入编号。
- **义工换班**：排班按「申请换班」选接替义工，接受前再检查时间冲突；换班纪录和提醒讯息复制齐全。
- **家庭／小组**：会员可填家庭单位；报表有按家庭汇总、小组合家庭出席汇总。
- **通告范本库**：崇拜／活动／义工／奉献感谢／恶劣天气范本，选活动自动代入名称、日期、时间、地点。

## 备份和还原（很重要）

资料只存在你的装置，**不备份就没得救**：

1. 定期（建议每星期和大型活动后）到设定按「汇出备份」。
2. 备份档案含会员和奉献资料，当敏感文件保管；建议加密后才存到云端或传给同事，密码另行交接。
3. 汇出自动剔除 AI Key，换装置要重新输入 Key。
4. 还原：新装置开启程序，设定里选「汇入备份」，选档案确认。汇入会覆盖现有资料，先备份再汇入。
5. 多部装置交接靠汇出／汇入，不要两部机同时改同一份资料，会有版本冲突。

## PIN 锁

- 设定里可开 PIN，开程序要入 PIN 才看到资料。
- PIN 只是基本保护，不是账号权限；装置本身也要有锁屏密码。
- 不记得 PIN 可能要清除资料重来——所以备份很重要。共用装置建议只用一般模式。

## 无障碍

- **字体三档**：标准／大／特大，设定即时生效。
- **高对比**：黑白强对比，适合弱视和户外强光。
- **减少动画**：关闭过场动画，适合 SEN 和易晕的用户。
- **朗读**：支援浏览器朗读／屏幕阅读器标签；键盘可操作主要功能。
- **深色模式**：跟系统设定，夜晚不刺眼。

## 三语操作

- 设定或顶部语言按钮即时切换繁体／简体／English，程序记住选择。
- 通告内容不会自动翻译；需要三语通告可用 AI 润饰翻译初稿，人手核对才发。

## 常见问题

- **资料不见了？** 清除浏览器资料会删走本机记录。用备份还原；以后定期备份。
- **为什么没有网上奉献？** 本程序只做记录不经手付款，减低合规风险；付款用机构原有渠道，之后在程序记录。
- **为什么不自动推送通告？** v1.0.0 没有推送；通告复制到 WhatsApp 发放，贴合香港习惯。
- **儿童活动怎么用？** 只记录必要资料，通告不要公开儿童全名联络；接送要人手核对，不要单靠点名。

---

# English

## First-time setup

1. Open the app in a browser. The first launch needs network to load the app files; afterwards it works offline (PWA).
2. Follow the guide to choose a language (Traditional Chinese by default / Simplified Chinese / English) and enter your organisation name.
3. Choose a mode: if unsure, start with **Simple mode** — you can switch any time without losing data.
4. Load the **sample data** first to practise: create an event, check people in, view the roster. When ready, clear the sample data in one tap in Settings and enter real data.
5. On phone/tablet, use the browser menu's "Add to Home Screen" to use it like an app.

## Simple mode in three steps

Simple mode is designed for welcome teams and senior volunteers, with large text and large buttons:

1. **Pick an event** — choose today's event on the home screen (e.g. Sunday service, fellowship).
2. **Check in / register** — tap the large button next to a name to check in; for newcomers, tap "Register on site" and fill in the minimum details.
3. **Done** — see the attendance count and tap Done to return home.

Nothing complicated to memorise; mistakes can be undone, with no penalties and no lost data.

## Advanced mode features

For church administrators and organisation staff:

- **Event management**: create/edit events, capacity limits, waitlists, categories
- **Registration management**: view lists, export CSV, promote from the waitlist
- **Giving records**: record date, category and amount; export summaries (records only — no payment handling, not a substitute for accounting)
- **Volunteer rosters**: define roles and shifts, assign people, export the roster
- **Notices**: draft notices from templates and copy to WhatsApp in one tap; optional AI polishing (see AI-AGENTS.md)
- **Settings**: organisation details, language, font size, high contrast, reduced motion, PIN, backup/restore, AI keys (up to 5)

## Report centre (Advanced mode)

Tap "Reports" to open the report centre — no more manual spreadsheet maths:

1. **Organisation name**: printed in the report header and stored in local settings.
2. **Date range**: This week / month / quarter / year in one tap, or custom start and end dates.
3. **Report type** (six kinds):
   - **Overall summary**: for monthly/annual reports — events, attendances, attendance rate, new members, volunteer hours, total giving by fund
   - **Event registration & attendance**: per-event confirmed / waitlist / attended / late / absent / attendance rate
   - **Members report**: total, by group/tag, new members, contact-consent statistics (no contact details by default)
   - **Giving report**: totals by fund / method / month, record count, pending dual-verification count (anonymous aggregate by default, no names)
   - **Volunteers report**: total hours, shifts, vacancies, hours by person
   - **Notices record**: sent / drafts, by audience group
4. **Preview**: summary cards, charts and tables update instantly.
5. **Three outputs**: export CSV (opens in Excel), print / Save PDF (clean layout with header and date range), or copy a text summary in one tap (paste into board/staff meetings or WhatsApp — nothing is sent automatically).

Privacy: reports are generated entirely on this device and never uploaded. Giving detail with names and member contact details appear only if you tick the opt-in boxes, and you are asked to confirm before exporting / printing / copying. Reports containing amounts are in Advanced mode only, and require unlocking when PIN protection for sensitive pages is on.

## What's new in v1.2.0

- **Backup reminders**: Today and Settings show how many days since your last backup and warn when overdue (14 days by default, adjustable). Exporting a backup records the date.
- **Safe import**: before importing you preview added / missing / changed records and choose replace, merge (keep current or use imported on conflicts), or cancel — nothing is silently overwritten.
- **Data integrity check**: in Settings, "Check data" lists orphan registrations, duplicate members, children missing pickup details and more; "One-click safe repair" only applies fixes that delete nothing.
- **Child pickup checklist**: record authorised pickup person(s) and an optional pickup code on the member; the Check-in page lists children, warns when unverified, records who picked up, and prints. It only aids record-keeping and never replaces your staff verification procedure.
- **Barcode check-in**: "Show barcode" on a member displays a Code 39 barcode (not a QR code). Scan with the camera where BarcodeDetector is supported (images never uploaded), otherwise type the code.
- **Volunteer swaps**: request a swap from a shift, conflicts are rechecked before acceptance, with history and a copyable reminder message.
- **Family / small groups**: members can have a family unit; reports add by-family counts and small-group / family attendance summaries.
- **Notice template library**: worship, event, volunteer, giving thank-you and severe-weather templates with event name, date, time and venue filled in automatically.

## Backup and restore (important)

Data lives only on your device — **no backup means no recovery**:

1. Export a backup regularly (weekly and after large events is recommended) from Settings.
2. Backup files contain member and giving data; treat them as sensitive documents. Encrypt before storing in the cloud or sending to colleagues, and hand over the password separately.
3. Exports automatically exclude AI keys; re-enter keys on a new device.
4. To restore: open the app on the new device, choose "Import backup" in Settings, and confirm. Importing overwrites current data, so back up first.
5. Hand over between devices via export/import; do not edit the same data on two devices at once, or versions will conflict.

## PIN lock

- Enable a PIN in Settings so the app asks for it before showing data.
- A PIN is basic protection only, not an account permission system; your device still needs its own lock-screen passcode.
- Forgetting the PIN may mean clearing data and starting over — another reason backups matter. On shared devices, Simple mode is recommended.

## Accessibility

- **Three font sizes**: standard / large / extra large, applied instantly.
- **High contrast**: strong black-and-white contrast for low vision and bright outdoor light.
- **Reduced motion**: turns off transition animations, helpful for SEN users and anyone prone to motion discomfort.
- **Read-aloud**: browser read-aloud and screen-reader labels are supported; main features work by keyboard.
- **Dark mode**: follows your system setting, easy on the eyes at night.

## Using the three languages

- Switch instantly between Traditional Chinese / Simplified Chinese / English in Settings or via the language button; the app remembers your choice.
- Notice content is not translated automatically; use AI polishing for a translation draft and proofread before sending.

## FAQ

- **My data disappeared?** Clearing browser data deletes local records. Restore from a backup, and back up regularly from now on.
- **Why no online giving?** This app records giving but never handles payments, reducing compliance risk. Use your organisation's existing payment channels, then record it here.
- **Why no automatic push notices?** v1.0.0 has no push; copy notices to WhatsApp, matching local habits in Hong Kong.
- **How should children's events be handled?** Record only necessary data, never publish children's full names or contacts in notices, and verify pick-up in person — do not rely on check-in alone.
