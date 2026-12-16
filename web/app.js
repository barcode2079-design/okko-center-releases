/* Okko Центр, веб-версия. Данные читаются в браузере из приватного репозитория control-center
   по токену, который вводит сам пользователь (хранится только в localStorage). Без сборщиков. */
(function () {
  'use strict';
  var REPO = 'barcode2079-design/control-center';
  var API = 'https://api.github.com/repos/' + REPO + '/contents/';
  var TOKEN_KEY = 'okko-web-center-token';
  var TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
  var state = { data: null, inbox: null, error: null, loadedAt: null, filter: null, journal: {}, loading: false };

  /* ---------- вспомогательное ---------- */
  function h(tag, props) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      var v = props[k];
      if (v == null || v === false) continue;
      if (k === 'cls') e.className = v;
      else if (k === 'text') e.textContent = String(v);
      else if (k === 'on') for (var ev in v) e.addEventListener(ev, v[ev]);
      else if (k === 'href') { if (/^https:\/\//.test(String(v))) { e.setAttribute('href', v); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer'); } }
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x != null && x !== false) e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      else e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return e;
  }
  function getToken() { try { return (localStorage.getItem(TOKEN_KEY) || '').trim(); } catch (e) { return ''; } }
  function setToken(t) { try { localStorage.setItem(TOKEN_KEY, t.trim()); } catch (e) {} }
  function forgetToken() { try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} state.data = null; state.inbox = null; state.error = null; state.journal = {}; }
  function ago(iso) {
    if (!iso) return '';
    var t = Date.parse(iso); if (isNaN(t)) return '';
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'только что';
    if (m < 60) return m + ' мин назад';
    var hh = Math.floor(m / 60);
    if (hh < 24) return hh + ' ч назад';
    return Math.floor(hh / 24) + ' дн назад';
  }
  function mins(n) {
    if (n == null || isNaN(n)) return '';
    n = Math.round(n);
    return n >= 60 ? Math.floor(n / 60) + ' ч ' + (n % 60) + ' мин' : n + ' мин';
  }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function str(x) { return x == null ? '' : String(x); }

  /* ---------- состояние задачи ---------- */
  function cat(t) {
    if (t.status === 'done') return 'done';
    if (t.status === 'waiting') return 'wait';
    if (t.stall || t.block) return 'stuck';
    return 'work';
  }
  var CAT = { work: ['В работе', 'b-work'], wait: ['Ждёт тебя', 'b-wait'], stuck: ['Завис', 'b-stuck'], done: ['Готово', 'b-done'] };
  function openGaps(t) {
    var g = t.gaps || {}, n = 0;
    ['unverified', 'defects', 'install'].forEach(function (k) { arr(g[k]).forEach(function (i) { if (i.open !== false) n++; }); });
    return n;
  }

  /* ---------- загрузка ---------- */
  function errorFor(status) {
    if (status === 401) return 'GitHub не принял токен (ошибка 401). Скорее всего, токен просрочен или скопирован не полностью. Создай новый токен и вставь его заново.';
    if (status === 403) return 'У токена нет доступа (ошибка 403) или GitHub временно ограничил запросы. Проверь, что у токена есть право «Contents: Read-only» на репозиторий control-center, или подожди несколько минут.';
    if (status === 404) return 'GitHub не нашёл репозиторий или файл (ошибка 404). Чаще всего токен выдан не на тот репозиторий: при создании выбери «Only select repositories» и отметь control-center.';
    return 'GitHub ответил ошибкой ' + status + '. Попробуй обновить чуть позже.';
  }
  function gh(path, raw) {
    return fetch(API + path, { headers: { 'Accept': raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'Authorization': 'Bearer ' + getToken() } })
      .then(function (r) {
        if (!r.ok) { var e = new Error('http'); e.status = r.status; throw e; }
        return raw ? r.text() : r.json();
      });
  }
  function load() {
    if (!getToken()) { state.error = null; render(); return Promise.resolve(); }
    state.loading = true; renderChrome();
    return gh('status/status.json', true).then(function (txt) {
      var d;
      try { d = JSON.parse(txt); } catch (e) { var pe = new Error('parse'); pe.status = 0; pe.parse = true; throw pe; }
      state.data = d; state.error = null; state.loadedAt = new Date().toISOString();
      return gh('status/inbox', false).then(function (l) {
        state.inbox = arr(l).filter(function (f) { return /\.json$/.test(f.name || ''); }).length;
      }, function () { state.inbox = 0; });
    }).catch(function (e) {
      if (e.parse) state.error = 'Файл статуса прочитан, но он не разбирается как JSON. Возможно, Мак как раз его записывал — обнови через минуту.';
      else if (e.status) state.error = errorFor(e.status);
      else state.error = 'Нет связи с GitHub. Проверь интернет и нажми «Обновить». Если страница открыта в приватном режиме или блокировщике рекламы, попробуй без них.';
    }).then(function () { state.loading = false; render(); });
  }
  function loadJournal(t) {
    if (!t.journal || state.journal[t.id] !== undefined) return;
    state.journal[t.id] = null;
    gh(t.journal, true).then(function (txt) { state.journal[t.id] = JSON.parse(txt); }, function () { state.journal[t.id] = false; })
      .then(function () { if (route().id === t.id) render(); });
  }

  /* ---------- экраны ---------- */
  function route() { var m = /^#task\/(.+)$/.exec(location.hash); return m ? { id: decodeURIComponent(m[1]) } : { id: null }; }
  function renderChrome() {
    var r = route(), has = !!getToken();
    document.getElementById('back').hidden = !r.id;
    document.getElementById('refresh').hidden = !has;
    document.getElementById('refresh').disabled = state.loading;
    document.getElementById('refresh').textContent = state.loading ? 'Загружаю…' : 'Обновить';
    var up = document.getElementById('updated');
    up.textContent = state.data && state.data.updated_at ? 'данные: ' + ago(state.data.updated_at) : '';
    var title = 'Okko Центр';
    if (r.id && state.data) { var t = findTask(r.id); if (t) title = str(t.title); }
    document.getElementById('title').textContent = title;
  }
  function findTask(id) { return arr(state.data && state.data.tasks).filter(function (t) { return t.id === id; })[0]; }
  function render() {
    renderChrome();
    var app = document.getElementById('app');
    app.textContent = '';
    if (!getToken()) return app.appendChild(welcome());
    if (state.error) app.appendChild(errorCard());
    if (!state.data) { if (!state.error) app.appendChild(h('p', { cls: 'muted', text: 'Загружаю данные…' })); app.appendChild(footer()); return; }
    var r = route();
    if (r.id) { var t = findTask(r.id); app.appendChild(t ? detail(t) : h('div', { cls: 'card' }, h('p', { text: 'Такой задачи нет в данных (возможно, её удалили).' }))); }
    else app.appendChild(overview());
    app.appendChild(footer());
  }
  function errorCard() {
    return h('div', { cls: 'card err' }, h('h2', { text: 'Не получилось загрузить' }), h('p', { text: state.error }),
      state.data ? h('p', { cls: 'muted small', text: 'Ниже — последние данные, которые удалось получить раньше.' }) : null);
  }
  function footer() {
    return h('div', { cls: 'foot' }, h('button', { cls: 'btn', on: { click: function () { forgetToken(); location.hash = ''; render(); } }, text: 'Забыть токен' }));
  }
  function welcome() {
    var input = h('input', { type: 'password', id: 'token', placeholder: 'github_pat_…', autocomplete: 'off', 'aria-label': 'Токен GitHub' });
    var msg = h('p', { cls: 'muted small', id: 'tokenmsg' });
    function save() {
      var v = input.value.trim();
      if (v.length < 20) { msg.textContent = 'Токен слишком короткий — скопируй его целиком.'; return; }
      setToken(v); input.value = ''; load();
    }
    return h('div', null,
      h('div', { cls: 'card' }, h('h2', { text: 'Это Okko Центр в браузере' }),
        h('p', { text: 'Страница показывает те же задачи, что и приложение на телефоне. Данные лежат в закрытом репозитории на GitHub, поэтому нужен «ключ только на чтение» — токен. Создать его нужно один раз, это 2 минуты.' })),
      h('div', { cls: 'card' }, h('h2', { text: 'Как создать токен' }),
        h('ol', { cls: 'how' },
          h('li', null, 'Открой ', h('a', { href: TOKEN_URL, text: 'страницу создания токена' }), '. Если GitHub попросит пароль или код из почты — введи на этой же странице (ссылку из письма не нажимай).'),
          h('li', { text: 'В поле «Token name» впиши: okko-web-center. В «Expiration» выбери срок (например, 90 days).' }),
          h('li', { text: 'В «Repository access» выбери «Only select repositories» и отметь только control-center.' }),
          h('li', { text: 'Ниже раскрой «Repository permissions», найди «Contents» и справа поставь «Read-only». Больше ничего не меняй.' }),
          h('li', { text: 'Нажми зелёную кнопку «Generate token» внизу и скопируй показанный токен (он начинается с github_pat_; потом GitHub его не покажет).' }),
          h('li', { text: 'Вернись сюда, вставь токен в поле ниже и нажми «Показать задачи».' }))),
      h('div', { cls: 'card' }, h('h2', { text: 'Вставь токен' }), input,
        h('div', { cls: 'row' }, h('button', { cls: 'btn primary', id: 'save', on: { click: save }, text: 'Показать задачи' })),
        msg, h('p', { cls: 'muted small', text: 'Токен хранится только в этом браузере, на твоём устройстве. Кнопка «Забыть токен» удаляет его.' })));
  }
  function overview() {
    var d = state.data, tasks = arr(d.tasks), counts = { work: 0, wait: 0, stuck: 0, done: 0 };
    tasks.forEach(function (t) { counts[cat(t)]++; });
    var wrap = h('div');
    wrap.appendChild(h('p', { cls: 'muted small', text: 'Данные обновлены: ' + (ago(d.updated_at) || 'нет данных') + ' · страница обновляется раз в минуту' }));
    var tiles = h('div', { cls: 'tiles' });
    [['work', 'В работе'], ['wait', 'Ждёт тебя'], ['stuck', 'Завис'], ['done', 'Готово']].forEach(function (p) {
      tiles.appendChild(h('button', { cls: 'tile ' + p[0] + (state.filter === p[0] ? ' sel' : ''), 'data-cat': p[0],
        on: { click: function () { state.filter = state.filter === p[0] ? null : p[0]; render(); } } },
        h('b', { text: counts[p[0]] }), p[1]));
    });
    wrap.appendChild(tiles);
    var send = h('div', { cls: 'card' }, h('div', { cls: 'row' }, h('button', { cls: 'btn', id: 'send', disabled: true, text: 'Поставить задачу' }),
      h('span', { cls: 'muted small', text: 'Отправка отсюда пока выключена: формат входящих не проверен на реальных файлах. Задачи ставь голосом в приложении Okko Центр.' })));
    if (state.inbox) send.appendChild(h('p', { cls: 'small muted', text: 'Во входящих ждут разбора: ' + state.inbox }));
    wrap.appendChild(send);
    var list = tasks.filter(function (t) { return !state.filter || cat(t) === state.filter; });
    var order = { stuck: 0, wait: 1, work: 2, done: 3 };
    list.sort(function (a, b) { return order[cat(a)] - order[cat(b)] || str(b.updated_at).localeCompare(str(a.updated_at)); });
    if (!list.length) wrap.appendChild(h('p', { cls: 'muted', text: 'Здесь пока ничего нет.' }));
    list.forEach(function (t) { wrap.appendChild(taskCard(t)); });
    var act = arr(d.activity).slice(0, 8);
    if (act.length && !state.filter) {
      var c = h('div', { cls: 'card' }, h('h2', { text: 'Недавние события' }));
      act.forEach(function (a) { c.appendChild(h('div', { cls: 'gap' }, h('span', { cls: 'muted small', text: ago(a.at) + ' · ' + str(a.project) + ' — ' }), str(a.text))); });
      wrap.appendChild(c);
    }
    return wrap;
  }
  function stageBar(t) {
    var st = arr(t.stages), cur = t.stage || 0, bar = h('div', { cls: 'steps' });
    st.forEach(function (n, i) { bar.appendChild(h('i', { cls: t.status === 'done' || i < cur ? 'd' : (i === cur ? 'c' : ''), title: str(n) })); });
    return bar;
  }
  var TYPES = { code: 'код · Sonnet', check: 'проверка · Haiku', plan: 'план · Opus' };
  function badges(t) {
    var c = cat(t), row = h('div', { cls: 'row' }, h('span', { cls: 'badge ' + CAT[c][1], text: CAT[c][0] }));
    /* Тип задачи и модель — только показ: веб-страница читает репозиторий токеном «только чтение», сменить тип можно в приложении или командой type. */
    row.appendChild(h('span', { cls: 'badge b-type', 'data-type': TYPES[t.type] ? t.type : 'code', text: TYPES[t.type] || TYPES.code }));
    if (t.project) row.appendChild(h('span', { cls: 'muted small', text: t.project }));
    var og = openGaps(t);
    if (t.status === 'done' && og) row.appendChild(h('span', { cls: 'badge b-warn', text: 'Готово, но есть открытые пункты: ' + og }));
    else if (og) row.appendChild(h('span', { cls: 'badge b-warn', text: 'Открытых пунктов: ' + og }));
    return row;
  }
  function taskCard(t) {
    var st = arr(t.stages), cur = st[t.stage || 0];
    var b = h('button', { cls: 'task', 'data-id': t.id, on: { click: function () { location.hash = '#task/' + encodeURIComponent(t.id); } } },
      h('div', { cls: 't', text: t.title }), badges(t), stageBar(t));
    var line = t.status === 'done' ? 'Все этапы пройдены' : (cur ? 'Этап: ' + cur + ' (' + ((t.stage || 0) + 1) + ' из ' + st.length + ')' : '');
    if (line) b.appendChild(h('div', { cls: 'small muted', text: line }));
    if (t.status === 'waiting' && t.waiting_for) b.appendChild(h('div', { cls: 'small', text: 'Нужно: ' + t.waiting_for }));
    if (t.stall) b.appendChild(h('div', { cls: 'small lvl-red', text: str(t.stall.reason_text) }));
    else if (t.block) b.appendChild(h('div', { cls: 'small lvl-red', text: str(t.block.why) }));
    return b;
  }

  /* ---------- детали задачи ---------- */
  function section(title, kids, cls) { return h('div', { cls: 'card ' + (cls || '') }, h('h2', { text: title }), kids); }
  function detail(t) {
    var w = h('div');
    w.appendChild(h('div', { cls: 'card' }, h('div', { cls: 't', text: t.title }), badges(t),
      t.result ? h('p', { text: t.result }) : null,
      t.url ? h('p', null, h('a', { href: t.url, text: 'Открыть ссылку (коммит / релиз)' })) : null,
      h('p', { cls: 'muted small', text: 'Обновлено: ' + ago(t.updated_at) + (t.source ? ' · источник: ' + t.source : '') })));
    if (t.stall || t.block || t.over) {
      var k = h('div');
      if (t.stall) { k.appendChild(h('p', { text: 'Помощник завис: ' + str(t.stall.reason_text) })); if (t.stall.mac_action) k.appendChild(h('p', { cls: 'muted', text: 'Что делает Мак: ' + t.stall.mac_action })); }
      if (t.block) {
        k.appendChild(h('p', { text: 'Причина: ' + str(t.block.why) }));
        if (t.block.detail) k.appendChild(h('pre', { cls: 'log', text: t.block.detail }));
        if (t.block.unblock) k.appendChild(h('p', { text: 'Что разблокирует: ' + t.block.unblock }));
        if (t.block.who) k.appendChild(h('p', { text: 'Кто делает: ' + t.block.who }));
        if (t.block.until) k.appendChild(h('p', { text: 'До: ' + t.block.until }));
      }
      if (t.over) k.appendChild(h('p', { cls: 'lvl-' + str(t.over.level), text: 'Шаг идёт дольше нормы' + (t.over.reason ? ': ' + t.over.reason : '') + (t.over.doing ? ' — ' + t.over.doing : '') }));
      w.appendChild(section('Почему стоит', k, 'err'));
    }
    if (t.queue) w.appendChild(section('Очередь', h('p', { text: 'Место ' + t.queue.n + ' (' + str(t.queue.lane) + '). ' + str(t.queue.why) + (t.queue.waits_title ? ' Ждёт: ' + t.queue.waits_title : '') })));
    if (t.status === 'waiting' || t.how) w.appendChild(waitCard(t));
    w.appendChild(stagesCard(t));
    if (t.agent) w.appendChild(agentCard(t));
    if (t.test) w.appendChild(testCard(t.test));
    w.appendChild(gapsCard(t));
    w.appendChild(journalCard(t));
    return w;
  }
  function waitCard(t) {
    var c = h('div');
    if (t.waiting_for) c.appendChild(h('p', null, h('b', { text: t.waiting_for })));
    var how = t.how;
    if (how) {
      if (how.why) c.appendChild(h('p', { text: 'Зачем: ' + how.why }));
      c.appendChild(h('p', { text: how.required === false ? 'Обязательно сейчас: нет' + (how.required_note ? ' — ' + how.required_note : '') : 'Обязательно сейчас: да' + (how.required_note ? ' — ' + how.required_note : '') }));
      var ol = h('ol', { cls: 'how' });
      arr(how.steps).forEach(function (s) {
        ol.appendChild(h('li', null, str(s.text), s.url ? [' ', h('a', { href: s.url, text: '(открыть страницу)' })] : null, s.hint ? h('div', { cls: 'hint', text: s.hint }) : null));
      });
      c.appendChild(ol);
      if (how.after) c.appendChild(h('p', { text: 'Что будет потом: ' + how.after }));
    } else c.appendChild(h('p', { cls: 'muted', text: 'Инструкции у этого пункта нет.' }));
    return section('Ждёт тебя', c);
  }
  function stagesCard(t) {
    var c = h('div'), st = arr(t.stages), times = {};
    arr(t.stage_times).forEach(function (x) { times[x.stage] = x; });
    var clock = t.stage_clock;
    st.forEach(function (name, i) {
      var done = t.status === 'done' || i < (t.stage || 0), cur = i === (t.stage || 0) && t.status !== 'done';
      var x = times[name], extra = '';
      if (x && x.minutes != null) extra = mins(x.minutes) + (x.norm_min ? ' (норма ' + mins(x.norm_min) + ')' : '');
      var lvl = '';
      if (cur && clock && clock.stage === name) { extra = 'идёт ' + mins(clock.minutes) + (clock.norm_min ? ', норма ' + mins(clock.norm_min) : ''); lvl = ' lvl-' + str(clock.level); }
      else if (cur && !extra) { var m = arr(t.stage_log).filter(function (l) { return l.n === i; })[0]; if (m) extra = 'с ' + ago(m.at); }
      c.appendChild(h('div', { cls: 'stage' + (cur ? ' cur' : '') }, h('span', { text: done ? '✓' : (cur ? '▶' : '○') }), h('span', { cls: 'n', text: name }), h('span', { cls: 'small muted' + lvl, text: extra })));
    });
    return section('Этапы', c);
  }
  function agentCard(t) {
    var a = t.agent;
    return section('Помощник', h('div', null,
      h('p', { text: str(a.name) + (a.model ? ' · модель ' + a.model : '') + (a.where ? ' · ' + a.where : '') }),
      a.action ? h('p', { text: 'Сейчас: ' + a.action }) : null,
      h('p', { cls: 'muted small', text: 'Последний шаг: ' + (ago(a.last_step_at) || 'нет данных') })));
  }
  var TS = { pass: '✓ прошёл', fail: '✗ не прошёл', run: '… идёт', wait: '○ ждёт' };
  function testCard(te) {
    var c = h('div');
    c.appendChild(h('p', { text: 'Тестировщик: ' + str(te.agent) + (te.model ? ' (' + te.model + ')' : '') + ' · ' + str(te.state) + (te.action ? ' — ' + te.action : '') }));
    arr(te.plan).forEach(function (p) {
      c.appendChild(h('div', { cls: 'gap' }, h('b', { text: p.n + '. ' + str(p.do) }), h('div', { cls: 'small', text: 'Ждём: ' + str(p.expect) }),
        h('div', { cls: 'small', text: (TS[p.status] || str(p.status)) + (p.detail ? ' — ' + p.detail : '') })));
    });
    if (!arr(te.plan).length) c.appendChild(h('p', { cls: 'muted', text: 'План проверки пока не опубликован.' }));
    return section('Проверка', c);
  }
  function gapsCard(t) {
    var g = t.gaps || {}, w = h('div');
    [['unverified', 'Не проверено'], ['defects', 'Недоработки'], ['install', 'Нужно установить']].forEach(function (p) {
      var items = arr(g[p[0]]), c = h('div');
      if (!items.length) c.appendChild(h('p', { cls: 'muted small', text: 'Пусто.' }));
      items.forEach(function (i) {
        var open = i.open !== false;
        var row = h('div', { cls: 'gap ' + (open ? 'open' : 'closed') }, (open ? '' : '✓ ') + str(i.text));
        if (i.why) row.appendChild(h('div', { cls: 'hint', text: 'Почему: ' + i.why }));
        if (i.who) row.appendChild(h('div', { cls: 'hint', text: 'Кто: ' + i.who }));
        if (!open && i.closed_note) row.appendChild(h('div', { cls: 'hint', text: 'Закрыто: ' + i.closed_note }));
        if (open && i.how) {
          var ol = h('ol', { cls: 'how' });
          arr(i.how.steps).forEach(function (s) { ol.appendChild(h('li', null, str(s.text), s.url ? [' ', h('a', { href: s.url, text: '(открыть страницу)' })] : null, s.hint ? h('div', { cls: 'hint', text: s.hint }) : null)); });
          row.appendChild(ol); if (i.how.after) row.appendChild(h('div', { cls: 'hint', text: 'Потом: ' + i.how.after }));
        }
        c.appendChild(row);
      });
      w.appendChild(h('div', null, h('h2', { text: p[1] }), c));
    });
    return h('div', { cls: 'card' }, w);
  }
  function journalCard(t) {
    var c = h('div');
    if (!t.journal) c.appendChild(h('p', { cls: 'muted', text: 'Журнала у этой задачи нет.' }));
    else {
      loadJournal(t);
      var j = state.journal[t.id];
      if (j === undefined || j === null) c.appendChild(h('p', { cls: 'muted', text: 'Загружаю журнал…' }));
      else if (j === false) c.appendChild(h('p', { cls: 'muted', text: 'Журнал не удалось загрузить.' }));
      else {
        var steps = arr(j.steps).slice(-30);
        if (j.result) c.appendChild(h('p', { text: 'Итог: ' + j.result }));
        if (j.errors && j.errors.length) c.appendChild(h('p', { cls: 'lvl-red', text: 'Ошибки: ' + arr(j.errors).join('; ') }));
        steps.forEach(function (s) { c.appendChild(h('div', { cls: 'gap small', text: typeof s === 'string' ? s : JSON.stringify(s) })); });
        if (!steps.length && !j.result) c.appendChild(h('p', { cls: 'muted', text: 'В журнале пока пусто.' }));
      }
    }
    return section('Журнал', c);
  }

  /* ---------- запуск ---------- */
  function init() {
    document.getElementById('refresh').addEventListener('click', function () { load(); });
    document.getElementById('back').addEventListener('click', function () { location.hash = ''; });
    window.addEventListener('hashchange', render);
    render();
    if (getToken()) load();
    setInterval(function () { if (getToken() && !document.hidden) load(); }, 60000);
  }
  window.OkkoWeb = { cat: cat, load: load, render: render, state: state, TOKEN_KEY: TOKEN_KEY };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
