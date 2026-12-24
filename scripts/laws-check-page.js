// The helper embeds the job and the same collector exercised by the offline replay.
(async (job) => {
  if (location.origin !== 'https://forum.russia.online') return alert('Откройте форум и нажмите закладку там.');
  const panelId = 'ro-helper-laws-audit';
  if (document.getElementById(panelId)) return;
  if (!job) {
    try {
      const prefix = '#ro-helper-audit=';
      if (location.hash.startsWith(prefix)) {
        job = JSON.parse(decodeURIComponent(location.hash.slice(prefix.length)));
      }
    } catch { /* Invalid jobs are refused below, without changing source snapshots. */ }
  }
  if (!job || job.kind !== 'laws-audit-job' || !job.runId) return alert('Обновите закладку на http://127.0.0.1:8788/check.');
  /* FORUM_AUDIT_MODULE */
  if (job.collectorRevision !== AUDIT_REVISION) {
    alert('Версия закладки «' + AUDIT_REVISION + '», для задания нужна «' + job.collectorRevision + '». Сохраните нужную закладку со страницы проверки и нажмите её в этой вкладке.');
    return;
  }
  if (location.hash.startsWith('#ro-helper-audit=')) history.replaceState(null, '', location.pathname + location.search);
  const panel = document.createElement('div');
  panel.id = panelId;
  panel.style.cssText = 'position:fixed;z-index:99999;right:16px;bottom:16px;padding:16px;background:#15151a;color:#fff;font:14px/1.5 system-ui;max-width:380px';
  document.body.appendChild(panel);
  const say = text => { panel.textContent = text; };
  try {
    const result = await auditSources(job, {
      document,
      fetch: (...args) => fetch(...args),
      onProgress: progress => say(progress.stage === 'catalogs' ? 'Проверяю разделы форума… ' + progress.checked : 'Сверяю документы: ' + progress.checked + ' / ' + progress.total),
    });
    const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = url;
    download.download = 'laws-result.json';
    download.textContent = 'Скачать результат повторно';
    download.style.cssText = 'display:block;color:#a8c8ff';
    say((result.complete ? 'Сверка завершена.' : 'Сверка неполная.') + ' Изменилось: ' + result.updates.length + '. Требуют проверки: ' + result.checks.filter(row => !['changed', 'unchanged'].includes(row.status)).length + '. Новых тем: ' + result.candidates.length + '.');
    panel.appendChild(download);
    download.click();
    addEventListener('pagehide', () => URL.revokeObjectURL(url), { once: true });
  } catch (error) {
    say('Проверка прервана: ' + String(error.message ?? error) + '. Обновите страницу для повторного запуска.');
  }
})(/* LAWS_CHECK_JOB */ null);
