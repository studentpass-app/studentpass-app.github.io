const pad = (n) => String(n).padStart(2, '0');

export const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

/** 到期日距今天幾天（今天到期 = 0，已過期為負數），以本機日期計算 */
export function daysUntil(s) {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((parseDate(s) - t) / 86_400_000);
}

/** 下一個「月/日」：今天已過就排到明年（例如 12 月按「3/31」→ 明年 3/31） */
export function nextOccurrence(month, day, from = new Date()) {
  const t = new Date(from);
  t.setHours(0, 0, 0, 0);
  let y = t.getFullYear();
  if (new Date(y, month - 1, day) < t) y++;
  return `${y}-${pad(month)}-${pad(day)}`;
}

export const fmtDate = (s) => s.replaceAll('-', '/');

