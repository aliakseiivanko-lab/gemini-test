# Как скачать репозиторий и настроить «Школу робота Бипа» под себя

Это подробная инструкция для учителей и разработчиков: как опубликовать собственную копию сайта, подключить приём результатов учеников из «Бипа», редактировать задания/варианты и управлять тестами.

> **Важно про приватность:** никогда не сохраняйте фамилии и оценки учеников в **публичный** репозиторий сайта. Для результатов всегда создавайте **отдельный приватный** репозиторий на GitHub.

---

## 1. Скопировать репозиторий и опубликовать сайт на GitHub Pages

1. Войдите на GitHub и нажмите **Fork** в правом верхнем углу репозитория (либо скачайте ZIP, распакуйте и загрузите файлы в свой новый публичный репозиторий).
2. Откройте ваш репозиторий → **Settings** → **Pages**.
3. В разделе **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`, папка `/ (root)`
   - Нажмите **Save**.
4. Через 1–2 минуты сайт откроется по адресу:
   ```text
   https://<ваш-логин>.github.io/<имя-репозитория>/
   ```

Полезные адреса вашей копии:
- Главная: `/`
- Уроки Бипа: `/bip/`
- Лаборатория исполнителей: `/algo/`
- Редактор заданий: `/algo/editor.html`
- Тесты: `/docs/test.html`
- Админка тестов и расшифровка кодов `BIP1.…`: `/docs/admin/`
- Таблица результатов из Issues: `/docs/admin/results.html`

### Локальный запуск (опционально)
Если нужно проверить сайт локально на компьютере:
```bash
npm install
npm start
```
Откройте `http://localhost:3000`.

---

## 2. Настройка загрузки и сбора результатов «Бипа»

Уроки в папке `bip/` (`6.html`, `6t.html`, `7.html`, `8.html`, `8t.html`) в конце прохождения отправляют результат в константу `RESULTS_URL`. Сейчас в них указан URL автора — **обязательно замените его на свой** (или оставьте пустым `''`, чтобы использовать только коды `BIP1.…`).

### Какой формат данных отправляет страница урока
Запрос: `POST` с заголовком `Content-Type: text/plain;charset=utf-8` и JSON-телом:

```json
{
  "surname": "Иванов",
  "cls": "7А",
  "page": "python",
  "level": 3,
  "levelName": "Переменные",
  "stars": 5,
  "grade": "5",
  "errors": 0,
  "tasks": [0, 0, 0]
}
```

- `page`: `'turtle'` (в `6.html`, `6t.html`) или `'python'` (в `7.html`, `8.html`, `8t.html`).
- Ожидаемый ответ сервера: JSON `{"ok": true}` (при ошибке — `{"ok": false, "error": "..."}`).
- Если сервер недоступен или `RESULTS_URL` пуст, урок **автоматически** показывает ученику подписанный код `BIP1.….…` для копирования и отправки учителю.

Есть **три способа** принимать результаты под себя:

### Способ А — Автоматически через Cloudflare Worker → приватный GitHub-репозиторий (рекомендуется)
Именно под этот способ уже готова страница просмотра **`docs/admin/results.html`** (она читает GitHub Issues и выгружает таблицу в CSV).

1. Создайте **приватный** репозиторий на GitHub (например, `<ваш-логин>/bip-results`). В настройках репозитория убедитесь, что включены **Issues** (**Settings → General → Features → Issues**).
2. Создайте **два** Fine-grained Personal Access Token (**GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**):
   - **Токен для Worker'а** (запись результатов):
     - *Repository access:* только `bip-results`
     - *Permissions → Repository permissions:* **Issues: Read and write**
   - **Токен для просмотра учителем** (только чтение в браузере):
     - *Repository access:* только `bip-results`
     - *Permissions → Repository permissions:* **Issues: Read-only**
3. Зарегистрируйтесь на [Cloudflare Workers](https://workers.cloudflare.com/), создайте новый Worker и вставьте код:

```javascript
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json; charset=utf-8'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: cors });

    try {
      const d = await request.json();
      const s = v => String(v ?? '').trim().slice(0, 60);
      const surname = s(d.surname), cls = s(d.cls).toUpperCase();
      if (!surname || !cls) throw new Error('bad input');
      const stars = Math.max(0, Math.min(5, Number(d.stars) || 0));
      const level = Math.max(1, Number(d.level) || 1);
      const errors = Math.max(0, Number(d.errors) || 0);
      const page = s(d.page) || 'python';
      const levelName = s(d.levelName) || ('урок ' + level);

      const title = `[${cls}] ${surname} — ${page} #${level}`;
      const body = [
        `**Ученик:** ${surname}`,
        `**Класс:** ${cls}`,
        `**Страница:** ${page}`,
        `**Урок:** ${level} — ${levelName}`,
        `**Оценка:** ${'⭐'.repeat(stars)}`,
        `**Ошибок всего:** ${errors}`,
        `**Задания:** ${Array.isArray(d.tasks) ? d.tasks.join(', ') : ''}`
      ].join('\n');

      const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}/issues`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GH_TOKEN}`,
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'bip-results-worker',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ title, body })
      });
      if (!r.ok) return new Response(JSON.stringify({ ok: false, error: 'github ' + r.status }), { status: 502, headers: cors });
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: e.message }), { status: 400, headers: cors });
    }
  }
};
```

4. В настройках Worker'а (**Settings → Variables and Secrets**) добавьте секреты:
   - `GH_REPO` = `<ваш-логин>/bip-results`
   - `GH_TOKEN` = токен с правом `Issues: Read and write`
5. Скопируйте выданный URL Worker'а (например, `https://bip-result.<имя>.workers.dev/`) и замените им строку:
   ```js
   const RESULTS_URL='https://...';
   ```
   в файлах:
   - `bip/6.html`
   - `bip/6t.html`
   - `bip/7.html`
   - `bip/8.html`
   - `bip/8t.html`
6. Откройте на своём сайте `/docs/admin/results.html`, введите `<ваш-логин>/bip-results` и токен с правом **Issues: Read-only**. Вы увидите таблицу класса, фильтр по уроку/фамилии и кнопку **«Скачать CSV»**.

> По желанию, в `docs/admin/results.html` в объекте `APPS` можно добавить/переименовать названия курсов и уроков (ключи должны совпадать со значением поля `page`, например `python` и `turtle`).

### Способ Б — Без Worker'а: офлайн-коды `BIP1.…`
Если не хочется настраивать Worker:
1. Поставьте `const RESULTS_URL='';` в файлах `bip/*.html` — тогда ученику сразу показывается подписанный код `BIP1.…`, который он пересылает вам (в чат, дневник, почту).
2. Создайте **приватный** репозиторий `<ваш-логин>/bip-results` (для `results.json`).
3. Дайте своему токену в админке право **Contents: Read and write** для `bip-results`.
4. Откройте `/docs/admin/`, перейдите в блок результатов, укажите `<ваш-логин>/bip-results` и вставляйте присланные коды `BIP1.…` — админка проверит подпись, сохранит их в `results.json` и построит таблицу.

> Админка специально **не даст** указать публичный репозиторий сайта для хранения результатов.

### Способ В — Google Таблица (Google Apps Script)
Если удобнее собирать результаты сразу в Google Sheets:
1. Создайте таблицу и откройте **Расширения → Apps Script**.
2. Вставьте простой обработчик `doPost(e)`:
   ```javascript
   function doPost(e) {
     var d = JSON.parse(e.postData.contents);
     var sh = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
     sh.appendRow([new Date(), d.cls, d.surname, d.page, d.level, d.levelName, d.stars, d.errors, (d.tasks || []).join(',')]);
     return ContentService
       .createTextOutput(JSON.stringify({ ok: true }))
       .setMimeType(ContentService.MimeType.JSON);
   }
   ```
3. Нажмите **Начать развёртывание → Новое развёртывание → Веб-приложение**:
   - *Запускать от имени:* **Меня**
   - *У кого есть доступ:* **Все**
4. Скопируйте URL развёртывания (`https://script.google.com/macros/s/.../exec`) и подставьте его в `RESULTS_URL` в файлах `bip/*.html`.

---

## 3. Как редактировать задания в `algo/` (6–11 классы)

Для редактирования всех заданий лаборатории исполнителей есть встроенный визуальный редактор **`algo/editor.html`**.

### Как открыть редактор
- **Windows (самый удобный способ):** запустите **`algo/Редактор.bat`**. Он поднимет локальный сервер `algo/editor-server.ps1` и откроет `editor.html` в браузере — кнопка «Сохранить» будет записывать файлы **сразу в папку `algo/`**.
- **Через Node.js:** выполните `npm start` и перейдите на `http://localhost:3000/algo/editor.html` (или скачивайте отредактированный файл и заменяйте его в папке `algo/`).
- **Просто открыв файл `algo/editor.html`:** редактор поддерживает привязку любой локальной папки с проектом (`algo/`).

### Что можно редактировать по классам
В верхней панели редактора выберите нужный класс — файл подтягивается автоматически:
- **6 класс** → `algo/6.html` (Черепаха)
- **7 класс** → `algo/tasks.js` (Робот; используется в `algo/7.html`)
- **8 класс** → `algo/8.html` (Python)
- **9 класс** → `algo/9.html` (Python — строки)
- **10 класс** → `algo/10.html` (Python — массивы)
- **11 класс** → `algo/11.html` (HTML / CSS / JS)

### Как работать с заданиями 7 класса (`tasks.js`)
В редакторе доступны две вкладки:
1. **«Код и поле»** — просмотр и правка Python-кода задания с живым предпросмотром Skulpt. Если задание использует `random.randint(...)` или `random.random()`, ниже появляется блок **«Что меняется в этом задании»**, где можно менять границы и проценты прямо в полях ввода и смотреть 4 мини-примера.
2. **«Варианты»** — единый визуальный конструктор для **любой** категории (`algo`, `for`, `while`, `if`, `cif`):
   - Нарисуйте 1 или несколько вариантов поля мышкой (стены, старт, финиш, закрашенные и залитые клетки, размер поля).
   - Используйте **«+ Пустой»**, **«+ Копия»**, **«Удалить»**, очистку стен/меток и отмену `↩`.
   - Для существующих генераторов на `random.*` есть кнопка **«Взять 4 случайных»**, чтобы сразу превратить генератор в 4 редактируемых варианта.
   - Если два варианта совпали, редактор предупредит об этом.
   - Нажмите **«Записать варианты в задание»** — код сохранится в формате `_if_pick(N)` (точно как в готовых заданиях `if`).
   - В `algo/7.html` количество вариантов определяется автоматически для **всех** категорий: при запуске ученику выпадает случайный вариант, а при проверке решение прогоняется по **каждому** варианту поля.

После редактирования не забудьте **сохранить файл** и отправить изменения в ваш GitHub-репозиторий (через `git commit && git push`, GitHub Desktop или веб-интерфейс **Add file → Upload files**).

---

## 4. Как редактировать и добавлять тесты (`docs/`)

Все тесты хранятся в `docs/tests.json` (рабочий файл для сайта) и `tests_src/tests.json` (исходник для админки), а картинки — в `docs/img/<id>/`.

### Вход в админку тестов
1. Создайте Fine-grained Personal Access Token на GitHub:
   - *Repository access:* ваш репозиторий сайта
   - *Permissions → Repository permissions:* **Contents: Read and write**
   - *(Опционально)* если хотите там же расшифровывать коды `BIP1.…`, добавьте в этот же токен ваш **приватный** репозиторий результатов (`Contents: Read and write`).
2. Откройте `https://<ваш-логин>.github.io/<имя-репозитория>/docs/admin/`.
3. Введите:
   - **Репозиторий:** `<ваш-логин>/<имя-репозитория>`
   - **Токен:** созданный токен (сохраняется только в `localStorage` вашего браузера, никуда больше не отправляется).

### Способы редактирования тестов
- **Прямо в админке:** кнопка «Новый тест» или выбор существующего теста из списка. Можно менять название, классы, текст вопросов, варианты ответов, правильные ответы, прикреплять изображения и смотреть предпросмотр.
- **Через Excel / ZIP:** скачайте шаблон **`docs/admin/template.xlsx`** (листы **«Настройки»** и **«Вопросы»**), заполните его и загрузите `.xlsx` (или `.zip` вместе с файлами картинок) прямо в админку.

После нажатия **«Сохранить»** админка сама коммитит обновлённые `tests_src/tests.json`, `docs/tests.json` и картинки в ветку `main`. Через 1–2 минуты изменения появятся на странице `/docs/test.html`.

---

## 5. Чек-лист перед запуском своей копии

- [ ] Создан свой репозиторий и включён **GitHub Pages** (`main` → `/`).
- [ ] Заменён `RESULTS_URL` во всех 5 файлах `bip/6.html`, `bip/6t.html`, `bip/7.html`, `bip/8.html`, `bip/8t.html` (либо поставлен `''`, если используете только коды `BIP1.…`).
- [ ] Для результатов создан **отдельный приватный** репозиторий (фамилии учеников не попадают в публичный доступ).
- [ ] Проверен вход в `/docs/admin/` и `/docs/admin/results.html` с Fine-grained токеном.
- [ ] При необходимости заменены заголовок, описание, иконка и тексты в `index.html`, `favicon.svg`, `bip/index.html`, `algo/index.html`.
- [ ] Для своих правок заданий в `algo/` не забываете после `algo/editor.html` обновлять файлы в репозитории (включая `algo/tasks.js` для 7 класса).

## Частые вопросы

- **Ошибка 401/403/404 в админке:** проверьте формат имени репозитория (`логин/имя`), срок действия токена и права (`Contents: Read and write` для `docs/admin/`, `Issues: Read-only` для `docs/admin/results.html`).
- **Изменения на сайте не видны сразу:** GitHub Pages обновляется 1–2 минуты; обновите страницу с очисткой кэша (`Ctrl+Shift+R`).
- **В `algo/7.html` не подхватываются новые задания:** убедитесь, что файл `algo/tasks.js` лежит рядом с `algo/7.html`, не содержит обратных кавычек `` ` `` и конструкций `${...}` внутри Python-кода.
- **Ученики не могут отправить результат автоматически:** проверьте CORS и доступность вашего `RESULTS_URL`; в любом случае ученик всегда сможет скопировать запасной код `BIP1.…`.
