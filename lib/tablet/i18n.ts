export type TabletLang = 'zh' | 'en' | 'km';
const zh = { storeCode: '门店码', pairingBrowserUnsupported: '此浏览器无法安全申请配对，请用支持的浏览器。', pairingInOtherTab: '另一个标签页正在申请配对，请返回该页面核对。', requestPairing: '申请绑定', pairingExpired: '原配对申请已失效，请重新申请。', pairingOptionsHint: '扫码或打开老板分享的配对链接，均需老板批准。', scanPairing: '扫码配对', manualPairing: '手动输入配对信息', pairingCameraUnavailable: '无法开启相机，可使用配对链接或手动输入。', invalidPairingQr: '请扫描店小二平板设备管理页面生成的配对二维码。', start: '开始点餐', menu: '菜单', cart: '本次点餐', review: '核对订单', back: '返回菜单', select: '选择桌台 / 包厢', scan: '扫描桌台二维码', submit: '提交到', empty: '请先选择菜品', total: '本次合计', staff: '服务员交接', end: '确认结束本次会话', handoff: '门店交接码', received: '点餐已送达', waiting: '等待员工确认，请将平板交还服务员。', unknown: '暂时无法确认结果', unknownHint: '请服务员核对原请求，请勿重新下单。', lookup: '查询原提交', failed: '提交明确失败', sending: '正在发送，请勿重复提交', staffOnly: '请服务员代点', soldOut: '已售罄', table: '桌台', notSelected: '尚未选择桌台', locked: '服务员已锁定桌台；请在收银端修改。', online: '仅支持在线点餐', translation: '菜名缺少译文时显示原文', close: '关闭', pair: '设备配对', pairHint: '请负责人在管理中心添加平板。你可以扫码、打开配对链接，或手动输入一次性配对信息。', pending: '等待负责人核对指纹并批准', unavailable: '设备暂不可用，请联系服务员', storage: '本机安全存储不可用，暂不能提交', refresh: '重新读取', code: '配对码', handle: '配对标识', hall: '大厅', room: '包厢', notice: '提交后由员工确认；本次金额不是整桌账单。', confirmTable: '请核对区域和桌号', handoffHint: '结束会话不会取消已送达请求；预绑定桌台将保留。', finishConfirm: '确认清除本次顾客草稿及回执', portrait: '请横向使用平板；当前点餐内容已保留。' };
const en: typeof zh = { storeCode: 'Store code', pairingBrowserUnsupported: 'This browser cannot safely request pairing. Use a supported browser.', pairingInOtherTab: 'Pairing is in progress in another tab. Check that tab.', requestPairing: 'Request approval', pairingExpired: 'The previous pairing request has expired. Please request approval again.', pairingOptionsHint: 'Scan the QR code or open the owner’s link. The owner still needs to approve the tablet.', scanPairing: 'Scan to pair', manualPairing: 'Enter pairing details manually', pairingCameraUnavailable: 'Camera unavailable. Open the pairing link or enter the details manually.', invalidPairingQr: 'Scan the pairing code generated in E-Shop tablet management.', start: 'Start ordering', menu: 'Menu', cart: 'This order', review: 'Review order', back: 'Back to menu', select: 'Choose table / room', scan: 'Scan table QR', submit: 'Submit to', empty: 'Choose dishes first', total: 'This request total', staff: 'Staff handoff', end: 'End this session', handoff: 'Store handoff code', received: 'Request received', waiting: 'Awaiting staff confirmation. Please return the tablet.', unknown: 'Result not yet known', unknownHint: 'Ask staff to check this request. Do not submit again.', lookup: 'Check original request', failed: 'Request was not accepted', sending: 'Sending. Do not submit again.', staffOnly: 'Ask staff to order', soldOut: 'Sold out', table: 'Table', notSelected: 'No table selected', locked: 'Table locked by staff. Change it at the cashier.', online: 'Online ordering only', translation: 'Dish names use the original text when untranslated', close: 'Close', pair: 'Pair tablet', pairHint: 'Ask the owner to add this tablet in the management center. Scan the code, open the pairing link, or enter the one-use details.', pending: 'Waiting for fingerprint verification and approval', unavailable: 'Device unavailable. Please ask staff.', storage: 'Safe local storage is unavailable. Submission disabled.', refresh: 'Refresh', code: 'Pairing code', handle: 'Pairing handle', hall: 'Hall', room: 'Private room', notice: 'Staff must confirm this request. This is not the whole-table bill.', confirmTable: 'Confirm the area and table number', handoffHint: 'Ending a session preserves saved requests and the staff-bound table.', finishConfirm: 'Confirm clearing this guest’s draft and receipt', portrait: 'Please rotate the tablet. Your order is preserved.' };
const km: typeof zh = { storeCode: 'លេខកូដហាង', pairingBrowserUnsupported: 'កម្មវិធីរុករកនេះមិនអាចស្នើភ្ជាប់ដោយសុវត្ថិភាពទេ។ សូមប្រើកម្មវិធីដែលគាំទ្រ។', pairingInOtherTab: 'ការភ្ជាប់កំពុងដំណើរការនៅផ្ទាំងផ្សេង។ សូមពិនិត្យផ្ទាំងនោះ។', requestPairing: 'ស្នើសុំភ្ជាប់', pairingExpired: 'សំណើភ្ជាប់ចាស់បានផុតកំណត់។ សូមស្នើសុំម្តងទៀត។', pairingOptionsHint: 'ស្កេនកូដ QR ឬបើកតំណពីម្ចាស់ហាង។ ម្ចាស់ហាងត្រូវអនុម័តថេប្លេត។', scanPairing: 'ស្កេនដើម្បីភ្ជាប់', manualPairing: 'បញ្ចូលព័ត៌មានភ្ជាប់ដោយដៃ', pairingCameraUnavailable: 'មិនអាចបើកកាមេរ៉ាបានទេ។ សូមបើកតំណភ្ជាប់ ឬបញ្ចូលព័ត៌មានដោយដៃ។', invalidPairingQr: 'សូមស្កេនកូដភ្ជាប់ដែលបានបង្កើតក្នុងការគ្រប់គ្រងថេប្លេត E-Shop។', start: 'ចាប់ផ្ដើមបញ្ជាទិញ', menu: 'ម៉ឺនុយ', cart: 'ការបញ្ជាទិញនេះ', review: 'ពិនិត្យការបញ្ជាទិញ', back: 'ត្រឡប់ទៅម៉ឺនុយ', select: 'ជ្រើសរើសតុ / បន្ទប់', scan: 'ស្កេន QR តុ', submit: 'ផ្ញើទៅ', empty: 'សូមជ្រើសរើសមុខម្ហូប', total: 'សរុបសំណើនេះ', staff: 'ប្រគល់ឱ្យបុគ្គលិក', end: 'បញ្ចប់វគ្គនេះ', handoff: 'លេខកូដប្រគល់របស់ហាង', received: 'បានទទួលសំណើ', waiting: 'រង់ចាំបុគ្គលិកបញ្ជាក់។ សូមប្រគល់ថេប្លេត។', unknown: 'មិនទាន់ដឹងលទ្ធផល', unknownHint: 'សូមឱ្យបុគ្គលិកពិនិត្យសំណើដើម។ កុំផ្ញើម្ដងទៀត។', lookup: 'ពិនិត្យសំណើដើម', failed: 'សំណើមិនត្រូវបានទទួល', sending: 'កំពុងផ្ញើ។ កុំផ្ញើម្ដងទៀត។', staffOnly: 'សូមឱ្យបុគ្គលិកជួយ', soldOut: 'អស់ហើយ', table: 'តុ', notSelected: 'មិនទាន់ជ្រើសរើសតុ', locked: 'បុគ្គលិកបានចាក់សោតុ។ សូមកែប្រែនៅកន្លែងគិតលុយ។', online: 'ប្រើបានពេលមានអ៊ីនធឺណិត', translation: 'បង្ហាញឈ្មោះដើមបើមិនមានការបកប្រែ', close: 'បិទ', pair: 'ភ្ជាប់ថេប្លេត', pairHint: 'សូមឱ្យម្ចាស់ហាងបន្ថែមថេប្លេតក្នុងផ្នែកគ្រប់គ្រង។ ស្កេនកូដ បើកតំណភ្ជាប់ ឬបញ្ចូលព័ត៌មានភ្ជាប់ម្តងដោយដៃ។', pending: 'រង់ចាំការពិនិត្យនិងអនុម័ត', unavailable: 'ឧបករណ៍មិនអាចប្រើបាន។ សូមទាក់ទងបុគ្គលិក។', storage: 'មិនអាចរក្សាទុកដោយសុវត្ថិភាព។ មិនអាចផ្ញើបាន។', refresh: 'អានឡើងវិញ', code: 'លេខកូដភ្ជាប់', handle: 'អត្តសញ្ញាណភ្ជាប់', hall: 'សាល', room: 'បន្ទប់', notice: 'បុគ្គលិកត្រូវបញ្ជាក់សំណើនេះ។ នេះមិនមែនវិក្កយបត្រតុទាំងមូលទេ។', confirmTable: 'សូមពិនិត្យតំបន់និងលេខតុ', handoffHint: 'ការបញ្ចប់វគ្គមិនលុបសំណើដែលបានផ្ញើ ឬតុដែលបានចងទេ។', finishConfirm: 'បញ្ជាក់ការលុបសេចក្ដីព្រាងនិងបង្កាន់ដៃភ្ញៀវនេះ', portrait: 'សូមបង្វិលថេប្លេត។ ការបញ្ជាទិញត្រូវបានរក្សាទុក។' };
export const tabletText = (lang: TabletLang) => ({ zh, en, km })[lang];

const handoffText = {
    zh: {
        description: '结束后可交给下一位顾客。已提交的订单会保留。',
        confirm: '确认清除本次未提交的点餐和本机回执',
        disabled: '交接已停用，请联系老板在平板设备管理中设置新交接码。',
        invalid: '交接码不正确，请向老板确认。',
        changed: '交接码已更改，请向老板确认新码。',
        locked: '尝试次数过多，请稍后再试。',
        unverified: '暂时无法验证交接码，当前会话已保留。',
    },
    en: {
        description: 'Ready for the next guest after handoff. Submitted orders are kept.',
        confirm: 'Clear this guest’s unsent order and local receipt',
        disabled: 'Handoff is disabled. Ask the owner to set a new code in tablet management.',
        invalid: 'Incorrect handoff code. Check with the owner.',
        changed: 'The handoff code has changed. Check with the owner.',
        locked: 'Too many attempts. Try again later.',
        unverified: 'Unable to verify the handoff code. This session was kept.',
    },
    km: {
        description: 'បន្ទាប់ពីប្រគល់ អាចឱ្យភ្ញៀវបន្ទាប់ប្រើបាន។ ការបញ្ជាទិញដែលបានផ្ញើត្រូវបានរក្សាទុក។',
        confirm: 'បញ្ជាក់ការលុបការបញ្ជាទិញដែលមិនទាន់ផ្ញើ និងបង្កាន់ដៃលើឧបករណ៍នេះ',
        disabled: 'ការប្រគល់ត្រូវបានបិទ។ សូមឱ្យម្ចាស់ហាងកំណត់លេខកូដថ្មីក្នុងការគ្រប់គ្រងថេប្លេត។',
        invalid: 'លេខកូដប្រគល់មិនត្រឹមត្រូវ។ សូមសួរម្ចាស់ហាង។',
        changed: 'លេខកូដប្រគល់បានផ្លាស់ប្ដូរ។ សូមសួរម្ចាស់ហាង។',
        locked: 'បានសាកល្បងច្រើនដងពេក។ សូមសាកល្បងម្ដងទៀតនៅពេលក្រោយ។',
        unverified: 'មិនអាចផ្ទៀងផ្ទាត់លេខកូដប្រគល់បានទេ។ វគ្គនេះត្រូវបានរក្សាទុក។',
    },
};
export const tabletHandoffText = (lang: TabletLang) => handoffText[lang];

const pairingScreenText = {
    zh: { invitationReady: '已读取配对信息，请确认申请绑定。', approvalWait: '请让老板核对上方号码并批准。批准后会自动打开点餐页。', cameraFallback: '无法开启相机，可输入门店码或打开老板分享的配对链接。', useStoreCode: '改用门店码' },
    en: { invitationReady: 'Invitation ready. Confirm to request approval.', approvalWait: 'Ask the owner to check the number above and approve. The ordering page will open automatically.', cameraFallback: 'Camera unavailable. Enter the store code or open the owner’s pairing link.', useStoreCode: 'Use store code' },
    km: { invitationReady: 'បានអានព័ត៌មានភ្ជាប់។ សូមបញ្ជាក់ដើម្បីស្នើភ្ជាប់។', approvalWait: 'សូមឱ្យម្ចាស់ហាងពិនិត្យលេខខាងលើ ហើយអនុម័ត។ ទំព័របញ្ជាទិញនឹងបើកដោយស្វ័យប្រវត្តិ។', cameraFallback: 'មិនអាចបើកកាមេរ៉ាបានទេ។ សូមបញ្ចូលលេខកូដហាង ឬបើកតំណភ្ជាប់ពីម្ចាស់ហាង។', useStoreCode: 'ប្រើលេខកូដហាង' },
};
export const tabletPairingScreenText = (lang: TabletLang) => pairingScreenText[lang];
