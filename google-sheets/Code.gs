/**
 * Google Apps Script для приёма и чтения результатов «Школы робота Бипа»
 * без Cloudflare и без второго репозитория GitHub.
 *
 * Как настроить (один раз, ~3 минуты):
 * 1. Создайте новую Google Таблицу (например, «Результаты Бипа»).
 * 2. В меню таблицы откройте: Расширения -> Apps Script.
 * 3. Удалите стандартный текст и вставьте весь этот файл. Нажмите «Сохранить».
 * 4. Слева выберите «Настройки проекта» (шестерёнка) -> «Свойства скрипта» ->
 *    «Добавить свойство скрипта»:
 *      Свойство: ADMIN_KEY
 *      Значение: придумайте длинный пароль (например, bip-teacher-2026-x9k2)
 *    Нажмите «Сохранить свойства скрипта».
 * 5. В редакторе сверху выберите функцию setupSheet и нажмите «Выполнить»
 *    (разрешите доступ — создадутся заголовки таблицы).
 * 6. Нажмите «Развернуть» -> «Новое развёртывание»:
 *      Тип: Веб-приложение
 *      Запуск от имени: Меня (Me)
 *      У кого есть доступ: Все (Anyone)
 *    Нажмите «Развернуть» и скопируйте выданный URL (заканчивается на /exec).
 * 7. Вставьте этот URL в:
 *      - константу RESULTS_URL в bip/6.html, bip/7.html, bip/8.html
 *      - поле «URL Google Apps Script» в админке docs/admin/index.html
 *        (вместе с вашим ADMIN_KEY — таблица загрузится прямо в админку).
 */

const SHEET_NAME = 'Результаты';
const HEADERS = [
  'Дата',
  'Класс',
  'Фамилия',
  'Курс',
  'Урок',
  'Название урока',
  'Звёзды',
  'Ошибок',
  'По заданиям',
  'ID',
];

const ALLOWED_PAGES = {
  turtle: 'Бип учит черепаху',
  tr: 'Бип учит черепаху',
  robot: 'Бип учит робота',
  python: 'Бип учит Python',
  py: 'Бип учит Python',
  strings: 'Бип учит строки',
  arrays: 'Бип учит массивы',
};

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  return sh;
}

function setupSheet() {
  const sh = getSheet_();
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#f1f5f9');
    sh.setFrozenRows(1);
    const widths = [155, 75, 180, 175, 65, 220, 75, 75, 140, 140];
    widths.forEach((w, i) => sh.setColumnWidth(i + 1, w));
  }
  return sh;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Защита от подстановки формул в ячейки (=IMPORTDATA, +1, @SUM и т.д.)
function safeCell_(val) {
  const s = String(val == null ? '' : val);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function safeEqual_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  let diff = sa.length ^ sb.length;
  const max = Math.max(sa.length, sb.length);
  for (let i = 0; i < max; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function cleanName_(s) {
  return String(s == null ? '' : s)
    .replace(/[^\p{L}\s'’-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function cleanCls_(s) {
  return String(s == null ? '' : s)
    .replace(/[^\p{L}\d\s]/gu, '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .slice(0, 8);
}

function clampInt_(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.round(n);
  return i >= lo && i <= hi ? i : null;
}

function parseEntry_(d) {
  if (!d || typeof d !== 'object') return { error: 'Пустые данные' };
  const surname = cleanName_(d.surname);
  const cls = cleanCls_(d.cls);
  if (!surname || !cls) return { error: 'Нужны фамилия и класс' };

  const page = String(d.page || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_PAGES, page)) {
    return { error: 'Неизвестный курс' };
  }

  const level = clampInt_(d.level, 1, 99);
  const stars = clampInt_(d.stars, 0, 5);
  const errors = clampInt_(d.errors, 0, 9999);
  if (level === null || stars === null || errors === null) {
    return { error: 'Некорректные числовые поля' };
  }

  const levelName = String(d.levelName || '').trim().slice(0, 80);
  const rawTasks = Array.isArray(d.tasks) ? d.tasks.slice(0, 60) : [];
  const tasks = rawTasks
    .map(x => clampInt_(x, 0, 999))
    .filter(x => x !== null);

  let ts = new Date();
  if (d.ts) {
    const parsed = new Date(d.ts);
    if (!Number.isNaN(parsed.getTime())) ts = parsed;
  }

  const rawId = d.id ? String(d.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : '';
  const id = rawId || Utilities.getUuid().replace(/-/g, '').slice(0, 14);

  return {
    row: {
      id,
      page,
      cls,
      surname,
      level,
      levelName,
      stars,
      errors,
      tasks,
      ts: ts.toISOString(),
    },
  };
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const body = (e && e.postData && e.postData.contents) ? e.postData.contents : '';
    if (!body || body.length > 8192) {
      return jsonOut_({ ok: false, error: 'Некорректный размер запроса' });
    }
    const data = JSON.parse(body);
    const parsed = parseEntry_(data);
    if (parsed.error) return jsonOut_({ ok: false, error: parsed.error });

    const r = parsed.row;
    const sh = setupSheet();

    // Проверка дубликата по ID (полезно при загрузке резервных кодов BIP1.…)
    const lastRow = sh.getLastRow();
    if (data.id && lastRow > 1) {
      const ids = sh.getRange(2, 10, lastRow - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === r.id) {
          return jsonOut_({ ok: true, duplicate: true, id: r.id });
        }
      }
    }

    sh.appendRow([
      r.ts,
      safeCell_(r.cls),
      safeCell_(r.surname),
      safeCell_(r.page),
      r.level,
      safeCell_(r.levelName),
      r.stars,
      r.errors,
      safeCell_(r.tasks.join(', ')),
      safeCell_(r.id),
    ]);

    return jsonOut_({ ok: true, id: r.id });
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Ошибка сервера: ' + String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function doGet(e) {
  const adminKey = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!adminKey) {
    return jsonOut_({ ok: false, error: 'Сначала задайте ADMIN_KEY в «Настройки проекта -> Свойства скрипта».' });
  }
  const key = (e && e.parameter && e.parameter.key) ? String(e.parameter.key) : '';
  if (!safeEqual_(key, adminKey)) {
    return jsonOut_({ ok: false, error: 'Неверный ключ учителя.' });
  }

  const sh = getSheet_();
  const lastRow = sh.getLastRow();
  if (lastRow <= 1) return jsonOut_({ ok: true, rows: [] });

  const values = sh.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!v[2] && !v[1]) continue;
    const rawTs = v[0];
    const ts = rawTs instanceof Date ? rawTs.toISOString() : String(rawTs || '');
    const tasks = String(v[8] || '')
      .split(',')
      .map(s => s.trim())
      .filter(s => s !== '')
      .map(n => Number(n))
      .filter(n => Number.isFinite(n));
    rows.push({
      ts,
      cls: String(v[1] || ''),
      surname: String(v[2] || ''),
      page: String(v[3] || ''),
      level: Number(v[4]) || 1,
      levelName: String(v[5] || ''),
      stars: Number(v[6]) || 0,
      errors: Number(v[7]) || 0,
      tasks,
      id: String(v[9] || ('row-' + (i + 2))),
    });
  }

  return jsonOut_({ ok: true, rows });
}
