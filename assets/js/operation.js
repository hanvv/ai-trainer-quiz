/* 操作技能页：加载 operations.json，按模块筛选 / 搜索，展开查看试题单与评分细则 */
(function () {
  'use strict';

  /* JupyterLite 站点根地址：本地开发指向 8300，线上走同域 /lab */
  var JUPYTERLITE_BASE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    ? location.protocol + '//' + location.hostname + ':8300'
    : '/lab';
  /* 仅这三组的 notebook 可在浏览器运行；3.2 有 ipynb 但依赖 ONNX 不可跑；其余组无 ipynb */
  var RUNNABLE_PREFIXES = ['1.1.', '2.1.', '2.2.'];

  function runState(code) {
    if (RUNNABLE_PREFIXES.some(function (p) { return code.indexOf(p) === 0; })) return 'online';
    if (code.indexOf('3.2.') === 0) return 'onnx';
    return 'none';
  }

  var data = null;
  var activeGroup = '';
  var keyword = '';
  var openCodes = {};

  var el = {
    total: document.getElementById('opTotal'),
    rubric: document.getElementById('opRubric'),
    groups: document.getElementById('groupChips'),
    search: document.getElementById('opSearch'),
    list: document.getElementById('opList'),
    empty: document.getElementById('opEmpty')
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 把多行文本按行转成条目（保留原有编号） */
  function lines(text) {
    return String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function detailHtml(q) {
    var html = '<div class="op-detail">';

    html += '<div class="op-block"><h4>一、场地设备要求</h4><p>' + esc(q.equipment) + '</p></div>';
    html += '<div class="op-block"><h4>二、工作任务</h4>';
    lines(q.task).forEach(function (ln) { html += '<p>' + esc(ln) + '</p>'; });
    html += '</div>';
    html += '<div class="op-block"><h4>三、技能要求</h4><ul>';
    lines(q.skills).forEach(function (ln) { html += '<li>' + esc(ln) + '</li>'; });
    html += '</ul></div>';
    html += '<div class="op-block"><h4>四、质量指标</h4><ul>';
    lines(q.quality).forEach(function (ln) { html += '<li>' + esc(ln) + '</li>'; });
    html += '</ul></div>';

    if (q.rubric && q.rubric.length) {
      html += '<div class="op-block"><h4>五、评分细则（合计 ' + esc(q.total) + ' 分）</h4>';
      html += '<div class="op-table-wrap"><table class="op-table"><thead><tr>' +
        '<th>编号</th><th>配分</th><th>评分细则</th><th>规定 / 标称值</th>' +
        '</tr></thead><tbody>';
      q.rubric.forEach(function (r) {
        html += '<tr><td class="op-code">' + esc(r.id) + '</td>' +
          '<td class="op-pts">' + esc(r.points) + '</td>' +
          '<td>' + esc(r.desc) + '</td>' +
          '<td>' + esc(r.standard) + '</td></tr>';
      });
      html += '</tbody></table></div></div>';
    }

    html += '<div class="op-block"><h4>六、配套素材</h4>';
    if (q.assets && q.assets.length) {
      html += '<div class="op-assets">';
      q.assets.forEach(function (a) {
        var url = 'assets/operation/' + encodeURI(q.code) + '/' + a.split('/').map(encodeURIComponent).join('/');
        html += '<a class="op-asset" href="' + esc(url) + '" download>' +
          '<span class="op-asset-name">' + esc(a) + '</span><span class="op-asset-dl">下载 ↓</span></a>';
      });
      html += '</div>';
    } else {
      html += '<p class="hint">本题无轻量素材，请按试题单要求另行准备。</p>';
    }
    html += '</div>';

    html += '<div class="op-block"><h4>七、在线运行</h4>';
    var state = runState(q.code);
    if (state === 'none') {
      html += '<p class="hint">本题暂无可在线运行的 notebook，请下载素材后按试题单要求在本地完成。</p>';
    } else if (state === 'onnx') {
      html += '<p class="hint">本题依赖 ONNX 图像识别模型，浏览器暂不支持，请下载素材后在本地运行。</p>';
    } else {
      var nb = encodeURIComponent(q.code + '/' + q.code + '.ipynb');
      html += '<a class="op-run" target="_blank" rel="noopener" href="' +
        esc(JUPYTERLITE_BASE + '/notebooks/index.html?path=' + nb) + '">' +
        '<span class="op-run-icon">▶</span> 在浏览器中运行（Pyodide）</a>';
      html += '<p class="hint">首次打开需加载 Python 运行时与依赖包，待内核就绪后点 Run All。</p>';
    }
    html += '</div>';

    html += '</div>';
    return html;
  }

  function cardHtml(q) {
    var open = !!openCodes[q.code];
    return '<div class="card op-card' + (open ? ' open' : '') + '">' +
      '<button class="op-head" data-code="' + esc(q.code) + '" aria-expanded="' + open + '">' +
        '<span class="op-badge">' + esc(q.code) + '</span>' +
        '<span class="op-title">' + esc(q.name) + '</span>' +
        '<span class="op-meta">' + esc(q.groupName) + ' · ' + esc(q.duration) + ' · ' + esc(q.total) + ' 分' +
        '<small>' + (q.assets ? q.assets.length : 0) + ' 个素材</small></span>' +
        '<span class="op-arrow">' + (open ? '▲' : '▼') + '</span>' +
      '</button>' +
      '<div class="op-body"' + (open ? '' : ' hidden') + '>' + detailHtml(q) + '</div>' +
    '</div>';
  }

  function matched(q) {
    if (activeGroup && q.group !== activeGroup) return false;
    if (!keyword) return true;
    var hay = (q.code + ' ' + q.name + ' ' + q.groupName + ' ' + q.task).toLowerCase();
    return hay.indexOf(keyword) >= 0;
  }

  function renderGroups() {
    var counts = data.meta.groups;
    var names = data.meta.groupNames;
    var html = '<button class="chip' + (activeGroup === '' ? ' active' : '') + '" data-group="">全部 <small>' + data.meta.total + '</small></button>';
    Object.keys(counts).forEach(function (g) {
      html += '<button class="chip' + (activeGroup === g ? ' active' : '') + '" data-group="' + esc(g) + '">' +
        esc(g + ' ' + (names[g] || '')) + ' <small>' + counts[g] + '</small></button>';
    });
    el.groups.innerHTML = html;
  }

  function render() {
    var list = data.questions.filter(matched);
    el.empty.hidden = list.length > 0;
    el.list.innerHTML = list.map(cardHtml).join('');
  }

  function init() {
    UI.applyTheme();
    UI.bindThemeToggle();
    fetch('data/operations.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (json) {
        data = json;
        el.total.textContent = data.meta.total;
        el.rubric.textContent = data.questions.reduce(function (s, q) { return s + q.rubric.length; }, 0);
        renderGroups();
        render();
      })
      .catch(function (e) {
        el.list.innerHTML = '<div class="card"><p class="hint">操作题库加载失败：' + esc(e.message) + '</p></div>';
      });
  }

  el.groups.addEventListener('click', function (e) {
    var b = e.target.closest('[data-group]');
    if (!b) return;
    activeGroup = b.getAttribute('data-group');
    renderGroups();
    render();
  });

  el.search.addEventListener('input', function () {
    keyword = el.search.value.trim().toLowerCase();
    render();
  });

  el.list.addEventListener('click', function (e) {
    var b = e.target.closest('.op-head');
    if (!b) return;
    var code = b.getAttribute('data-code');
    openCodes[code] = !openCodes[code];
    render();
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
