// Автопроверки веб-Центра. Запуск: NODE_PATH=<папка с jsdom> node test-jsdom.js
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const sample = fs.readFileSync(path.join(__dirname, 'sample-status.json'), 'utf8');
let fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('FAIL: ' + m); } else console.log('ok:   ' + m); }
const tick = (ms) => new Promise(r => setTimeout(r, ms));

async function open(opts) {
  const calls = [];
  const errors = [];
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('<script src="app.js"></script>', () => '<script>' + fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8') + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://example.test/web/',
    beforeParse(w) {
      if (opts.token) w.localStorage.setItem('okko-web-center-token', opts.token);
      w.addEventListener('error', e => errors.push(String(e.message)));
      w.fetch = (url, init) => {
        calls.push({ url, init });
        const r = opts.respond(url, init);
        if (r instanceof Error) return Promise.reject(r);
        return Promise.resolve({ ok: r.status === 200, status: r.status, text: async () => r.body, json: async () => JSON.parse(r.body) });
      };
    }
  });
  await tick(300);
  return { dom, w: dom.window, d: dom.window.document, calls, errors };
}
const good = (url) => {
  if (url.endsWith('status/status.json')) return { status: 200, body: sample };
  if (url.endsWith('status/inbox')) return { status: 200, body: JSON.stringify([{ name: 'x.json' }, { name: 'README.md' }]) };
  if (url.includes('journal')) return { status: 200, body: JSON.stringify({ steps: ['Шаг 1 <i>курсив</i>'], result: 'Итог' }) };
  return { status: 404, body: '' };
};

(async () => {
  // 1. без токена
  let a = await open({ respond: good });
  ok(a.calls.length === 0, 'без токена запросов к GitHub нет');
  ok(/personal-access-tokens\/new/.test(a.d.querySelector('a').href), 'на экране-инструкции есть ссылка на создание токена');
  ok(a.d.getElementById('token') && a.d.getElementById('token').type === 'password', 'поле токена скрывает ввод');
  ok(a.d.getElementById('refresh').hidden, 'кнопка «Обновить» скрыта без токена');
  a.w.close();

  // 2. с токеном: обзор
  a = await open({ token: 'github_pat_TESTTESTTESTTESTTEST', respond: good });
  const c0 = a.calls[0];
  ok(c0.url === 'https://api.github.com/repos/barcode2079-design/control-center/contents/status/status.json', 'URL status.json верный');
  ok(c0.init.headers.Accept === 'application/vnd.github.raw+json', 'Accept raw');
  ok(c0.init.headers.Authorization === 'Bearer github_pat_TESTTESTTESTTESTTEST', 'заголовок Authorization');
  ok(a.calls.some(c => c.url.endsWith('contents/status/inbox')), 'запрошен листинг входящих');
  const tiles = [...a.d.querySelectorAll('.tile')].map(t => t.dataset.cat + '=' + t.querySelector('b').textContent).join(',');
  ok(tiles === 'work=1,wait=1,stuck=1,done=1', 'плитки: ' + tiles);
  ok(a.d.querySelectorAll('.task').length === 4, '4 задачи в списке');
  ok(a.d.querySelector('.task .steps') !== null, 'есть полоса этапов');
  ok(a.d.querySelector('b') === null || !a.d.querySelector('.task b'), 'HTML из названия не превращается в теги');
  ok(a.d.body.textContent.includes('<b>HTML</b>'), 'название с тегами показано как текст');
  ok(a.d.querySelectorAll('.task .b-type').length === 4 && /код · Sonnet/.test(a.d.querySelector('.task .b-type').textContent), 'значок типа и модели на каждой карточке (по умолчанию код · Sonnet)');
  ok(a.d.getElementById('send').disabled, 'кнопка отправки неактивна');
  ok(/не проверен на реальных файлах/.test(a.d.getElementById('app').textContent), 'пояснение про отправку');
  ok(a.d.body.textContent.includes('Готово, но есть открытые пункты'), 'готово с открытыми пунктами помечено');
  ok(a.d.body.textContent.includes('Во входящих ждут разбора: 1'), 'счётчик входящих (только .json)');
  // фильтр
  a.d.querySelector('.tile[data-cat=wait]').click();
  ok(a.d.querySelectorAll('.task').length === 1, 'фильтр «Ждёт тебя» оставляет 1 задачу');
  a.d.querySelector('.tile[data-cat=wait]').click();

  // 3. детали
  a.d.querySelector('.task[data-id=demo-wait]').click(); await tick(50);
  let txt = a.d.getElementById('app').textContent;
  ok(txt.includes('Ждёт тебя') && txt.includes('Зачем: Без ключа релиз не подписать.') && txt.includes('Справа вверху шестерёнка'), 'детали: инструкция how');
  ok([...a.d.querySelectorAll('ol.how a')].length === 1, 'ссылка только у шага со ссылкой');
  a.d.getElementById('back').click(); await tick(50);
  a.d.querySelector('.task[data-id=demo-stuck]').click(); await tick(50);
  txt = a.d.getElementById('app').textContent;
  ok(txt.includes('Сборка упала') && txt.includes('Починить импорт') && txt.includes('помощник давно не писал'), 'детали: причина остановки');
  ok(a.d.querySelector('script') === a.d.querySelectorAll('script')[0] && a.d.querySelectorAll('script').length === 1, 'вставки <script> из данных нет');
  ok(txt.includes('Место 2'), 'очередь показана');
  a.d.getElementById('back').click(); await tick(50);
  a.d.querySelector('.task[data-id=demo-work]').click(); await tick(300);
  txt = a.d.getElementById('app').textContent;
  ok(txt.includes('Собираю приложение') && txt.includes('модель sonnet'), 'детали: помощник, модель, действие');
  ok(txt.includes('норма 10 мин') && txt.includes('идёт 40 мин'), 'детали: время и норма этапов');
  ok(txt.includes('Не проверено на планшете') && txt.includes('Не проверено') && txt.includes('Недоработки') && txt.includes('Нужно установить'), 'три блока');
  ok(txt.includes('Шаг 1 <i>курсив</i>') && !a.d.querySelector('.gap i'), 'журнал загружен и выведен как текст');
  a.d.getElementById('back').click(); await tick(50);
  a.d.querySelector('.task[data-id=demo-done]').click(); await tick(50);
  txt = a.d.getElementById('app').textContent;
  ok(txt.includes('✗ не прошёл — фон остался светлым'), 'план проверки и статусы');
  ok(txt.includes('✓ Java') && txt.includes('Закрыто: поставлена'), 'закрытые пункты помечены');
  ok(txt.includes('Создай токен'), 'инструкция внутри пункта «Нужно установить»');
  ok(a.errors.length === 0, 'ошибок JS нет');

  // 4. забыть токен
  a.d.querySelector('.foot .btn').click(); await tick(50);
  ok(a.w.localStorage.getItem('okko-web-center-token') === null, 'токен удалён из localStorage');
  ok(!!a.d.getElementById('token'), 'снова экран ввода токена');
  a.w.close();

  // 5. ошибки
  for (const [status, re] of [[401, /401/], [403, /403/], [404, /404/]]) {
    a = await open({ token: 'github_pat_TESTTESTTESTTESTTEST', respond: () => ({ status, body: '' }) });
    ok(re.test(a.d.querySelector('.err').textContent), 'ошибка ' + status + ' показана понятно');
    a.w.close();
  }
  a = await open({ token: 'github_pat_TESTTESTTESTTESTTEST', respond: () => new Error('net') });
  ok(/Нет связи/.test(a.d.querySelector('.err').textContent), 'сетевая ошибка понятно');
  a.w.close();

  // 6. ввод токена
  a = await open({ respond: good });
  a.d.getElementById('token').value = 'коротко'; a.d.getElementById('save').click();
  ok(a.calls.length === 0 && /короткий/.test(a.d.getElementById('tokenmsg').textContent), 'короткий токен отклонён');
  a.d.getElementById('token').value = '  github_pat_ABCDEFGHIJKLMNOPQRSTUV  '; a.d.getElementById('save').click(); await tick(200);
  ok(a.w.localStorage.getItem('okko-web-center-token') === 'github_pat_ABCDEFGHIJKLMNOPQRSTUV', 'токен сохранён без пробелов');
  ok(a.d.querySelectorAll('.task').length === 4, 'после ввода токена виден список');
  a.w.close();

  console.log(`\n${total - fails}/${total} проверок прошло`);
  process.exit(fails ? 1 : 0);
})();
