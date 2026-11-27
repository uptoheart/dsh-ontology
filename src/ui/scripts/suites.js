/* ═════════════════════════ Tab1 本体管理：套件列表 + 实体列表 ═════════════════════════ */
const NEW_FW_LS_KEY = 'dsh-new-suite-fw';

function populateFwNewSelect() {
  const sel = $('#fwNewSelect');
  if (!sel) return;
  const saved = localStorage.getItem(NEW_FW_LS_KEY) || 'hw-style-pcf';
  sel.innerHTML = FW_LIST.map(f =>
    `<option value="${esc(f.frameworkId)}">${esc(f.name)}（${esc(f.frameworkId)}）</option>`).join('');
  sel.value = FW_LIST.some(f => f.frameworkId === saved) ? saved : (FW_LIST[0]?.frameworkId || '');
}

async function loadSuites() {
  state.suites = await api('/api/suites');
  populateFwNewSelect();
  const sel = $('#suiteSelect');
  sel.innerHTML = state.suites.length
    ? '<option value="">— 未选择套件（浏览全局）—</option>' + state.suites.map(s => `<option value="${esc(s.suiteId)}">${esc(s.suiteId)} · ${esc(s.domain || '')}</option>`).join('')
    : '<option value="">— 暂无套件，可「新建空套件」或「导入文件夹」 —</option>';
  if (state.currentSuiteId && state.suites.some(s => s.suiteId === state.currentSuiteId)) sel.value = state.currentSuiteId;
  $('#cntSuites').textContent = state.suites.length;
  $('#suiteExtra').textContent = state.suites.length ? `${state.suites.length} 个` : '';
  renderSuites();
}

function renderSuites() {
  const box = $('#suiteList');
  if (!state.suites.length) {
    box.innerHTML = `<div class="empty-hint" style="height:200px"><div><div class="big">📦</div>暂无套件<br>点上方「➕ 新建空套件」或「📂 导入文件夹」</div></div>`;
    return;
  }
  box.innerHTML = state.suites.map(s => `
    <div class="suite-item ${s.suiteId === state.currentSuiteId ? 'selected' : ''}" data-sid="${esc(s.suiteId)}">
      <div class="si-name">${s.suiteId === state.currentSuiteId ? '<span class="check">✓</span>' : ''}${esc(s.suiteId)}
        <button class="si-del" data-sid="${esc(s.suiteId)}" title="删除套件">🗑</button>
      </div>
      <div class="si-meta">
        框架：<b>${esc(fwNameOf(s.frameworkId))}</b> · 核心领域：<b>${esc(s.domain || '—')}</b><br>
        <b>${s.entityCount ?? 0}</b> 实体 · <b>${s.relationCount ?? 0}</b> 关系 · 导入于 ${esc(fmtTime(s.importTime))}
      </div>
    </div>`).join('');
}

$('#suiteList').addEventListener('click', (e) => {
  const del = e.target.closest('.si-del');
  if (del) { deleteSuiteFlow(del.dataset.sid); return; }
  const item = e.target.closest('.suite-item');
  if (item) selectSuite(item.dataset.sid);
});

async function deleteSuiteFlow(suiteId) {
  if (!suiteId) return;
  if (!confirm(`确定删除套件「${suiteId}」？\n\n将删除：导入数据、访谈记录、大模型会话状态、关联流程图。`)) return;
  const delSource = confirm('是否同时删除 datasource 源文件？\n\n确定 = 一起删除（之后无法通过“重新导入”恢复）\n取消 = 保留源文件（仅从列表移除）');
  const wasCurrent = state.currentSuiteId === suiteId;
  try {
    const res = await api('/api/suites/' + encodeURIComponent(suiteId) + '?deleteSource=' + (delSource ? '1' : '0'), {
      method: 'DELETE',
    });
    if (wasCurrent) await deselectSuite();
    await loadSuites();
    if (wasCurrent) $('#suiteSelect').value = '';
    const extra = [res.removedFlowcharts ? `流程图 ${res.removedFlowcharts} 个` : '', res.removedSource ? '源文件夹已删除' : ''].filter(Boolean);
    toast(`已删除套件 ${suiteId}${extra.length ? '（' + extra.join('，') + '）' : '（源文件已保留）'}`, 'ok');
  } catch (err) {
    toast('删除套件失败：' + err.message, 'err');
  }
}

$('#suiteSelect').addEventListener('change', (e) => {
  const v = e.target.value;
  if (v) selectSuite(v); else deselectSuite();
});

async function selectSuite(suiteId) {
  if (!suiteId || suiteId === state.currentSuiteId) { if (suiteId) { $('#suiteSelect').value = suiteId; } return; }
  state.loading = true;
  try {
    // 先取套件 meta 解析锁定框架，再并行拉取框架相关数据
    const suite = await api('/api/suites/' + encodeURIComponent(suiteId));
    // 优先读 activeFrameworkId → frameworkId，缺省回退 LEGACY_DEFAULT_FW
    const fwId = suite?.meta?.activeFrameworkId
      || suite?.meta?.frameworkId
      || LEGACY_DEFAULT_FW;
    const frameworks = Array.isArray(suite?.meta?.frameworks) && suite.meta.frameworks.length
      ? suite.meta.frameworks
      : (suite?.meta?.frameworkId ? [suite.meta.frameworkId] : [fwId]);
    // 下拉框同步显示当前套件锁定的框架
    const fwSel = $('#fwNewSelect');
    if (fwSel && FW_LIST.some(f => f.frameworkId === fwId)) fwSel.value = fwId;
    state.currentSuiteId = suiteId;
    const [coverage, framework, dictionary] = await Promise.all([
      api('/api/coverage?suite=' + encodeURIComponent(suiteId) + '&framework=' + fwId),
      api('/api/frameworks/' + fwId),
      api('/api/dictionary?framework=' + fwId),
      loadInterviewScope(),
    ]);
    state.suite = suite;
    state.frameworks = frameworks;
    state.frameworkId = fwId;
    state.coverage = coverage;
    state.framework = framework;
    state.dictionary = dictionary;
    iv.selectedCode = null; iv.currentId = null;
    iv.treeExpanded = new Set(); iv.treeQuery = ''; iv.seeded = false;
    $('#ivTreeSearch').value = '';
    state.flatFw = flattenFramework(framework);
    state.entityFilter = { kind: '', keyword: '' };
    state.entityPage = 1;
    state.treeQuery = '';
    state.selectedNode = null;
    state.expanded = new Set();
    $('#treeSearch').value = '';
    $('#suiteSelect').value = suiteId;
    $('#cntEntities').textContent = suite.entities.length;
    updateTabLock();
    renderAll();
    renderSuiteFwSwitcher();
    toast(`已选择套件 ${suiteId}（${suite.entities.length} 实体）`, 'ok');
  } catch (err) {
    toast('加载套件失败：' + err.message, 'err');
  } finally {
    state.loading = false;
  }
}

/* 退出套件上下文：回到未分配桶模式（冷启动工作台），框架回退为全局缺省 */
async function deselectSuite() {
  if (!state.currentSuiteId) { $('#suiteSelect').value = ''; return; }
  state.currentSuiteId = null;
  state.suite = null;
  state.coverage = null;
  state.dictionary = null;
  state.frameworks = [];
  state.selectedNode = null;
  state.drawer = null;
  iv.selectedCode = null; iv.currentId = null;
  iv.treeExpanded = new Set(); iv.treeQuery = ''; iv.seeded = false;
  const ivSearch = $('#ivTreeSearch'); if (ivSearch) ivSearch.value = '';
  try {
    await ensureGlobalFramework();
    await Promise.all([loadInterviewScope(), loadGlobalProcessLinks()]);
  } catch (err) { toast('加载全局框架失败：' + err.message, 'err'); }
  $('#cntEntities').textContent = '';
  updateTabLock();
  renderAll();
  renderSuiteFwSwitcher();
  toast('已退出套件上下文，切换到浏览全局模式', 'ok');
}

async function refreshAll() {
  try {
    await loadSuites();
    if (state.currentSuiteId) {
      await selectSuiteForce(state.currentSuiteId);
    }
    toast('已刷新', 'ok');
  } catch (err) { toast('刷新失败：' + err.message, 'err'); }
}

async function selectSuiteForce(suiteId) {
  state.currentSuiteId = null;           // 强制重新加载
  await selectSuite(suiteId);
}

async function reimport() {
  const btn = $('#btnReimport');
  btn.disabled = true; btn.textContent = '⏳ 导入中…';
  try {
    const fwSel = $('#fwNewSelect');
    const result = await api('/api/suites/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true, framework: fwSel ? fwSel.value : undefined }),
    });
    const parts = [];
    if (result.updated?.length) parts.push('更新 ' + result.updated.join(', '));
    if (result.skipped?.length) parts.push('跳过 ' + result.skipped.length + ' 个');
    toast('重新导入完成：' + (parts.join('；') || '无变更'), 'ok');
    await loadSuites();
    if (state.currentSuiteId) await selectSuiteForce(state.currentSuiteId);
  } catch (err) {
    toast('导入失败：' + err.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = '📦 重新导入';
  }
}

$('#btnRefresh').addEventListener('click', refreshAll);
$('#btnReimport').addEventListener('click', reimport);

/* ─────────── 对话框辅助 ─────────── */
let activeDialog = null;   // 'create' | 'upload' | 'dialog' | null
let activeKeyHandler = null;

function fwOptionsHtml() {
  return FW_LIST.map(f => `<option value="${esc(f.frameworkId)}">${esc(f.name)}（${esc(f.frameworkId)}）</option>`).join('');
}

/* 把后端/网络错误翻译成具体的、可操作的中文提示 */
function explainUploadError(rawMsg) {
  const msg = String(rawMsg || '未知错误');
  if (/已存在同名目录/.test(msg)) {
    return {
      title: '套件 ID 冲突',
      detail: msg,
      hint: 'datasource 下已经有同名目录。请在上方「套件 ID」里换一个名字（例如加 -v2 后缀），或先删除已有目录再重试。',
    };
  }
  if (/suiteId 不合法/.test(msg)) {
    return {
      title: '套件 ID 不合法',
      detail: msg,
      hint: '套件 ID 只能包含字母、数字、-、_、.（首字符不能是 - 或 .），长度不超过 64。',
    };
  }
  if (/未找到可接受的文件/.test(msg)) {
    return {
      title: '目录里没有可导入的文件',
      detail: msg,
      hint: '导入只接受 .yaml / .yml（模型）和 .json（manifest），以及可选的 .md 说明文档；xlsx、图片等会被忽略。',
    };
  }
  if (/既没有 manifest JSON/.test(msg)) {
    return {
      title: '缺少 manifest',
      detail: msg,
      hint: '请在所选目录里放一个含 "model_type": "MANIFEST" 的 JSON（文件名任意），或至少放一个 .yaml 模型文件由系统自动生成。',
    };
  }
  if (/files 数组不能为空|files 数组必填/.test(msg)) {
    return { title: '没有收到文件', detail: msg, hint: '请重新点击「选择套件文件夹」并确认文件夹里有文件。' };
  }
  if (/Failed to fetch|NetworkError|ECONNREFUSED|fetch failed/i.test(msg)) {
    return {
      title: '无法连接插件服务',
      detail: msg,
      hint: '插件后端可能未启动或已退出。请在 IDE 中重启 dsh-ontology 插件后重试。',
    };
  }
  if (/YAMLException|missed comma|bad indentation|mapping values|flow collection|unexpected end/i.test(msg)) {
    return {
      title: 'YAML 语法错误',
      detail: msg,
      hint: '定位到具体行号后修正该 YAML（常见：花括号内 type: String[] 需写成 type: \'String[]\'），再点 📦 重新导入。',
    };
  }
  if (/unknown framework/.test(msg)) {
    return { title: '流程框架不存在', detail: msg, hint: '下拉框里的框架可能已被删除，重新选择一个框架后再导入。' };
  }
  return {
    title: '导入失败',
    detail: msg,
    hint: '可对照上方摘要检查文件是否齐全；若服务端刚更新，重启插件后再试。',
  };
}

function closeDialog() {
  const el = $('#dialogPanel');
  if (el) {
    el.classList.remove('show');
    setTimeout(() => { if (el && !el.classList.contains('show')) el.remove(); }, 180);
  }
  if (activeKeyHandler) { document.removeEventListener('keydown', activeKeyHandler); activeKeyHandler = null; }
  activeDialog = null;
}

function openDialog(html, name = 'dialog') {
  closeDialog();
  const el = document.createElement('div');
  el.id = 'dialogPanel';
  el.className = 'dialog-panel';
  el.innerHTML = html;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  // ESC 关闭 + overlay 点击关闭
  el.addEventListener('click', (e) => { if (e.target === el) closeDialog(); });
  activeDialog = name;
  activeKeyHandler = (e) => { if (e.key === 'Escape' && activeDialog) closeDialog(); };
  document.addEventListener('keydown', activeKeyHandler);
  return el;
}

/* ─────────── ➕ 新建空套件 ─────────── */
function openCreateSuiteDialog() {
  const el = openDialog(`
    <div class="dialog-head">
      <h3>➕ 新建空套件</h3>
      <button class="dialog-close" id="dlgCreateClose">✕</button>
    </div>
    <div class="dialog-body">
      <form class="dialog-form" id="dlgCreateForm" autocomplete="off">
        <div class="df-row">
          <label class="df-label">套件 ID（必填，字母/数字/-/_）</label>
          <input type="text" id="dlgCId" placeholder="例：crm-contract" value="">
          <div class="df-hint">datasource 目录名 + datastorage 索引键，创建后不可改。</div>
        </div>
        <div class="df-row">
          <label class="df-label">核心领域</label>
          <input type="text" id="dlgCDomain" placeholder="例：销售合同执行管理">
        </div>
        <div class="df-row">
          <label class="df-label">项目标识（可选）</label>
          <input type="text" id="dlgCProject" placeholder="例：contract-management">
        </div>
        <div class="df-row">
          <label class="df-label">缺省流程框架</label>
          <select id="dlgCFw">${fwOptionsHtml()}</select>
        </div>
        <div id="dlgCErr"></div>
      </form>
    </div>
    <div class="dialog-foot">
      <button class="btn" id="dlgCCancel">取消</button>
      <button class="btn primary" id="dlgCOk">✅ 创建</button>
    </div>`, 'create');
  el.querySelector('#dlgCreateClose').onclick = closeDialog;
  el.querySelector('#dlgCCancel').onclick = closeDialog;
  el.querySelector('#dlgCId').focus();
  const errBox = el.querySelector('#dlgCErr');
  el.querySelector('#dlgCOk').onclick = async () => {
    const suiteId = el.querySelector('#dlgCId').value.trim();
    const domain = el.querySelector('#dlgCDomain').value.trim();
    const project = el.querySelector('#dlgCProject').value.trim();
    const fwId = el.querySelector('#dlgCFw').value;
    errBox.innerHTML = '';
    try {
      const res = await api('/api/suites/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suiteId, domain, project: project || undefined, frameworkId: fwId }),
      });
      closeDialog();
      toast(`套件「${suiteId}」已创建`, 'ok');
      await loadSuites();
      await selectSuiteForce(suiteId);
    } catch (err) {
      errBox.innerHTML = `<div class="df-error">${esc(err.message)}</div>`;
    }
  };
  el.querySelector('#dlgCreateForm').onsubmit = (e) => { e.preventDefault(); el.querySelector('#dlgCOk').click(); };
}

/* ─────────── 📂 导入文件夹 ─────────── */
const UPLOAD_FW_KEY = 'dsh-upload-suite-fw';
function openUploadSuiteDialog() {
  const savedFw = localStorage.getItem(UPLOAD_FW_KEY) || FW_LIST[0]?.frameworkId || '';
  const el = openDialog(`
    <div class="dialog-head">
      <h3>📂 导入文件夹</h3>
      <button class="dialog-close" id="dlgUpClose">✕</button>
    </div>
    <div class="dialog-body">
      <div class="df-row">
        <label class="df-label">缺省流程框架</label>
        <select id="dlgUpFw">${fwOptionsHtml()}</select>
        <div class="df-hint">新套件使用此框架；已存在的套件保持原框架不变。</div>
      </div>
      <div class="df-row">
        <label class="df-label">套件 ID（必填，自动探测文件夹名，可改）</label>
        <input type="text" id="dlgUpSuiteId" placeholder="例：budget-control">
        <div class="df-hint">datasource 目录名 + 套件业务标识，创建后不可改。</div>
      </div>
      <div class="df-row">
        <label class="df-label">选择套件文件夹</label>
        <div class="upload-drop" id="dlgUpDrop">
          <div class="ud-icon">📂</div>
          <div class="ud-main">点击选择文件夹</div>
          <div class="ud-sub">含一组 YAML 模型文件 + 任意命名的 manifest JSON（支持 manifest-ctrl.json 等多 manifest 自动合并）</div>
          <input type="file" id="dlgUpInput" webkitdirectory directory multiple>
        </div>
      </div>
      <div id="dlgUpSummary"></div>
      <div id="dlgUpErr"></div>
    </div>
    <div class="dialog-foot">
      <button class="btn" id="dlgUpCancel">取消</button>
      <button class="btn primary" id="dlgUpOk" disabled>🔽 开始导入</button>
    </div>`, 'upload');

  const fwSel = el.querySelector('#dlgUpFw');
  fwSel.value = FW_LIST.some(f => f.frameworkId === savedFw) ? savedFw : (FW_LIST[0]?.frameworkId || '');
  const suiteIdInput = el.querySelector('#dlgUpSuiteId');
  const errBox = el.querySelector('#dlgUpErr');
  const summaryBox = el.querySelector('#dlgUpSummary');
  const okBtn = el.querySelector('#dlgUpOk');
  const drop = el.querySelector('#dlgUpDrop');
  const fileInput = el.querySelector('#dlgUpInput');

  let toUpload = null;   // { autoSuiteId, files, yamlCount }
  // autoSuiteId = webkitdirectory 前缀（用于裁剪文件路径），与用户最终填写的 suiteId 无关

  drop.onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    toUpload = null; summaryBox.innerHTML = ''; errBox.innerHTML = '';
    okBtn.disabled = true;
    if (!fileInput.files || fileInput.files.length === 0) return;
    const all = Array.from(fileInput.files);

    // 读取所有文件为文本
    const files = [];
    for (const f of all) {
      const rp = f.webkitRelativePath || f.name;
      if (!/\.(ya?ml|json|md)$/i.test(rp.split('/').pop() || rp)) continue;
      files.push({ path: rp, content: await f.text() });
    }

    // ── 扫描所有 manifest JSON ──
    const jsonFiles = files.filter(f => /\.json$/i.test(f.path));
    const manifests = [];   // [{ path, obj }]
    for (const f of jsonFiles) {
      try {
        const obj = JSON.parse(f.content);
        if (obj && typeof obj === 'object' && String(obj.model_type ?? '').toUpperCase() === 'MANIFEST') {
          manifests.push({ path: f.path, obj });
        }
      } catch { /* 跳过 */ }
    }
    manifests.sort((a, b) => {
      const ap = a.path.toLowerCase().split('/').pop();
      const bp = b.path.toLowerCase().split('/').pop();
      if (ap === 'manifest.json') return -1;
      if (bp === 'manifest.json') return 1;
      return a.path.localeCompare(b.path);
    });

    // ── 自动探测默认 suiteId（从文件路径首个目录段提取） ──
    let autoSuiteId = '';
    const anchor = manifests[0] || files.find(f => /\.ya?ml$/i.test(f.path));
    if (anchor) {
      const segs = anchor.path.split('/');
      if (segs.length >= 2) autoSuiteId = segs[0];
      else autoSuiteId = 'uploaded-suite-' + Date.now();
    }
    // 只在输入框为空时自动填入，保留用户可能的手动修改
    if (!suiteIdInput.value.trim()) suiteIdInput.value = autoSuiteId;

    // ── 裁剪文件路径：去掉自动探测的 suiteId/ 前缀 ──
    const trimmedFiles = files
      .map(f => ({ path: f.path.startsWith(autoSuiteId + '/') ? f.path.slice(autoSuiteId.length + 1) : f.path, content: f.content }))
      .filter(f => f.path.length > 0);

    const yamlFiles = trimmedFiles.filter(f => /\.ya?ml$/i.test(f.path));

    // ── 合并 manifest 信息（前端预览用） ──
    let mergedDeclared = [];
    let domain = '';
    let manifestListHtml = '';

    if (manifests.length === 0) {
      if (yamlFiles.length === 0) {
        errBox.innerHTML = `<div class="df-error">目录里既没有含 model_type: MANIFEST 的 JSON，也没有 .yaml 文件</div>`;
        return;
      }
      mergedDeclared = yamlFiles.map(f => f.path);
      manifestListHtml = `<span class="us-bad">⚠ 未找到 manifest JSON</span>，后端将自动生成`;
    } else {
      const seen = new Set();
      const merged = [];
      for (const m of manifests) {
        const arr = Array.isArray(m.obj.model_files) ? m.obj.model_files : [];
        for (const mf of arr) if (!seen.has(mf)) { seen.add(mf); merged.push(mf); }
      }
      mergedDeclared = merged;
      domain = String(manifests[0].obj.domain || '');
      manifestListHtml = manifests.map(m => '• ' + esc(m.path.split('/').pop())).join('\n');
    }

    const yamlMissing = mergedDeclared.filter(mf => !yamlFiles.some(yf => yf.path === mf || yf.path.endsWith('/' + mf)));
    const userSuiteId = suiteIdInput.value.trim() || autoSuiteId;

    summaryBox.innerHTML = `
      <div class="upload-summary">
        <div class="us-row us-head">📂 ${esc(userSuiteId)} <span style="color:var(--text-dim);font-weight:400;font-size:11px">（来源目录：${esc(autoSuiteId)}）</span></div>
        ${domain ? `<div class="us-row"><span>核心领域</span><b>${esc(domain)}</b></div>` : ''}
        <div class="us-row"><span>总文件数</span><b>${trimmedFiles.length}</b></div>
        <div class="us-row"><span>YAML 模型文件</span><b class="${yamlFiles.length ? 'us-good' : 'us-bad'}">${yamlFiles.length}</b></div>
        <div class="us-row"><span>Manifest</span><b>${manifests.length ? manifests.length + ' 个（合并）' : '<span class="us-bad">自动生成</span>'}</b></div>
        <div class="us-list">${manifestListHtml}</div>
        ${mergedDeclared.length ? `<div class="us-row"><span>声明模型文件</span><b>${mergedDeclared.length}</b></div>` : ''}
        ${yamlMissing.length ? `<div class="us-row us-bad" style="margin-top:4px"><span>⚠ 缺失 YAML</span><b>${yamlMissing.length}</b></div>
          <div class="us-list">${yamlMissing.map(m => '• ' + esc(m)).join('\n')}</div>` : ''}
      </div>`;

    toUpload = { autoSuiteId, files: trimmedFiles, yamlCount: yamlFiles.length };
    okBtn.disabled = false;
  };

  // suiteId 改动后实时刷新预览摘要里的标题
  suiteIdInput.oninput = () => {
    if (!toUpload) return;
    const userSuiteId = suiteIdInput.value.trim() || toUpload.autoSuiteId;
    const head = summaryBox.querySelector('.us-head');
    if (head) {
      head.innerHTML = `📂 ${esc(userSuiteId)} <span style="color:var(--text-dim);font-weight:400;font-size:11px">（来源目录：${esc(toUpload.autoSuiteId)}）</span>`;
    }
  };

  // 导入状态标志，期间锁死关闭按钮
  let importingNow = false;

  el.querySelector('#dlgUpClose').onclick = () => {
    if (importingNow) { toast('导入进行中，请等待完成…', 'err'); return; }
    closeDialog();
  };
  el.querySelector('#dlgUpCancel').onclick = () => {
    if (importingNow) { toast('导入进行中，请等待完成…', 'err'); return; }
    closeDialog();
  };

  okBtn.onclick = async () => {
    if (!toUpload) return;
    const userSuiteId = suiteIdInput.value.trim();
    if (!userSuiteId) { errBox.innerHTML = `<div class="df-error">请填写套件 ID</div>`; return; }
    if (!/^[a-zA-Z0-9_\-][a-zA-Z0-9_\-.]{0,63}$/.test(userSuiteId)) {
      errBox.innerHTML = `<div class="df-error">套件 ID 不合法：只允许字母、数字、-、_、.，且不超过 64 字符</div>`; return;
    }
    importingNow = true;
    okBtn.disabled = true; okBtn.textContent = '⏳ 导入中…';
    errBox.innerHTML = '';
    // 摘要区显示遮罩提示
    summaryBox.style.opacity = '0.45';
    const busyTip = document.createElement('div');
    busyTip.className = 'df-busy';
    busyTip.innerHTML = `⏳ 正在写入文件并解析本体模型…… 请勿关闭此对话框`;
    summaryBox.parentElement.insertBefore(busyTip, summaryBox);

    localStorage.setItem(UPLOAD_FW_KEY, fwSel.value);
    let res; let httpErr;
    try {
      res = await api('/api/suites/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suiteId: userSuiteId, files: toUpload.files, manifest: undefined, frameworkId: fwSel.value }),
      });
    } catch (err) { httpErr = err; }

    importingNow = false;
    busyTip.remove();
    summaryBox.style.opacity = '';

    if (httpErr) {
      const ex = explainUploadError(httpErr.message || httpErr);
      errBox.innerHTML = `
        <div class="df-error-list fatal">
          <div class="df-err-head">❌ ${esc(ex.title)}</div>
          <div class="fe-fatal">${esc(ex.detail)}</div>
          <div class="df-err-hint">💡 ${esc(ex.hint)}</div>
        </div>`;
      okBtn.disabled = false; okBtn.textContent = '🔽 重新导入';
      return;
    }

    // ── 汇总所有错误：importError + notImportedReason + fileErrors + yamlMissing ──
    const errs = [];
    if (res.importError) errs.push({ type: 'fatal', msg: res.importError });
    if (!res.imported && res.notImportedReason) errs.push({ type: 'fatal', msg: res.notImportedReason });
    if (res.fileErrors && res.fileErrors.length) {
      for (const fe of res.fileErrors) errs.push({ type: 'file', msg: `${fe.file}：${fe.error}` });
    }
    if (res.yamlMissing && res.yamlMissing.length) {
      for (const ym of res.yamlMissing) errs.push({ type: 'missing', msg: `manifest 声明但未找到：${ym}` });
    }

    const parts = [];
    const hasFatals = errs.some(e => e.type === 'fatal');
    const hasFileErrs = errs.some(e => e.type === 'file' || e.type === 'missing');

    if (res.imported && !hasFatals && !hasFileErrs) {
      parts.push(`✅ 已导入 ${userSuiteId}`);
      toast('导入成功：' + userSuiteId, 'ok');
      closeDialog();
      await loadSuites();
      await selectSuiteForce(userSuiteId);
      return;
    }

    // 有错误：展示详细列表，不关闭对话框让用户看到
    if (res.imported) {
      parts.push(`⚠ 已导入 ${userSuiteId}，但有 ${errs.length} 个问题`);
    } else if (res.importError || res.notImportedReason) {
      parts.push(`❌ 导入失败：${userSuiteId}`);
    } else {
      parts.push(`❌ 导入失败：${userSuiteId}（未产生任何实体）`);
    }
    const hint = hasFatals
      ? '修复上面的错误后重新导入；已写入 datasource 的文件不会被回滚，可原地修正后点 📦 重新导入。'
      : '修正上面标注的文件后，重新选择文件夹导入，或回到套件管理点 📦 重新导入。';
    const html = [
      `<div class="df-error-list ${hasFatals ? 'fatal' : 'warn'}">`,
      parts.length ? `<div class="df-err-head">${esc(parts.join('；'))}</div>` : '',
      errs.map(e => {
        const cls = e.type === 'fatal' ? 'fe-fatal' : (e.type === 'file' ? 'fe-file' : 'fe-missing');
        const icon = e.type === 'fatal' ? '❌' : (e.type === 'file' ? '⚠' : '📝');
        return `<div class="${cls}">${icon} ${esc(e.msg)}</div>`;
      }).join(''),
      `<div class="df-err-hint">💡 ${esc(hint)}</div>`,
      `</div>`,
    ].join('');
    errBox.innerHTML = html;
    okBtn.disabled = false; okBtn.textContent = '🔽 重新选择文件';
    fileInput.value = ''; toUpload = null;
    summaryBox.innerHTML = '';
  };
}

$('#btnCreateSuite').addEventListener('click', openCreateSuiteDialog);
$('#btnUploadSuite').addEventListener('click', openUploadSuiteDialog);

/* ─────────── 流程框架切换 + 自定义框架导入（多框架并行升级） ─────────── */
$('#fwNewSelect') && $('#fwNewSelect').addEventListener('change', async (e) => {
  const fwId = e.target.value;
  if (!fwId) return;
  // 无当前套件：仅记录为新套件缺省框架（重新导入时使用）
  if (!state.currentSuiteId || !state.suite) {
    localStorage.setItem(NEW_FW_LS_KEY, fwId);
    return;
  }
  const fwName = fwNameOf(fwId);
  // 已经在 frameworks[] 里 → 直接用切换器的轻量路径
  if (state.frameworks && state.frameworks.includes(fwId)) {
    if (fwId !== state.frameworkId) await switchFramework(fwId);
    return;
  }
  // 不在 → 确认后加进 frameworks[] 并设为激活
  if (!confirm(`将「${fwName}」关联到当前套件并设为激活框架？\n（原先的框架标注会保留，可随时切换回来）`)) {
    e.target.value = state.frameworkId;
    return;
  }
  try {
    const newList = [...(state.frameworks || []), fwId];
    await api('/api/suites/' + encodeURIComponent(state.currentSuiteId) + '/frameworks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frameworks: newList, activeFrameworkId: fwId }),
    });
    localStorage.setItem(NEW_FW_LS_KEY, fwId);
    toast(`已关联并切换到框架「${fwName}」`, 'ok');
    await switchFramework(fwId);   // 重拉 coverage/framework/dictionary + 刷新视图
    state.frameworks = newList;    // switchFramework 内部没改 frameworks[]，这里补上
    renderSuiteFwSwitcher();
  } catch (err) {
    toast('切换框架失败：' + err.message, 'err');
    e.target.value = state.frameworkId;
  }
});

$('#btnImportFw') && $('#btnImportFw').addEventListener('click', () => $('#fwFileInput').click());

$('#fwFileInput') && $('#fwFileInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';                       // 允许重复选择同一文件
  if (!file) return;
  let fw;
  try { fw = JSON.parse(await file.text()); } catch (err) { toast('不是合法的 JSON 文件：' + err.message, 'err'); return; }
  const btn = $('#btnImportFw');
  btn.disabled = true; btn.textContent = '⏳ 校验中…';
  try {
    const res = await fetch('/api/frameworks/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ framework: fw }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.success === false) {
      const errs = (json && json.errors) || [];
      console.warn('[dsh-ontology] framework import failed:', errs);
      toast((json && json.message || '框架导入失败') + (errs.length ? '：' + errs[0] + (errs.length > 1 ? ` 等 ${errs.length} 条` : '') : ''), 'err');
      return;
    }
    const d = json.data;
    toast(`框架「${d.name}」已导入：${d.domains} 个 L1 / ${d.nodes} 节点 / 最大 ${d.maxDepth} 层`, 'ok');
    FW_LIST = await api('/api/frameworks?light=1');   // 免刷新下拉与框架名映射
    populateFwNewSelect();
  } catch (err) {
    toast('框架导入失败：' + err.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = '🗂 导入框架';
  }
});

/* ─────────── 右侧：实体列表 ─────────── */
function buildKindOptions() {
  const sel = $('#kindSelect');
  if (!sel) return;
  const kinds = Array.from(new Set((state.suite ? state.suite.entities : []).map(e => e.kind))).sort();
  sel.innerHTML = `<option value="">全部类型</option>` + kinds.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('');
  sel.value = state.entityFilter.kind;
}

function filteredEntities() {
  if (!state.suite) return [];
  let list = state.suite.entities;
  if (state.entityFilter.kind) list = list.filter(e => e.kind === state.entityFilter.kind);
  const kw = state.entityFilter.keyword.trim().toLowerCase();
  if (kw) {
    list = list.filter(e =>
      e.name.toLowerCase().includes(kw)
      || e.rawId.toLowerCase().includes(kw)
      || (e.domain || '').toLowerCase().includes(kw));
  }
  return list;
}

function renderEntities() {
  const pane = $('#entityPane');
  if (!state.suite) {
    pane.innerHTML = '<div class="empty-hint"><div><div class="big">📦</div>请在左侧选择一个套件</div></div>';
    return;
  }
  const list = filteredEntities();
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (state.entityPage > pages) state.entityPage = pages;
  const start = (state.entityPage - 1) * PAGE_SIZE;
  const pageList = list.slice(start, start + PAGE_SIZE);

  const rows = pageList.map((e, i) => {
    const apqc = entityApqc(e.id);
    const st = entityStatus(e.id);
    return `<tr data-eid="${esc(e.id)}">
      <td class="idx">${start + i + 1}</td>
      <td><div class="e-name">${esc(e.name)}</div><div class="e-id">${esc(e.rawId)}</div></td>
      <td><span class="kind-tag">${esc(e.kind)}</span></td>
      <td class="apqc-cell ${apqc ? '' : 'none'}">${apqc ? esc(apqc) : '—'}</td>
      <td class="dom-cell ${e.domainCode ? '' : 'none'}">${e.domainCode ? esc(e.domainCode + ' ' + (e.domainLabel || '')) : '—'}</td>
      <td><span class="badge st-${st}">${STATUS_LABEL[st]}</span></td>
      <td><button class="ent-del" data-eid="${esc(e.id)}" title="删除该节点（连带清理相关关系）">🗑</button></td>
    </tr>`;
  }).join('');

  pane.innerHTML = `
    <div class="ent-toolbar">
      <select id="kindSelect"></select>
      <input type="text" id="kwInput" placeholder="🔍 搜索名称 / ID / 领域…" value="${esc(state.entityFilter.keyword)}">
      <button class="btn" id="btnDomainAlign" title="按标准领域目录（APQC PCF L1/L2）核对并校正实体领域">🧭 领域对齐</button>
      <button class="btn" id="btnBatchImport" title="向当前套件手工追加一批节点（粘贴清单，可指定类型）">📋 追加</button>
      <button class="btn" id="btnExportPkg" title="导出套件现场数据包（.dshont.json：实体+标注+访谈+流程图）">📤 导出数据包</button>
      <button class="btn" id="btnImportPkg" title="导入现场数据包（按套件 ID 整体覆盖本地同名套件）">📥 导入数据包</button>
      <span class="count">${list.length} / ${state.suite.entities.length} 个实体 · 每页 ${PAGE_SIZE} 条 · 点击行打开标注抽屉</span>
    </div>
    <table class="ent-table">
      <thead><tr><th>序号</th><th>名称 / ID</th><th>Kind</th><th>框架编号</th><th>标准领域</th><th>覆盖状态</th><th>操作</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:var(--text-dim);padding:24px">无匹配实体</td></tr>'}</tbody>
    </table>
    ${pages > 1 ? `<div class="pager">
      <button class="btn" id="pgPrev" ${state.entityPage <= 1 ? 'disabled' : ''}>‹ 上一页</button>
      <span>第 ${state.entityPage} / ${pages} 页</span>
      <button class="btn" id="pgNext" ${state.entityPage >= pages ? 'disabled' : ''}>下一页 ›</button>
    </div>` : ''}`;

  buildKindOptions();
  const kw = $('#kwInput');
  let kwTimer = null;
  kw.addEventListener('input', () => {
    clearTimeout(kwTimer);
    kwTimer = setTimeout(() => {
      state.entityFilter.keyword = kw.value;
      state.entityPage = 1;
      renderEntities();
      const el = $('#kwInput'); el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    }, 250);
  });
  $('#kindSelect').addEventListener('change', (e) => {
    state.entityFilter.kind = e.target.value;
    state.entityPage = 1;
    renderEntities();
  });
  const prev = $('#pgPrev'), next = $('#pgNext');
  if (prev) prev.addEventListener('click', () => { state.entityPage--; renderEntities(); });
  if (next) next.addEventListener('click', () => { state.entityPage++; renderEntities(); });
  $('#btnBatchImport').addEventListener('click', renderBatchImport);
  $('#btnDomainAlign').addEventListener('click', renderDomainReconcile);
  $('#btnExportPkg').addEventListener('click', downloadPackage);
  $('#btnImportPkg').addEventListener('click', importPackageFromFile);
}

/* ─────────── 领域对齐（标准目录：APQC PCF L1/L2） ─────────── */
const DR_STATUS_LABEL = { matched: '已匹配', ambiguous: '待确认', unmatched: '无建议', skipped: '不参与' };
const DR_SOURCE_LABEL = { aligned: '已对齐', code: '编号直等', label: '名称精确', alias: '别名命中', contains: '包含匹配' };

async function renderDomainReconcile() {
  if (!state.suite || !state.currentSuiteId) { toast('请先选择套件', 'err'); return; }
  const pane = $('#entityPane');
  pane.innerHTML = '<div class="empty-hint"><div><div class="big">🧭</div>正在按标准领域目录匹配…</div></div>';
  let data;
  try {
    data = await api('/api/domain/reconcile?suite=' + encodeURIComponent(state.currentSuiteId)
      + '&framework=' + encodeURIComponent(state.frameworkId || ''));
  } catch (err) {
    toast('领域对齐失败：' + err.message, 'err');
    renderEntities();
    return;
  }
  state.domainReconcile = data;
  renderDomainReconcileView();
}

function drOptionsHtml(selected) {
  const entries = (state.dictionary && state.dictionary.entries) || [];
  const l1 = entries.filter(e => e.level === 'L1');
  const l2 = entries.filter(e => e.level === 'L2');
  const opt = (e) => `<option value="${esc(e.code)}"${e.code === selected ? ' selected' : ''}>${esc(e.code + ' ' + e.label)}</option>`;
  return '<option value="">— 选择标准领域 —</option>'
    + l1.map(p => `<optgroup label="${esc(p.code + ' ' + p.label)}">${opt(p)}${l2.filter(c => c.parentCode === p.code).map(opt).join('')}</optgroup>`).join('');
}

function renderDomainReconcileView() {
  const dr = state.domainReconcile;
  const pane = $('#entityPane');
  if (!dr) { renderEntities(); return; }
  const rowsData = dr.entries.filter(e => e.status !== 'skipped');
  const rows = rowsData.map((e, i) => {
    const top = e.suggestions[0];
    const conf = top ? Math.round(top.score * 100) + '%' : '—';
    return `<tr data-eid="${esc(e.entityId)}">
      <td><div class="e-name">${esc(e.entityName)}</div><div class="e-id">${esc(e.entityId)}</div></td>
      <td><span class="kind-tag">${esc(e.kind)}</span></td>
      <td>${esc(e.declared || '—')}</td>
      <td><select class="dr-sel" id="drSel${i}">${drOptionsHtml(top ? top.code : '')}</select></td>
      <td class="dr-conf">${conf}${e.matchedBy ? `<div class="e-id">${esc(DR_SOURCE_LABEL[e.matchedBy] || e.matchedBy)}</div>` : ''}</td>
      <td><span class="badge dr-st-${e.status}">${DR_STATUS_LABEL[e.status]}</span>
          <button class="btn" data-dr-adopt="${i}">采纳</button></td>
    </tr>`;
  }).join('');

  const skipped = dr.entries.filter(e => e.status === 'skipped');
  pane.innerHTML = `
    <div class="ent-toolbar">
      <b style="font-size:13px">🧭 领域对齐</b>
      <span class="count">标准目录 ${esc(dr.frameworkId)} · 已匹配 ${dr.stats.matched} · 待确认 ${dr.stats.ambiguous} · 无建议 ${dr.stats.unmatched} · 不参与 ${dr.stats.skipped}</span>
      <button class="btn primary" id="drAdoptMatched">全部采纳已匹配</button>
      <button class="btn" id="drBack">‹ 返回实体列表</button>
    </div>
    <div class="dr-hint">规则匹配顺序：编号直等 → 名称精确 → 别名 → 包含。只写入「标准领域编号」，原始领域字段不覆盖；主数据与流程类实体不参与。</div>
    <table class="ent-table">
      <thead><tr><th>名称 / ID</th><th>Kind</th><th>声明领域</th><th>标准领域（可改选）</th><th>置信度</th><th>状态 / 操作</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:var(--text-dim);padding:24px">没有需要对齐的实体</td></tr>'}</tbody>
    </table>
    ${skipped.length ? `<details class="dr-skip"><summary>已跳过 ${skipped.length} 条（主数据 / 非名词实体）</summary>
      <div>${skipped.map(e => `<span class="dr-skip-item">${esc(e.entityName)}<i>${esc(e.reason || '')}</i></span>`).join('')}</div>
    </details>` : ''}`;

  $('#drBack').addEventListener('click', renderEntities);
  $('#drAdoptMatched').addEventListener('click', async () => {
    const items = dr.entries
      .filter(e => e.status === 'matched' && e.matchedBy !== 'aligned' && e.suggestions[0])
      .map(e => ({ entityId: e.entityId, code: e.suggestions[0].code, source: 'rule', confidence: e.suggestions[0].score }));
    await applyDomainItems(items, '已采纳规则匹配结果');
  });
  pane.querySelectorAll('[data-dr-adopt]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const i = Number(btn.getAttribute('data-dr-adopt'));
      const e = rowsData[i];
      const sel = $('#drSel' + i);
      if (!e || !sel || !sel.value) { toast('请先选择标准领域', 'err'); return; }
      await applyDomainItems([{ entityId: e.entityId, code: sel.value, source: 'manual', confidence: 1 }], '已写入标准领域');
    });
  });
}

async function applyDomainItems(items, okMsg) {
  if (!items.length) { toast('没有可写入的条目', 'err'); return; }
  try {
    const data = await api('/api/domain/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suiteId: state.currentSuiteId, frameworkId: state.frameworkId, items }),
    });
    const updated = (data && data.entities) || [];
    const index = new Map(state.suite.entities.map((e, i) => [e.id, i]));
    for (const u of updated) {
      const i = index.get(u.id);
      if (i !== undefined) state.suite.entities[i] = u;
    }
    const aliasN = (data && data.aliasesAdded) || 0;
    toast(`${okMsg}：${data.updated} 条${aliasN ? `，新增别名 ${aliasN} 个` : ''}`, 'ok');
    await renderDomainReconcile();   // 重新 dry-run，刷新统计与状态
  } catch (err) {
    toast('写入失败：' + err.message, 'err');
  }
}

/* ─────────── 现场数据包（P5-4 .dshont.json） ─────────── */
async function downloadPackage() {
  if (!state.currentSuiteId) { toast('请先选择套件', 'err'); return; }
  try {
    const res = await fetch('/api/suites/' + encodeURIComponent(state.currentSuiteId) + '/package');
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { msg = (await res.json()).message || msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const name = state.currentSuiteId.replace(/[^\w.-]/g, '_') + '.dshont.json';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('已导出现场数据包：' + name, 'ok');
  } catch (err) {
    toast('数据包导出失败：' + err.message, 'err');
  }
}

function importPackageFromFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const file = inp.files && inp.files[0];
    if (!file) return;
    let pkg;
    try { pkg = JSON.parse(await file.text()); } catch (err) { toast('不是合法的 JSON 文件：' + err.message, 'err'); return; }
    const sid = pkg && pkg.suite && pkg.suite.meta && pkg.suite.meta.suiteId;
    if (!sid) { toast('不是合法的现场数据包（缺少 suite.meta.suiteId）', 'err'); return; }
    if (!confirm(`将用数据包整体覆盖本地套件「${sid}」（实体/标注/访谈/流程图全部替换），确定继续？`)) return;
    try {
      const r = await api('/api/suites/import-package', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package: pkg }),
      });
      toast(`数据包已导入：${r.suiteId}（实体 ${r.entities} · 访谈 ${r.interviews} · 流程图 ${r.flowcharts}）`, 'ok');
      await loadSuites();
      await selectSuiteForce(r.suiteId);
    } catch (err) {
      toast('数据包导入失败：' + err.message, 'err');
    }
  };
  inp.click();
}

$('#entityPane').addEventListener('click', (e) => {
  const del = e.target.closest('.ent-del');
  if (del) { deleteEntityFlow(del.dataset.eid); return; }
  // 领域对齐页的行内控件（下拉/采纳）不应触发行点击打开抽屉
  if (e.target.closest('select, button, input, summary')) return;
  const tr = e.target.closest('tr[data-eid]');
  if (tr) openDrawer(tr.dataset.eid);
});

async function deleteEntityFlow(entityId) {
  if (!state.currentSuiteId || !entityId) return;
  const ent = state.suite?.entities.find(x => x.id === entityId);
  if (!ent) return;
  if (!confirm(`确定删除「${ent.name}」（${ent.kind}）？\n\n会连带删除与它相关的所有关系。\n注意：若该节点来自 YAML 源文件，重新导入后会恢复。`)) return;
  try {
    const res = await api('/api/suites/' + encodeURIComponent(state.currentSuiteId) + '/entities/' + encodeURIComponent(entityId), {
      method: 'DELETE',
    });
    toast(`已删除「${ent.name}」${res.removedRelations ? `，清理关系 ${res.removedRelations} 条` : ''}`, 'ok');
    await loadSuites();
    await selectSuiteForce(state.currentSuiteId);
  } catch (err) {
    toast('删除失败：' + err.message, 'err');
  }
}

/* ─────────── 批量导入（P5-1 表证单书清单） ─────────── */
let batchItems = null;   // 解析预览结果
let batchText = '';

/* 名称命中域词典 → 建议 L1/L2 编号（最长匹配优先） */
function batchDictSuggest(name) {
  const entries = (state.dictionary && state.dictionary.entries) || [];
  let best = null;
  for (const e of entries) {
    const cands = [e.label, ...(e.aliases || [])];
    for (const c of cands) {
      if (c && c.length >= 2 && (name.includes(c) || c.includes(name))) {
        if (!best || c.length > best.matchLen) best = { entry: e, matchLen: c.length };
      }
    }
  }
  return best ? best.entry : null;
}

function batchParseText(text) {
  const existing = new Set((state.suite ? state.suite.entities : []).map(e => e.name));
  const seen = new Set();
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[,，\t]/).map(s => s.trim());
    const name = parts[0] || '';
    const kind = parts[1] || '';
    const domain = parts[2] || '';
    let status = 'ok';
    if (!name) status = 'empty';
    else if (seen.has(name)) status = 'dup-in-list';
    else if (existing.has(name)) status = 'exists';
    if (name) seen.add(name);
    rows.push({ name, kind, domain, sug: name ? batchDictSuggest(name) : null, status });
  }
  return rows;
}

const BATCH_ST_LABEL = {
  ok: '<span class="badge st-covered">可导入</span>',
  'dup-in-list': '<span class="badge st-unset">清单内重复</span>',
  exists: '<span class="badge st-partial">已存在，跳过</span>',
  empty: '<span class="badge st-gap">空名称</span>',
};

function renderBatchImport() {
  const pane = $('#entityPane');
  pane.innerHTML = `
    <div class="ent-toolbar"><b>📋 手工追加</b>
      <span class="count">每行一条：名称[,类型][,域编号] · 类型缺省 ENTITY · 支持中英文逗号 / Tab 分隔</span>
      <span style="flex:1"></span>
      <button class="btn" id="biBack">‹ 返回列表</button>
    </div>
    <textarea id="biText" rows="10" class="bi-textarea" placeholder="销售订单
销售订单,AGGREGATE_ROOT
采购入库单,,4.3
质检报告,REPORT,6.0"></textarea>
    <div class="bi-actions">
      <button class="btn primary" id="biPreview">🔍 解析预览</button>
      <label class="bi-anchor"><input type="checkbox" id="biAnchor" checked> 命中域词典时自动锚定到 L1/L2 节点</label>
      <span style="flex:1"></span>
      <button class="btn primary" id="biSubmit" disabled>✔ 确认导入</button>
    </div>
    <div id="biPreviewBox"></div>`;
  $('#biBack').addEventListener('click', () => { batchItems = null; renderEntities(); });
  $('#biText').addEventListener('input', (e) => { batchText = e.target.value; });
  $('#biPreview').addEventListener('click', () => {
    batchText = $('#biText').value;
    batchItems = batchParseText(batchText);
    const ok = batchItems.filter(r => r.status === 'ok');
    $('#biSubmit').disabled = !ok.length;
    $('#biPreviewBox').innerHTML = batchItems.length ? `
      <div class="count" style="margin:8px 0">共 ${batchItems.length} 行 · 可导入 <b>${ok.length}</b> · 跳过 ${batchItems.length - ok.length}</div>
      <table class="ent-table"><thead><tr><th>#</th><th>名称</th><th>类型</th><th>域编号</th><th>词典建议</th><th>状态</th></tr></thead>
      <tbody>${batchItems.slice(0, 300).map((r, i) => `
        <tr>
          <td class="idx">${i + 1}</td>
          <td>${esc(r.name) || '—'}</td>
          <td>${esc(r.kind || 'ENTITY')}</td>
          <td>${esc(r.domain || (r.status === 'ok' && r.sug ? r.sug.code : ''))}</td>
          <td>${r.sug ? `${esc(r.sug.code)} ${esc(r.sug.label)}` : '<span style="color:var(--text-dim)">未命中</span>'}</td>
          <td>${BATCH_ST_LABEL[r.status] || esc(r.status)}</td>
        </tr>`).join('')}</tbody></table>
      ${batchItems.length > 300 ? `<div class="count">…其余 ${batchItems.length - 300} 行略</div>` : ''}`
      : '<div class="count" style="margin:8px 0">未解析到有效行</div>';
  });
  $('#biSubmit').addEventListener('click', submitBatchImport);
}

async function submitBatchImport() {
  if (!batchItems || !state.currentSuiteId) return;
  const anchor = $('#biAnchor').checked;
  const items = batchItems.filter(r => r.status === 'ok').map(r => {
    const domain = r.domain || r.sug?.code || '';
    return { name: r.name, kind: r.kind || 'ENTITY', domain, anchor: anchor && !!domain };
  });
  const btn = $('#biSubmit');
  btn.disabled = true; btn.textContent = '⏳ 导入中…';
  try {
    const res = await api('/api/suites/' + encodeURIComponent(state.currentSuiteId) + '/entities/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    const skipTxt = res.skipped?.length ? `，跳过 ${res.skipped.length}（${res.skipped.slice(0, 3).map(s => s.reason).join('、')}${res.skipped.length > 3 ? '…' : ''}）` : '';
    toast(`批量导入完成：新建 ${res.created} 个实体${res.anchored ? `，自动锚定 ${res.anchored} 个` : ''}${skipTxt}`, 'ok');
    batchItems = null;
    await loadSuites();
    await selectSuiteForce(state.currentSuiteId);
    switchTab('suites');
  } catch (err) {
    toast('批量导入失败：' + err.message, 'err');
    btn.disabled = false; btn.textContent = '✔ 确认导入';
  }
}
