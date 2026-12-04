/* 右栏指令的自定义卡片：从现成的积木里编一段流程，存下来，点一下就在模型上跑。

   积木只有四类，够拼出 Scratch 最基本的那种叙事：
     动作 —— 复用左右栏已有的动作库，名字与时长都从动作表里读；
     表情 —— 复用 faces.js 的那十六张脸，走 robot3d.setMood；
     等待 x 秒；
     循环 x 次 —— 肚子里还能再放积木，最多两层。
   最上面那块「开始」是帽子，不可删也不参与执行：脚本从它下面那一行起跑。

   编辑器是 Scratch 那种拖法：从右边调色板按住一枚积木拖进左边那条链，
   落到哪一格由一条指示线说了算；拖进循环肚子里就是嵌套，拖出左边界就回到外层，
   拖到底部的垃圾桶就是删除。已有的积木也能按住左侧那排点阵重新拎起来挪位置。
   点按仍然保留 —— 点调色板追加到选中位置之后，点块身选中它，
   这是触屏上唯一走得通的手势（面板要能滚动，不能从手指底下抢 touch-action）。

   执行是一条 async 链：动作等它自己的时长走完（读 getGestureInfo 的 duration），
   等待直接挂定时器，循环把肚子里那一段再跑 n 遍。每次新的触发都会掐掉上一条链
   （token 失效 + 把 sleep 提前唤醒 + stopGesture），所以连点两张卡不会叠在一起。

   存储仍是 primebotx:cards 这一个键：老记录（只有 type / name / brief）照样读得进来，
   补一个 id、blocks 当空数组。账号状态同步那边按整串取，不用改。 */
(function () {
  'use strict';

  var STORE = 'primebotx:cards';
  var MAX_RECORDS = 40;
  var MAX_BLOCKS = 40;
  var MAX_NEST = 2;          /* 循环最多套两层：再往里收，一行积木就只剩标签了 */
  var MAX_REPEAT = 20;
  var MIN_WAIT = 0.1;
  var MAX_WAIT = 30;
  var MAX_OPS = 1200;        /* 循环套循环时兜底：跑这么多步就当它卡住了 */
  var MOTION_FALLBACK = 3.4; /* 读不到时长时按这个估，和右栏那张卡的默认值一致 */

  /* 表情的中英名。faces.js 的 MOODS 只带英文 label，是个模块、拿不到；
     这里按 id 留一份对照，顺序无关，查不到就退回 id */
  var MOODS = [
    ['calm', '平静', 'Calm'],
    ['happy', '开心', 'Happy'],
    ['curious', '好奇', 'Curious'],
    ['wink', '眨眼', 'Wink'],
    ['focus', '专注', 'Focus'],
    ['alert', '警觉', 'Alert'],
    ['think', '思考', 'Think'],
    ['sleep', '睡意', 'Sleep'],
    ['angry', '生气', 'Angry'],
    ['sad', '难过', 'Sad'],
    ['scared', '害怕', 'Scared'],
    ['suspicious', '怀疑', 'Suspicious'],
    ['confused', '困惑', 'Confused'],
    ['proud', '得意', 'Proud'],
    ['shy', '害羞', 'Shy'],
    ['bored', '无聊', 'Bored'],
  ];

  var tpl = document.getElementById('sc-card');
  var edit = document.querySelector('[data-edit-only]');
  if (!tpl || !edit) return;

  var stack = edit.querySelector('[data-prog-stack]');
  var progMeta = edit.querySelector('[data-prog-meta]');
  var nameIn = edit.querySelector('[data-edit-name]');
  var briefIn = edit.querySelector('[data-edit-brief]');
  var promptIn = edit.querySelector('[data-edit-prompt]');
  var submit = edit.querySelector('[data-edit-add]');
  var reset = edit.querySelector('[data-edit-reset]');
  var typeBtns = Array.prototype.slice.call(edit.querySelectorAll('[data-edit-type]'));
  var submitLabel = submit ? submit.querySelector('.edit__label') : null;
  /* 这枚标签的字由 render 说了算（编到一半要变成「保存」），
     交回 i18n 之后切语言会被整段刷回 Add，先摘掉那个钩子 */
  if (submitLabel) submitLabel.removeAttribute('data-i18n');

  /* —— 语言 —— */

  function zh() {
    return (document.documentElement.lang || '').toLowerCase().indexOf('zh') === 0;
  }

  function tr(key, fallback) {
    var value = typeof window.t === 'function' ? window.t(key) : '';
    return value && value !== key ? value : fallback;
  }

  function fmt(seconds) {
    return seconds >= 10 ? String(Math.round(seconds)) : String(Math.round(seconds * 10) / 10);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* —— 数据 —— */

  var records = [];
  var seq = 0;

  function newId() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function clamp(value, lo, hi) {
    var n = Number(value);
    if (!isFinite(n)) return lo;
    return Math.min(hi, Math.max(lo, n));
  }

  function sanitizeBlocks(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (b) {
      if (!b || typeof b !== 'object') return;
      if (b.k === 'motion' && typeof b.id === 'string' && b.id) {
        out.push({k: 'motion', id: b.id});
      } else if (b.k === 'mood' && typeof b.id === 'string' && b.id) {
        out.push({k: 'mood', id: b.id});
      } else if (b.k === 'wait') {
        out.push({k: 'wait', s: Math.round(clamp(b.s, MIN_WAIT, MAX_WAIT) * 10) / 10});
      } else if (b.k === 'repeat') {
        out.push({
          k: 'repeat',
          n: Math.round(clamp(b.n, 1, MAX_REPEAT)),
          body: sanitizeBlocks(b.body),
        });
      }
    });
    return out.slice(0, MAX_BLOCKS);
  }

  function normalize(raw) {
    var type = raw.type === 'dialog' ? 'dialog' : 'action';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      type: type,
      name: String(raw.name).slice(0, 24),
      brief: typeof raw.brief === 'string' ? raw.brief.slice(0, 40) : '',
      prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 240) : '',
      blocks: type === 'action' ? sanitizeBlocks(raw.blocks) : [],
    };
  }

  function load() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { raw = []; }
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (r) {
      return r && typeof r === 'object' && (r.type === 'action' || r.type === 'dialog') &&
        typeof r.name === 'string' && r.name.trim();
    }).map(normalize).slice(0, MAX_RECORDS);
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(records)); } catch (e) {}
  }

  function byId(id) {
    for (var i = 0; i < records.length; i += 1) {
      if (records[i].id === id) return records[i];
    }
    return null;
  }

  function cloneBlocks(list) {
    return JSON.parse(JSON.stringify(list)).map(function tag(block) {
      block.uid = 'b' + (++seq);
      if (block.k === 'repeat') block.body.forEach(tag);
      return block;
    });
  }

  function countBlocks(list) {
    return list.reduce(function (n, b) {
      return n + 1 + (b.k === 'repeat' ? countBlocks(b.body) : 0);
    }, 0);
  }

  /* —— 动作与表情的候选 —— */

  var motionCache = null;

  function motionList() {
    var out = [];
    var seen = Object.create(null);
    function push(id, label, dur) {
      if (!id || seen[id]) return;
      seen[id] = 1;
      out.push({id: id, label: label || id, dur: Number(dur) || 0});
    }
    /* 模型就绪后动作表最全（还带时长）；没就绪就先读页面上的卡 ——
       手势页和 Action 组的卡在模块加载时就填好了名字，早于模型 */
    var api = window.robot3d;
    if (api && typeof api.getMotionCatalog === 'function') {
      try {
        api.getMotionCatalog().forEach(function (m) { push(m.id, m.label, m.duration); });
      } catch (e) {}
    }
    document.querySelectorAll(
      '[data-rail-view="shortcuts"] .sc[data-motion], [data-rail-view="shortcuts"] .sc[data-action-motion]'
    ).forEach(function (card) {
      var id = card.dataset.motion || card.dataset.actionMotion;
      var brief = card.querySelector('.sc__brief');
      var time = card.querySelector('.sc__time');
      push(id, brief ? brief.textContent.trim() : id, time ? parseFloat(time.textContent) : 0);
    });
    document.querySelectorAll('[data-rail-grid="gestures"] [data-motion]').forEach(function (card) {
      var label = card.querySelector('.motion__label');
      push(card.dataset.motion, label ? label.textContent.trim() : card.dataset.motion, 0);
    });
    motionCache = out;
    return out;
  }

  function motions() {
    return motionCache || motionList();
  }

  function motionDuration(id) {
    var api = window.robot3d;
    if (api && typeof api.getGestureInfo === 'function') {
      try {
        var info = api.getGestureInfo(id);
        if (info && info.duration) return info.duration;
      } catch (e) {}
    }
    for (var i = 0; i < motions().length; i += 1) {
      if (motions()[i].id === id && motions()[i].dur) return motions()[i].dur;
    }
    return 0;
  }

  function moodLabel(id) {
    var index = zh() ? 1 : 2;
    for (var i = 0; i < MOODS.length; i += 1) {
      if (MOODS[i][0] === id) return MOODS[i][index];
    }
    return id;
  }

  function estimate(list) {
    var total = 0;
    list.forEach(function (b) {
      if (b.k === 'motion') total += (motionDuration(b.id) || MOTION_FALLBACK) + 0.24;
      else if (b.k === 'mood') total += 0.18;
      else if (b.k === 'wait') total += b.s;
      else if (b.k === 'repeat') total += Math.max(1, b.n) * estimate(b.body);
    });
    return total;
  }

  /* —— 卡片 —— */

  function gridOf(type) {
    var group = document.querySelector('[data-rail-view="shortcuts"] .sc-group--' + type);
    return group ? group.querySelector('.sc-grid') : null;
  }

  function cardOf(id) {
    return document.querySelector('[data-rail-view="shortcuts"] .sc[data-program="' + id + '"]');
  }

  function renumber(grid) {
    if (!grid) return;
    Array.prototype.forEach.call(grid.children, function (card, i) {
      var id = card.querySelector('.sc__id');
      if (id) id.textContent = pad2(i + 1);
    });
  }

  function fill(card, rec) {
    if (!card) return;
    card.querySelector('.sc__brief').textContent = rec.name;
    card.querySelector('.sc__intro').textContent = rec.brief || '';
    var time = card.querySelector('.sc__time');
    var n = rec.type === 'action' ? countBlocks(rec.blocks) : 0;
    if (rec.type === 'action') {
      time.hidden = !n;
      time.textContent = n
        ? tr('rail.left.card.program', '{n} 块 · ≈{s}s')
          .replace('{n}', String(n)).replace('{s}', fmt(estimate(rec.blocks)))
        : '';
    } else {
      time.hidden = false;
      time.textContent = tr('rail.left.card.ask', '点一下直接提问');
    }
    card.setAttribute('aria-label', rec.name);
    var editBtn = card.querySelector('[data-sc-tool="edit"]');
    var delBtn = card.querySelector('[data-sc-tool="delete"]');
    if (editBtn) {
      editBtn.setAttribute('aria-label', tr('rail.left.tool.edit', '重编'));
      editBtn.setAttribute('title', tr('rail.left.tool.edit', '重编'));
    }
    if (delBtn && !delBtn.classList.contains('is-armed')) {
      delBtn.setAttribute('aria-label', tr('rail.left.tool.delete', '删除'));
      delBtn.setAttribute('title', tr('rail.left.tool.delete', '删除'));
    }
  }

  function buildCard(rec) {
    var card = tpl.content.firstElementChild.cloneNode(true);
    card.dataset.program = rec.id;
    /* 拖到机器人身上时，接卡仪式要一个动作来演；取流程里的第一个动作。
       没有动作的流程（纯等待 / 纯表情）就空着，仪式照样走 */
    var lead = firstMotion(rec.blocks);
    if (rec.type === 'action' && lead) card.dataset.ritualMotion = lead;

    fill(card, rec);
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');

    card.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('.sc__tool')) return;
      play(rec);
    });
    card.addEventListener('keydown', function (event) {
      if (event.target !== card) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      play(rec);
    });

    var editBtn = card.querySelector('[data-sc-tool="edit"]');
    if (editBtn) {
      editBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        startEdit(rec);
      });
    }
    var delBtn = card.querySelector('[data-sc-tool="delete"]');
    if (delBtn) {
      /* 删一张编了半天的卡不该只值一次误触：第一下只是「上膛」，
         2.4 秒内再点一下才真删，期间钮变成警示色 */
      delBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        if (!delBtn.classList.contains('is-armed')) {
          delBtn.classList.add('is-armed');
          delBtn.setAttribute('aria-label', tr('rail.left.tool.confirm', '再点一次删除'));
          delBtn.setAttribute('title', tr('rail.left.tool.confirm', '再点一次删除'));
          clearTimeout(delBtn.__armTimer);
          delBtn.__armTimer = setTimeout(function () {
            delBtn.classList.remove('is-armed');
            fill(card, rec);
          }, 2400);
          return;
        }
        clearTimeout(delBtn.__armTimer);
        removeRecord(rec, card);
      });
    }
    return card;
  }

  function firstMotion(list) {
    var found = '';
    (list || []).some(function (b) {
      if (b.k === 'motion') { found = b.id; return true; }
      if (b.k === 'repeat') { found = firstMotion(b.body); return !!found; }
      return false;
    });
    return found;
  }

  function removeRecord(rec, card) {
    records = records.filter(function (r) { return r.id !== rec.id; });
    save();
    var grid = card.parentElement;
    card.remove();
    renumber(grid);
    if (window.magnetRescan) window.magnetRescan();
    if (editingId() === rec.id) resetForm();
  }

  function reveal(card) {
    var rail = document.getElementById('rail-tools');
    if (!rail || !card) return;
    var item = rail.querySelector('.item[data-panel="Shortcuts"]');
    var body = rail.querySelector('[data-panel-body]');
    if (!item || !body) return;
    if (!rail.classList.contains('is-open') || body.dataset.view !== 'shortcuts') item.click();
    requestAnimationFrame(function () {
      if (card.scrollIntoView) card.scrollIntoView({block: 'nearest'});
    });
  }

  /* —— 执行 —— */

  var current = null;   /* 正在跑的那条链 {cancelled, wake, card} */

  function sleep(ms, ctx) {
    if (ctx.cancelled) return Promise.resolve();
    return new Promise(function (resolve) {
      var timer = setTimeout(done, Math.max(0, ms));
      function done() {
        clearTimeout(timer);
        if (ctx.wake === done) ctx.wake = null;
        resolve();
      }
      ctx.wake = done;
    });
  }

  function runBlock(block, ctx) {
    var api = window.robot3d;
    if (!api) return Promise.resolve();
    if (block.k === 'motion') {
      var ms = (motionDuration(block.id) || MOTION_FALLBACK) * 1000 + 240;
      try { api.playGesture(block.id); } catch (e) {}
      return sleep(ms, ctx);
    }
    if (block.k === 'mood') {
      if (typeof api.setMood === 'function') api.setMood(block.id);
      return sleep(180, ctx);
    }
    if (block.k === 'wait') return sleep(block.s * 1000, ctx);
    if (block.k === 'repeat') {
      var times = Math.max(1, Math.min(MAX_REPEAT, block.n | 0));
      var round = 0;
      function once() {
        if (ctx.cancelled || round >= times) return Promise.resolve();
        round += 1;
        return runList(block.body, ctx).then(once);
      }
      return once();
    }
    return Promise.resolve();
  }

  function runList(list, ctx) {
    return list.reduce(function (chain, block) {
      return chain.then(function () {
        if (ctx.cancelled) return null;
        ctx.ops += 1;
        if (ctx.ops > MAX_OPS) { ctx.cancelled = true; return null; }
        return runBlock(block, ctx);
      });
    }, Promise.resolve());
  }

  function whenRobot() {
    var api = window.robot3d;
    if (api && api.ready) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        window.removeEventListener('robot-ready', onReady);
        resolve(ok);
      }
      function onReady() { finish(true); }
      window.addEventListener('robot-ready', onReady);
      /* 模型 6.4MB，理论上一两秒就位；十几秒还没就位就别挂着了 */
      setTimeout(function () { finish(!!(window.robot3d && window.robot3d.ready)); }, 12000);
    });
  }

  function stopRun() {
    if (!current) return;
    var ctx = current;
    current = null;
    ctx.cancelled = true;
    if (ctx.wake) ctx.wake();
    if (ctx.card) ctx.card.classList.remove('is-on');
    var api = window.robot3d;
    if (api && typeof api.stopGesture === 'function') {
      try { api.stopGesture(); } catch (e) {}
    }
  }

  function play(rec, options) {
    if (rec.type === 'dialog') { ask(rec); return; }
    if (!rec.blocks || !rec.blocks.length) return;
    stopRun();

    var ctx = {cancelled: false, wake: null, ops: 0, card: cardOf(rec.id)};
    current = ctx;
    if (ctx.card) ctx.card.classList.add('is-on');

    /* 任何一块抛错都不该把卡片钉在点亮状态：链尾统一清场 */
    whenRobot().then(function (ready) {
      if (!ready || ctx.cancelled) return null;
      /* 从机器人手里接住的那张卡：仪式本身已经把它第一个动作演完了，
         这里跳过开头那个动作，别紧接着再摆一遍 */
      var list = options && options.skipLead && rec.blocks[0].k === 'motion'
        ? rec.blocks.slice(1)
        : rec.blocks;
      return runList(list, ctx);
    }).catch(function () {
      ctx.cancelled = true;
    }).then(function () {
      if (current === ctx) current = null;
      if (ctx.card) ctx.card.classList.remove('is-on');
    });
  }

  function ask(rec) {
    var text = (rec.prompt || rec.name || '').trim();
    var chat = window.primebotxChat;
    if (text && chat && typeof chat.send === 'function') chat.send(text);
    var card = cardOf(rec.id);
    if (!card) return;
    card.classList.add('is-on');
    clearTimeout(card.__askTimer);
    card.__askTimer = setTimeout(function () { card.classList.remove('is-on'); }, 900);
  }

  /* —— 编辑器 —— */

  var draft = newDraft();

  function newDraft() {
    /* slot 是插入点：插进哪个循环的肚子（parent，null 表示根列表）的第几格。
       以前用「选中哪块」间接表达落点，选中循环就等于插进它肚子里，选中末尾
       只能靠一条「追加到末尾」的虚线按钮；现在积木之间的空隙本身就是插入点，
       点哪一格就插哪一格，根的末尾、循环的第一格与最后一格都能直接点到 */
    return {kind: 'action', blocks: [], slot: {parent: null, index: 0}, prompt: '', editing: null};
  }

  function editingId() { return draft.editing; }

  function makeBlock(kind) {
    if (kind === 'motion') {
      var list = motions();
      return {k: 'motion', id: list.length ? list[0].id : 'dance'};
    }
    if (kind === 'mood') return {k: 'mood', id: 'happy'};
    if (kind === 'wait') return {k: 'wait', s: 1};
    return {k: 'repeat', n: 2, body: []};
  }

  /* 找一块积木、它所在的数组、以及它在数组里的位置与嵌套深度 */
  function find(list, uid, depth) {
    for (var i = 0; i < list.length; i += 1) {
      var block = list[i];
      if (block.uid === uid) return {block: block, list: list, index: i, depth: depth};
      if (block.k === 'repeat') {
        var hit = find(block.body, uid, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  /* 插入点落到真实数组上：slot.parent 指向某个循环块，就插它的肚子；
     指向 null 就是根列表。parent 被删掉、或 index 越界时收回可用范围 */
  function target() {
    var s = draft.slot || {parent: null, index: 0};
    var index = Math.max(0, s.index || 0);
    if (s.parent) {
      var hit = find(draft.blocks, s.parent, 0);
      if (hit && hit.block.k === 'repeat') {
        return {list: hit.block.body, index: Math.min(index, hit.block.body.length), depth: hit.depth + 1};
      }
    }
    return {list: draft.blocks, index: Math.min(index, draft.blocks.length), depth: 0};
  }

  /* 反查：这个数组是哪个循环的肚子 —— 空隙按钮只认得数组，写入 slot 时要换回 uid */
  function parentOf(list) {
    if (list === draft.blocks) return null;
    var found = null;
    (function walk(arr) {
      arr.forEach(function (b) {
        if (found || b.k !== 'repeat') return;
        if (b.body === list) { found = b.uid; return; }
        walk(b.body);
      });
    })(draft.blocks);
    return found;
  }

  function setSlot(parent, index) {
    draft.slot = {parent: parent || null, index: Math.max(0, index | 0)};
    render();
  }

  function addBlock(kind) {
    if (countBlocks(draft.blocks) >= MAX_BLOCKS) {
      warn(tr('rail.left.prog.full', '最多 40 块，删掉一块再加'));
      return;
    }
    var spot = target();
    /* 循环只认两层：再往里塞，一行积木就只剩标签，缩进也快贴到栏边了。
       普通积木不受这条管，第三层放个等待或表情仍然读得清 */
    if (kind === 'repeat' && spot.depth >= MAX_NEST) {
      warn(tr('rail.left.prog.deep', '循环最多套两层'));
      return;
    }
    var block = makeBlock(kind);
    block.uid = 'b' + (++seq);
    spot.list.splice(spot.index, 0, block);
    /* 插入点跟在刚放下的那块后面，连着点按钮就是一条自上而下的链 */
    draft.slot = {parent: parentOf(spot.list), index: spot.index + 1};
    render();
    var node = stack.querySelector('[data-uid="' + block.uid + '"]');
    if (node && node.scrollIntoView) {
      requestAnimationFrame(function () { node.scrollIntoView({block: 'nearest'}); });
    }
  }

  function removeBlock(uid) {
    var hit = find(draft.blocks, uid, 0);
    if (!hit) return;
    var spot = target();
    hit.list.splice(hit.index, 1);
    /* 插入点跟着数组动：删掉的是它所在循环，就退回根；删的是它前面那一块，
       下标减一，落点仍然停在原来那一条缝上 */
    if (draft.slot.parent === uid) draft.slot = {parent: null, index: 0};
    else if (spot.list === hit.list && spot.index > hit.index) draft.slot.index -= 1;
    render();
  }

  function warn(text) {
    if (!progMeta) return;
    progMeta.textContent = text;
    progMeta.classList.add('is-warn');
    clearTimeout(progMeta.__warnTimer);
    progMeta.__warnTimer = setTimeout(function () {
      progMeta.classList.remove('is-warn');
      renderMeta();
    }, 2200);
  }

  /* 空隙：两块之间那一格 8px 的缝，也是列表首尾的插入点。
     平时几乎看不见，指上去浮出一条细线；当前落点那一格常亮成实线加圆头。
     按钮只负责写 slot —— 具体插进哪个数组、第几格由 target() 反查 */
  function gapEl(parent, index, active) {
    var gap = document.createElement('button');
    gap.type = 'button';
    gap.className = 'prog__gap';
    if (active) gap.classList.add('is-slot');
    gap.setAttribute('aria-label', parent
      ? tr('rail.left.prog.insert.in', '插入到循环里')
      : tr('rail.left.prog.insert.here', '插入到这里'));
    gap.addEventListener('click', function (event) {
      event.stopPropagation();
      /* 拖完松手补上来的那一下 click 不算数，别把刚放好的落点又挪走 */
      if (Date.now() < swallowClickUntil) return;
      setSlot(parent, index);
    });
    return gap;
  }

  function blockTag(kind) {
    if (kind === 'motion') return tr('rail.left.block.motion', '动作');
    if (kind === 'mood') return tr('rail.left.block.mood', '表情');
    if (kind === 'wait') return tr('rail.left.block.wait', '等待');
    return tr('rail.left.block.repeat', '循环');
  }

  function optionsFor(kind) {
    if (kind === 'mood') {
      var index = zh() ? 1 : 2;
      return MOODS.map(function (m) { return {id: m[0], label: m[index]}; });
    }
    return motions().map(function (m) { return {id: m.id, label: m.label}; });
  }

  function renderBlock(block, depth, parentUid, index, isSel) {
    var wrap = document.createElement('div');
    wrap.className = 'prog__node';
    wrap.dataset.uid = block.uid;
    wrap.dataset.kind = block.k;

    var row = document.createElement('div');
    row.className = 'prog__b';
    row.dataset.kind = block.k;
    row.dataset.uid = block.uid;
    row.setAttribute('role', 'listitem');
    row.setAttribute('tabindex', '0');
    if (isSel) {
      row.classList.add('is-sel');
      row.setAttribute('aria-current', 'true');
    }
    row.setAttribute('aria-label', blockTag(block.k));

    var tag = document.createElement('span');
    tag.className = 'prog__tag';
    tag.textContent = blockTag(block.k);
    row.appendChild(tag);
    /* 没有单独的抓手表意了：整行（除了下拉框、数字框、删除钮）都能按住拖。
       指针停在块身上就是 grab，按下去拎起来 —— 那几处控件自己会拦下 pointerdown，
       所以调参数与拖积木不会互相抢 */

    if (block.k === 'motion' || block.k === 'mood') {
      var pick = document.createElement('select');
      pick.className = 'prog__pick';
      pick.setAttribute('aria-label', blockTag(block.k));
      var options = optionsFor(block.k);
      var known = false;
      options.forEach(function (option) {
        var node = document.createElement('option');
        node.value = option.id;
        node.textContent = option.label;
        if (option.id === block.id) known = true;
        pick.appendChild(node);
      });
      /* 动作表里暂时没有这一项（旧卡、或模型还没就绪）也得让它看得见，
         否则下拉框会静默跳到第一项，一存就把原值改掉了 */
      if (!known) {
        var fallback = document.createElement('option');
        fallback.value = block.id;
        fallback.textContent = block.k === 'mood' ? moodLabel(block.id) : block.id;
        pick.insertBefore(fallback, pick.firstChild);
      }
      pick.value = block.id;
      row.appendChild(pick);
      /* 动作后面跟一枚时长：调顺序、挑循环体的时候，「哪个动作拖得长」
         比名字更有用。表情不占时间，就不给这枚数 */
      if (block.k === 'motion') {
        var dur = document.createElement('span');
        dur.className = 'prog__dur';
        dur.textContent = fmt(motionDuration(block.id) || MOTION_FALLBACK) + 's';
        pick.addEventListener('change', function () {
          block.id = pick.value;
          dur.textContent = fmt(motionDuration(block.id) || MOTION_FALLBACK) + 's';
          renderMeta();
        });
        row.appendChild(dur);
      } else {
        pick.addEventListener('change', function () {
          block.id = pick.value;
          renderMeta();
        });
      }
    } else {
      var num = document.createElement('input');
      num.className = 'prog__num';
      num.type = 'number';
      num.inputMode = 'decimal';
      if (block.k === 'wait') {
        num.min = String(MIN_WAIT);
        num.max = String(MAX_WAIT);
        num.step = '0.1';
        num.value = String(block.s);
      } else {
        num.min = '1';
        num.max = String(MAX_REPEAT);
        num.step = '1';
        num.value = String(block.n);
      }
      num.setAttribute('aria-label', blockTag(block.k));
      /* 输入过程中不重画整棵栈（会丢焦点），只把值收进对象、更新下面那行统计；
         失焦时再把越界的值夹回去 */
      num.addEventListener('input', function () {
        if (block.k === 'wait') block.s = clamp(num.value, MIN_WAIT, MAX_WAIT);
        else block.n = Math.round(clamp(num.value, 1, MAX_REPEAT));
        renderMeta();
      });
      num.addEventListener('blur', function () {
        num.value = String(block.k === 'wait' ? block.s : block.n);
      });
      row.appendChild(num);

      var unit = document.createElement('span');
      unit.className = 'prog__unit';
      unit.textContent = block.k === 'wait'
        ? tr('rail.left.unit.sec', '秒')
        : tr('rail.left.unit.times', '次');
      row.appendChild(unit);
    }

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'prog__del';
    del.setAttribute('aria-label', tr('rail.left.block.remove', '删除这块'));
    del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M6 6l12 12M18 6 6 18"/></svg>';
    del.addEventListener('click', function (event) {
      event.stopPropagation();
      removeBlock(block.uid);
    });
    row.appendChild(del);

    /* 点块身（不是里面的控件）= 把插入点挪到它下面那一格，接着长就从这儿往下接 */
    row.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('select, input, button')) return;
      if (Date.now() < swallowClickUntil) return;
      setSlot(parentUid, index + 1);
    });
    row.addEventListener('focus', function () {
      var s = draft.slot || {};
      if ((s.parent || null) === (parentUid || null) && s.index === index + 1) return;
      /* 只挪插入点与高亮、不重画：重画会把焦点从这一行上摘掉，键盘就没法接着走 */
      draft.slot = {parent: parentUid || null, index: index + 1};
      Array.prototype.forEach.call(stack.querySelectorAll('.prog__b.is-sel'), function (node) {
        node.classList.remove('is-sel');
        node.removeAttribute('aria-current');
      });
      row.classList.add('is-sel');
      row.setAttribute('aria-current', 'true');
    });

    wrap.appendChild(row);

    if (block.k === 'repeat') {
      var body = document.createElement('div');
      body.className = 'prog__body';
      /* 拖放要按 DOM 反查数据数组：渲染时把这一层的数组和深度挂在容器上，
         落点算出来就能直接 splice，不用再拿 index 去树里找一遍 */
      body.__blocks = block.body;
      body.__depth = depth + 1;
      wrap.appendChild(body);
      renderList(block.body, body, depth + 1, block.uid);
      /* C 形积木的底边：把循环肚子收口，一眼看出这块到哪里结束 */
      var cap = document.createElement('div');
      cap.className = 'prog__cap';
      cap.setAttribute('aria-hidden', 'true');
      wrap.appendChild(cap);
    }
    return wrap;
  }

  /* 一个列表 = 一串空隙与积木交替：缝 0、块 0、缝 1、块 1 …… 缝 n。
     首尾两条缝就是列表的头与尾（根的末尾不再需要那条「追加到末尾」的按钮），
     当前落点落在哪条缝上，哪条缝就亮成实线 */
  function renderList(list, host, depth, parentUid) {
    var spot = target();
    var active = spot.list === list ? spot.index : -1;

    if (!list.length) {
      host.appendChild(gapEl(parentUid, 0, active === 0));
      return;
    }
    list.forEach(function (block, i) {
      if (i === 0) host.appendChild(gapEl(parentUid, 0, active === 0));
      host.appendChild(renderBlock(block, depth, parentUid, i, active === i + 1));
      host.appendChild(gapEl(parentUid, i + 1, active === i + 1));
    });
  }

  function renderMeta() {
    if (!progMeta) return;
    progMeta.classList.remove('is-warn');
    /* 重编一张卡时得让人知道现在改的是哪张：提交钮已经变成「保存」，
       这一行再补一句「编辑中」，两处一起说清 */
    var prefix = draft.editing ? tr('rail.left.prog.editing', '编辑中 · ') : '';
    var n = countBlocks(draft.blocks);
    if (!n) {
      /* 空列表时不再挂操作提示，把这一行留空 */
      progMeta.textContent = '';
      return;
    }
    progMeta.textContent = prefix + tr('rail.left.prog.meta', '{n} 块 · 预计 {s}s')
      .replace('{n}', String(n)).replace('{s}', fmt(estimate(draft.blocks)));
  }

  function render() {
    if (!stack) return;
    edit.dataset.editKind = draft.kind;
    stack.textContent = '';

    var hat = document.createElement('div');
    hat.className = 'prog__hat';
    hat.textContent = tr('rail.left.block.start', '开始');
    stack.appendChild(hat);

    var root = document.createElement('div');
    root.className = 'prog__list';
    root.setAttribute('role', 'list');
    root.__blocks = draft.blocks;
    root.__depth = 0;
    stack.appendChild(root);
    renderList(draft.blocks, root, 0, null);

    /* 拖拽用的两件家具：落点指示线跟着指针走，垃圾桶只在拖起来时才现身 */
    var slotLine = document.createElement('div');
    slotLine.className = 'prog__slot';
    slotLine.setAttribute('aria-hidden', 'true');
    stack.appendChild(slotLine);

    var bin = document.createElement('div');
    bin.className = 'prog__trash';
    bin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M4 7h16M9 7V5h6v2M6.5 7l1 13h9l1-13"/></svg>' +
      '<span></span>';
    bin.lastChild.textContent = tr('rail.left.prog.trash', '拖到这里删除');
    stack.appendChild(bin);

    renderMeta();
    if (submitLabel) {
      submitLabel.textContent = draft.editing
        ? tr('rail.left.save', '保存')
        : tr('rail.left.add', 'Add');
    }
  }

  /* —— 拖拽：Scratch 式的手感 ——
     按在调色板的胶囊上往外拖，或者按住已有的积木拖走，落点由一条指示线说了算：
     线落在两块之间就当插入，落进循环肚子里就是嵌套，拖到垃圾桶就是删除。
     这里不用 HTML5 drag&drop —— 它拖起来的是浏览器那张半透明快照，放下之前
     也读不到指针相对每块积木的位置，做不出「贴到哪一格」。
     触屏仍只保留点按追加：面板本身要能滚动，从手指底下抢走 touch-action
     会把整个编辑页锁死，得不偿失。 */

  var drag = null;              /* {kind, uid, origin, x0, y0, active, ghost, slot} */
  var swallowClickUntil = 0;    /* 拖完松手会再补一个 click，别让它顺手又追加一块 */

  function progRoot() { return edit.querySelector('.prog'); }

  function blockNodes(list) {
    return Array.prototype.filter.call(list.children, function (node) {
      return node.classList && node.classList.contains('prog__node');
    });
  }

  function nodeOf(uid) {
    return stack.querySelector('.prog__node[data-uid="' + uid + '"]');
  }

  /* 所有能接积木的容器：根列表 + 每个循环的肚子 */
  function dropLists() {
    var out = [];
    var root = stack.querySelector('.prog__list');
    if (root && root.__blocks) out.push(root);
    Array.prototype.forEach.call(stack.querySelectorAll('.prog__body'), function (body) {
      if (body.__blocks) out.push(body);
    });
    return out;
  }

  function makeGhost(kind, row) {
    var ghost = document.createElement('div');
    ghost.className = 'prog__ghost';
    ghost.dataset.kind = kind;
    var text = blockTag(kind);
    if (row) {
      var pick = row.querySelector('.prog__pick');
      if (pick && pick.selectedIndex >= 0) {
        text = pick.options[pick.selectedIndex].textContent;
      }
    }
    ghost.textContent = text;
    document.body.appendChild(ghost);
    return ghost;
  }

  function moveGhost(event) {
    if (!drag.ghost) return;
    drag.ghost.style.left = (event.clientX + 14) + 'px';
    drag.ghost.style.top = (event.clientY - 14) + 'px';
    /* 拖到编辑区上下沿时替用户滚一下：链长了以后不可能靠一次拖直接到底。
       积木栈自己是滚动区（面板 1.25 倍之后它才拿到那块高度），靠近它的上下沿
       就先滚它；栈已经到头了，再让外层字段区跟着滚 */
    var scrollers = [stack, edit.querySelector('.edit__fields')];
    for (var i = 0; i < scrollers.length; i += 1) {
      var scroller = scrollers[i];
      if (!scroller) continue;
      var rect = scroller.getBoundingClientRect();
      var step = 0;
      if (event.clientY < rect.top + 40) step = -12;
      else if (event.clientY > rect.bottom - 40) step = 12;
      if (!step) continue;
      var before = scroller.scrollTop;
      scroller.scrollTop += step;
      if (scroller.scrollTop !== before) return;
    }
  }

  function activateDrag(event) {
    var row = drag.origin && drag.origin.classList.contains('prog__b') ? drag.origin : null;
    drag.active = true;
    drag.ghost = makeGhost(drag.kind, row);
    var root = progRoot();
    if (root) root.classList.add('is-dragging');
    if (row) row.classList.add('is-source');
    moveGhost(event);
  }

  /* 找最近的落点：逐个容器量出每一格的上沿，取离指针最近的那格。
     指针离积木区太远就不认 —— 松开等于取消，而不是悄悄接到末尾 */
  function computeSlot(x, y) {
    var bounds = stack.getBoundingClientRect();
    if (y < bounds.top - 32 || y > bounds.bottom + 48) return null;
    var best = null;
    dropLists().forEach(function (list) {
      if (drag.uid) {
        var src = nodeOf(drag.uid);
        /* 不能把一块循环塞进它自己的肚子里 */
        if (src && (list === src || src.contains(list))) return;
      }
      var rect = list.getBoundingClientRect();
      if (x < rect.left - 28 || x > rect.right + 28) return;
      var nodes = blockNodes(list);
      var marks = [];
      if (!nodes.length) {
        marks.push({index: 0, y: rect.top + 1});
      } else {
        nodes.forEach(function (node, i) {
          var box = node.getBoundingClientRect();
          if (i === 0) marks.push({index: 0, y: box.top});
          marks.push({index: i + 1, y: box.bottom + 1});
        });
      }
      marks.forEach(function (mark) {
        var dist = Math.abs(mark.y - y);
        var depth = list.__depth || 0;
        if (!best || dist < best.dist - 1 ||
            (dist < best.dist + 1 && depth > (best.list.__depth || 0))) {
          best = {list: list, index: mark.index, y: mark.y, dist: dist};
        }
      });
    });
    return best;
  }

  function binRect() {
    var bin = stack.querySelector('.prog__trash');
    return bin ? bin.getBoundingClientRect() : null;
  }

  function overBin(x, y) {
    var rect = binRect();
    if (!rect) return false;
    return x >= rect.left - 6 && x <= rect.right + 6 && y >= rect.top - 6 && y <= rect.bottom + 6;
  }

  function showSlot(slot, x, y) {
    var line = stack.querySelector('.prog__slot');
    if (line) {
      if (!slot) {
        line.classList.remove('is-on');
      } else {
        var base = stack.getBoundingClientRect();
        var rect = slot.list.getBoundingClientRect();
        line.style.top = (slot.y - base.top - 1) + 'px';
        line.style.left = (rect.left - base.left + 2) + 'px';
        line.style.width = Math.max(24, rect.width - 4) + 'px';
        line.dataset.kind = drag.kind;
        line.classList.add('is-on');
      }
    }
    var bin = stack.querySelector('.prog__trash');
    if (bin) bin.classList.toggle('is-hot', overBin(x, y));
  }

  function finishDrag() {
    if (drag && drag.ghost) drag.ghost.remove();
    var root = progRoot();
    if (root) root.classList.remove('is-dragging');
    var bin = stack.querySelector('.prog__trash');
    if (bin) bin.classList.remove('is-hot');
    var line = stack.querySelector('.prog__slot');
    if (line) line.classList.remove('is-on');
    swallowClickUntil = Date.now() + 320;
    drag = null;
  }

  function applyDrop(slot, x, y) {
    var toBin = overBin(x, y);

    if (drag.uid) {
      var hit = find(draft.blocks, drag.uid, 0);
      if (!hit) return;
      if (toBin) { removeBlock(drag.uid); return; }
      if (!slot) return;
      /* 落在自己原来的位置：左边一格或右边一格都等于没动 */
      if (slot.list === hit.list && (slot.index === hit.index || slot.index === hit.index + 1)) return;
      var index = slot.index;
      hit.list.splice(hit.index, 1);
      if (slot.list === hit.list && index > hit.index) index -= 1;
      slot.list.__blocks.splice(index, 0, hit.block);
      /* 落点跟着被放到新位置的这块走，接着点按钮就往下接 */
      draft.slot = {parent: parentOf(slot.list), index: index + 1};
      render();
      return;
    }

    if (toBin || !slot) return;
    if (countBlocks(draft.blocks) >= MAX_BLOCKS) {
      warn(tr('rail.left.prog.full', '最多 40 块，删掉一块再加'));
      return;
    }
    if (drag.kind === 'repeat' && (slot.list.__depth || 0) >= MAX_NEST) {
      warn(tr('rail.left.prog.deep', '循环最多套两层'));
      return;
    }
    var block = makeBlock(drag.kind);
    block.uid = 'b' + (++seq);
    slot.list.__blocks.splice(slot.index, 0, block);
    draft.slot = {parent: parentOf(slot.list), index: slot.index + 1};
    render();
  }

  /* 按下的那一刻只记候选，动过 6px 才算拖 —— 否则一次普通的点按也会被当成拖拽，
     点按追加与点块选中这两个既有手势就全废了 */
  document.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'touch') return;
    if (typeof event.button === 'number' && event.button !== 0) return;
    var add = event.target.closest && event.target.closest('[data-prog-add]');
    var row = event.target.closest && event.target.closest('.prog__b');
    if (add) {
      drag = {
        kind: add.dataset.progAdd, uid: '', origin: add,
        x0: event.clientX, y0: event.clientY, active: false, ghost: null, slot: null,
      };
      return;
    }
    if (row && !event.target.closest('select, input, button')) {
      drag = {
        kind: row.dataset.kind, uid: row.dataset.uid, origin: row,
        x0: event.clientX, y0: event.clientY, active: false, ghost: null, slot: null,
      };
    }
  });

  window.addEventListener('pointermove', function (event) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.x0) + Math.abs(event.clientY - drag.y0) < 6) return;
      activateDrag(event);
    }
    event.preventDefault();
    moveGhost(event);
    drag.slot = computeSlot(event.clientX, event.clientY);
    showSlot(drag.slot, event.clientX, event.clientY);
  });

  window.addEventListener('pointerup', function (event) {
    if (!drag) return;
    if (!drag.active) { drag = null; return; }
    applyDrop(drag.slot, event.clientX, event.clientY);
    finishDrag();
  });

  window.addEventListener('pointercancel', function () {
    if (drag && drag.active) finishDrag();
    else drag = null;
  });

  function setKind(kind) {
    draft.kind = kind === 'dialog' ? 'dialog' : 'action';
    typeBtns.forEach(function (btn) {
      var on = btn.dataset.editType === draft.kind;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    edit.dataset.editKind = draft.kind;
    renderMeta();
  }

  function resetForm(focus) {
    draft = newDraft();
    if (nameIn) nameIn.value = '';
    if (briefIn) briefIn.value = '';
    if (promptIn) promptIn.value = '';
    setKind('action');
    render();
    if (focus && nameIn) nameIn.focus();
  }

  function startEdit(rec) {
    stopRun();
    var blocks = rec.type === 'action' ? cloneBlocks(rec.blocks) : [];
    draft = {
      kind: rec.type,
      blocks: blocks,
      /* 编辑已有卡片时插入点先落在末尾，接着添就是往后接，不会插进旧的中间 */
      slot: {parent: null, index: blocks.length},
      prompt: rec.prompt || '',
      editing: rec.id,
    };
    if (nameIn) nameIn.value = rec.name;
    if (briefIn) briefIn.value = rec.brief || '';
    if (promptIn) promptIn.value = rec.prompt || '';
    setKind(draft.kind);
    render();
    showEdit();
    var rail = document.getElementById('rail-tools');
    var body = rail && rail.querySelector('[data-panel-body]');
    if (body) body.scrollTop = 0;
  }

  function showEdit() {
    var rail = document.getElementById('rail-tools');
    if (!rail) return;
    var body = rail.querySelector('[data-panel-body]');
    var item = rail.querySelector('.item[data-panel="Edit"]');
    if (!item) return;
    if (!rail.classList.contains('is-open') || (body && body.dataset.view !== 'edit')) item.click();
  }

  function refreshCard(rec) {
    var card = cardOf(rec.id);
    var grid = gridOf(rec.type);
    if (!card || !grid) return;
    var old = card.parentElement;
    var fresh = buildCard(rec);
    card.replaceWith(fresh);
    if (fresh.parentElement !== grid) grid.appendChild(fresh);
    renumber(grid);
    if (old && old !== grid) renumber(old);
    if (window.magnetRescan) window.magnetRescan();
  }

  function commit() {
    if (!nameIn || !briefIn) return;
    var name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return; }
    var brief = briefIn.value.trim();
    var prompt = promptIn ? promptIn.value.trim() : '';

    if (draft.kind === 'action' && !draft.blocks.length) {
      warn(tr('rail.left.prog.need', '至少加一块积木'));
      return;
    }
    if (draft.kind === 'dialog' && !prompt) {
      warn(tr('rail.left.prog.needAsk', '写一句要问的话'));
      if (promptIn) promptIn.focus();
      return;
    }

    var rec = draft.editing ? byId(draft.editing) : null;
    if (rec) {
      rec.name = name;
      rec.brief = brief;
      rec.type = draft.kind;
      rec.blocks = draft.kind === 'action' ? sanitizeBlocks(draft.blocks) : [];
      rec.prompt = draft.kind === 'dialog' ? prompt : '';
      save();
      refreshCard(rec);
      reveal(cardOf(rec.id));
      resetForm(true);
      return;
    }

    if (records.length >= MAX_RECORDS) {
      warn(tr('rail.left.card.full', '最多 40 张卡，先删一张'));
      return;
    }

    rec = {
      id: newId(),
      type: draft.kind,
      name: name,
      brief: brief,
      prompt: draft.kind === 'dialog' ? prompt : '',
      blocks: draft.kind === 'action' ? sanitizeBlocks(draft.blocks) : [],
    };
    var grid = gridOf(rec.type);
    if (!grid) return;
    records.push(rec);
    save();
    var card = buildCard(rec);
    grid.appendChild(card);
    renumber(grid);
    if (window.magnetRescan) window.magnetRescan();
    reveal(card);
    resetForm(true);
  }

  /* —— 绑定 —— */

  typeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setKind(btn.dataset.editType);
      render();
    });
  });

  edit.querySelectorAll('[data-prog-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      /* 刚拖完松手补上来的那一下 click 不算数，不然会多出一块 */
      if (Date.now() < swallowClickUntil) return;
      addBlock(btn.dataset.progAdd);
    });
  });

  if (submit) submit.addEventListener('click', commit);
  if (reset) reset.addEventListener('click', function () { resetForm(true); });

  /* 输入框里回车即提交；积木里的数字框回车只失焦，不误发 */
  edit.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
    if (event.target.classList.contains('prog__num')) {
      event.preventDefault();
      event.target.blur();
      return;
    }
    event.preventDefault();
    commit();
  });

  document.addEventListener('langchange', function () {
    records.forEach(function (rec) { fill(cardOf(rec.id), rec); });
    render();
  });

  /* 模型就绪后动作表才最全（带真实时长）：重新拉一次候选，
     编辑器开着就重画一次下拉，卡片上那行预计时长也一起刷新 */
  window.addEventListener('robot-ready', function () {
    motionList();
    records.forEach(function (rec) { fill(cardOf(rec.id), rec); });
    if (railView() === 'edit') render();
  });

  function railView() {
    var rail = document.getElementById('rail-tools');
    var body = rail && rail.querySelector('[data-panel-body]');
    return body ? body.dataset.view : '';
  }

  /* 拖到机器人身上、接卡仪式走完：card_pickup 把卡片的 id 传出来。
     对话卡发那句话，动作卡整段流程从头跑（开头那个动作跳过，仪式刚演过） */
  window.addEventListener('primebotx-program-card', function (event) {
    var id = event.detail && event.detail.id;
    var rec = id ? byId(id) : null;
    if (rec) play(rec, {skipLead: true});
  });

  /* Esc 先停下正在跑的流程：右栏那一下会连带把面板收起，两件事不冲突 */
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') stopRun();
  });

  /* 点开 Edit 页时再拉一次动作候选：模型可能刚就绪、缓存还是空的 */
  document.addEventListener('click', function (event) {
    var item = event.target.closest && event.target.closest('.item[data-panel="Edit"]');
    if (!item) return;
    motionList();
    render();
  }, true);

  /* 首屏把存下来的卡片补回 DOM。magnet.js 在这之后才加载，
     它自己会把这些卡收进列表；后面新增的卡用它暴露的 rescan 补收 */
  records = load();
  records.forEach(function (rec) {
    var grid = gridOf(rec.type);
    if (grid) grid.appendChild(buildCard(rec));
  });
  renumber(gridOf('action'));
  renumber(gridOf('dialog'));

  render();
})();
