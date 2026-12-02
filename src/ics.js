// 純前端產生 RFC 5545 行事曆檔：全天事件 + 到期前 7 天與前 1 天早上 9 點提醒
import { addDays } from './dates.js';

const escapeText = (s) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// 每行最多 75 octets（UTF-8），續行以空白開頭；不切斷中文字的多位元組
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  let len = 0;
  let limit = 75;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    if (len + l > limit) {
      parts.push(cur);
      cur = '';
      len = 0;
      limit = 74; // 續行開頭的空白占 1 octet
    }
    cur += ch;
    len += l;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

const compact = (s) => s.replaceAll('-', '');

const SUMMARY = '在學證明到期：記得換新（高鐵／台鐵大學生優惠）';
const DESCRIPTION =
  '到學校系統下載新學期的在學證明，打開「在學證明隨身夾」重新選取檔案。搭車時仍須攜帶實體學生證正本。';

export function buildICS(expiry) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const alarm = (trigger, text) => [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(text)}`,
    `TRIGGER:${trigger}`,
    'END:VALARM',
  ];
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//student-pass//ZH-TW//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:student-pass-${compact(expiry)}@student-pass.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(expiry)}`,
    `DTEND;VALUE=DATE:${compact(addDays(expiry, 1))}`,
    `SUMMARY:${escapeText(SUMMARY)}`,
    `DESCRIPTION:${escapeText(DESCRIPTION)}`,
    'TRANSP:TRANSPARENT',
    // 全天事件從當天 00:00 起算：-P6DT15H = 7 天前早上 9:00，-PT15H = 前一天早上 9:00
    ...alarm('-P6DT15H', '在學證明 7 天後到期'),
    ...alarm('-PT15H', '在學證明明天到期'),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadICS(expiry) {
  const blob = new Blob([buildICS(expiry)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `student-pass-reminder-${compact(expiry)}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Google 日曆新增活動連結（需連網；Android 的 Google 日曆 App 無法直接匯入 .ics） */
export function googleCalendarUrl(expiry) {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: SUMMARY,
    dates: `${compact(expiry)}/${compact(addDays(expiry, 1))}`,
    details: DESCRIPTION,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

/**
 * Android：用 intent 連結直接打開手機的行事曆 App「新增活動」畫面（Google 日曆、三星日曆等），
 * 標題與日期已填好、按儲存即可，不需要網路。提醒時間由行事曆 App 的預設通知決定。
 * 沒有可處理的 App 時，Chrome 會改開 Google 日曆網頁版。
 */
export function androidCalendarIntent(expiry) {
  const [y, m, d] = expiry.split('-').map(Number);
  const begin = Date.UTC(y, m - 1, d); // 全天活動以 UTC 午夜表示
  const enc = encodeURIComponent;
  return 'intent:#Intent;action=android.intent.action.INSERT;type=vnd.android.cursor.item/event;'
    + `S.title=${enc(SUMMARY)};S.description=${enc(DESCRIPTION)};`
    + `l.beginTime=${begin};l.endTime=${begin + 86_400_000};B.allDay=true;`
    + `S.browser_fallback_url=${enc(googleCalendarUrl(expiry))};end`;
}
