/* ═════════════════════════ 全局重绘 + 初始化 ═════════════════════════ */
function renderAll() {
  renderSuites();
  renderCoverage();
  renderTree();
  renderNodeDetail();
  renderEntities();
  buildKindOptions();
  rebuildGraph(true);
  renderOntologyDetail();
}

(async function init() {
  try {
    // 框架轻量清单（用于套件列表框架标签；失败不阻塞初始化）
    try { FW_LIST = await api('/api/frameworks?light=1') || []; } catch { FW_LIST = []; }
    await loadSuites();
    if (state.suites.length === 1) {
      await selectSuite(state.suites[0].suiteId);
    } else {
      // 零/多套件冷启动：加载全局缺省框架 + 未分配桶访谈 + 全局关联层，画板/访谈/流程地图立即可工作
      await ensureGlobalFramework();
      await Promise.all([loadInterviewScope(), loadGlobalProcessLinks()]);
      updateTabLock();
    }
    // 冷启动默认激活面板是套件管理（非图谱），无需测量画布或启动模拟
  } catch (err) {
    toast('初始化失败：' + err.message, 'err');
    $('#suiteSelect').innerHTML = '<option value="">— 加载失败 —</option>';
  }
})();
