/* ─────────── 🎨 大模型生成套件（右侧对话面板） ─────────── */
(function initGeneratePanel() {
  const panel = $('#genPanel');
  const btnOpen = $('#btnAgentSuite');
  if (!panel || !btnOpen) return;

  const logEl = $('#genLog');
  const inputEl = $('#genInput');
  const sendBtn = $('#genSend');
  const modelEl = $('#genModel');
  const modelSelect = $('#genModelSelect');
  const MODEL_LS_KEY = 'dsh-ont-gen-model';

  let busy = false;
  let llmReady = false;
  let catalog = [];      // [{provider, displayName, models:[{provider,id,name}]}]
  const history = [];    // [{role, content}] 仅用于多轮细化

  function openPanel() {
    panel.classList.add('show');
    panel.setAttribute('aria-hidden', 'false');
    inputEl.focus();
    loadModels();
  }
  function closePanel() {
    panel.classList.remove('show');
    panel.setAttribute('aria-hidden', 'true');
  }
  btnOpen.addEventListener('click', () => {
    panel.classList.contains('show') ? closePanel() : openPanel();
  });
  $('#genCloseBtn').addEventListener('click', closePanel);

  function addMsg(role, text) {
    const div = document.createElement('div');
    div.className = 'gen-msg ' + role;
    div.textContent = text;
    logEl.appendChild(div);
    logEl.scrollTop = logEl.scrollHeight;
    return div;
  }

  /** 加载模型目录 + 当前状态，构建模型下拉 */
  async function loadModels() {
    try {
      const [cat, st] = await Promise.all([
        api('/api/ai/models'),
        api('/api/ai/status'),
      ]);
      catalog = cat.providers || [];
      renderModelOptions(cat.current);
      llmReady = !!st.available || catalog.some(p => (p.models || []).length > 0);
      if (st.available) {
        modelEl.textContent = `${st.provider} · ${st.model}`;
        modelEl.title = st.source === 'default' ? '来自 DSH 默认模型设置' : '来自提供方模型目录';
        modelEl.style.color = '';
      } else {
        modelEl.textContent = '⚠ 未配置默认模型';
        modelEl.title = catalog.length
          ? `已注册提供方：${catalog.map(p => p.provider).join(', ')}`
          : '未发现任何模型提供方：请在 DSH 设置 → 模型中开启模型';
        modelEl.style.color = 'var(--st-gap)';
      }
    } catch (err) {
      llmReady = false;
      modelEl.textContent = '⚠ 模型服务不可用';
      modelEl.title = String(err.message || err);
      modelEl.style.color = 'var(--st-gap)';
    }
  }

  function renderModelOptions(current) {
    modelSelect.innerHTML = '';
    let count = 0;
    for (const p of catalog) {
      const group = document.createElement('optgroup');
      group.label = p.displayName || p.provider;
      for (const m of (p.models || [])) {
        const opt = document.createElement('option');
        opt.value = `${m.provider}::${m.id}`;
        opt.textContent = m.name && m.name !== m.id ? `${m.name}（${m.id}）` : m.id;
        group.appendChild(opt);
        count++;
      }
      if (group.children.length) modelSelect.appendChild(group);
    }
    if (!count) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = current ? `${current.provider} · ${current.model}（默认）` : '使用 DSH 默认模型';
      modelSelect.appendChild(opt);
      return;
    }
    // 优先恢复用户上次选择，其次 DSH 默认，最后第一项
    const saved = localStorage.getItem(MODEL_LS_KEY);
    const values = [...modelSelect.options].map(o => o.value).filter(Boolean);
    const preferred = (saved && values.includes(saved) ? saved
      : current && values.includes(`${current.provider}::${current.model}`)
        ? `${current.provider}::${current.model}` : values[0]);
    if (preferred) modelSelect.value = preferred;
  }

  function selectedRoute() {
    const v = modelSelect.value;
    if (!v || !v.includes('::')) return {};
    const [provider, model] = v.split('::');
    return { provider, model };
  }

  modelSelect.addEventListener('change', () => {
    if (modelSelect.value) localStorage.setItem(MODEL_LS_KEY, modelSelect.value);
  });

  async function generate() {
    const topic = inputEl.value.trim();
    if (!topic || busy) return;
    busy = true;
    sendBtn.disabled = true; sendBtn.textContent = '生成中…';
    modelSelect.disabled = true;
    addMsg('user', topic);
    inputEl.value = '';
    const loading = addMsg('loading', '正在按七模型方法论生成 M1/M2/M3…（可能需要 30~90 秒）');

    try {
      const res = await api('/api/suites/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          history: history.slice(-6),
          frameworkId: (typeof state !== 'undefined' && state.frameworkId) || localStorage.getItem(NEW_FW_LS_KEY) || undefined,
          ...selectedRoute(),
        }),
      });
      loading.remove();

      const lines = [];
      if (res.imported) {
        lines.push(`✅ 已生成并导入套件「${res.suiteId}」`);
        lines.push(`领域：${res.domain}`);
        lines.push(`规模：${res.entityCount} 个实体 / ${res.relationCount} 条关系`);
        lines.push(`模型文件：${(res.files || []).join('、')}`);
        if (res.summary) lines.push('', res.summary);
      } else {
        lines.push(`⚠ 已生成「${res.suiteId}」的文件，但未成功导入`);
        if (res.importError) lines.push('原因：' + res.importError);
        if (res.notImportedReason) lines.push('原因：' + res.notImportedReason);
      }
      if (res.fileErrors && res.fileErrors.length) {
        lines.push('', '⚠ 以下模型文件有问题：');
        for (const fe of res.fileErrors) lines.push(`· ${fe.file}：${fe.error}`);
      }
      const msg = addMsg('assistant', lines.join('\n'));

      if (res.imported) {
        const meta = document.createElement('span');
        meta.className = 'gm-meta';
        meta.textContent = `套件 ID：${res.suiteId}`;
        msg.appendChild(meta);
        const actions = document.createElement('div');
        actions.className = 'gm-actions';
        const goBtn = document.createElement('button');
        goBtn.className = 'btn';
        goBtn.textContent = '打开该套件';
        goBtn.onclick = () => { closePanel(); selectSuiteForce(res.suiteId); };
        actions.appendChild(goBtn);
        msg.appendChild(actions);

        history.push({ role: 'user', content: topic });
        history.push({ role: 'assistant', content: `已生成套件 ${res.suiteId}（${res.domain}）。如需调整，请说明要改的部分。` });

        await loadSuites();
        await selectSuiteForce(res.suiteId);
      }
    } catch (err) {
      loading.remove();
      addMsg('error', '生成失败：' + (err.message || err));
      if (/未配置默认模型|模型服务不可用|尚未配置/.test(String(err.message || ''))) loadModels();
    } finally {
      busy = false;
      sendBtn.disabled = false; sendBtn.textContent = '生成';
      modelSelect.disabled = false;
    }
  }

  sendBtn.addEventListener('click', generate);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); generate(); }
  });
})();
