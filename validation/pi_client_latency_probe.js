/* Read-only Total PI timing probe. Run in the cashier's DevTools Console.
   Observes events, Retail queue completion, resources and long tasks only.
   Does not replace functions, issue RPCs, save, Apply, or change invoice values. */
(() => {
  if (location.hostname !== 'total.celestial.it.com' || cur_frm?.doc?.doctype !== 'Purchase Invoice')
    throw new Error('Open the affected Total Purchase Invoice first.');
  window.retailPIProbe?.stop();
  const frm = cur_frm;
  const quick = frm.__quick_receipt;
  const panel = quick?.dialog?.$wrapper?.is(':visible') ? quick.itemPanel : frm.__pi_item_panel;
  if (!panel?.search?.$input?.[0] || !panel.applyButton?.[0]) throw new Error('Quick Item Entry panel is not ready.');
  const start = performance.now(), actions = [], requests = [], longTasks = [], observers = [];
  const listeners = [], pending = new Set();
  let stopped = false;
  const ms = n => Math.round(n * 10) / 10;
  const rows = () => (frm.doc.items || []).filter(row => row.item_code).length;
  const report = {site: location.hostname, started: new Date().toISOString(), initialRows: rows(),
    qualification: 'Observed user events through Retail action queue completion and two animation frames; API timings include network. No invoice writes by this probe.',
    actions, requests, longTasks};
  function observe(type, callback) {
    try {const observer = new PerformanceObserver(list => callback(list.getEntries())); observer.observe({type, buffered: false}); observers.push(observer);}
    catch {report[type + 'Supported'] = false;}
  }
  observe('resource', entries => {
    for (const entry of entries) {
      const url = new URL(entry.name);
      if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) continue;
      requests.push({endpoint: url.pathname, startMs: ms(entry.startTime - start),
        durationMs: ms(entry.duration), ttfbMs: entry.requestStart ? ms(entry.responseStart - entry.requestStart) : null,
        downloadMs: ms(entry.responseEnd - entry.responseStart), responseBytes: entry.encodedBodySize,
        httpStatus: entry.responseStatus || null});
    }
  });
  observe('longtask', entries => entries.forEach(entry => longTasks.push({startMs: ms(entry.startTime - start), durationMs: ms(entry.duration)})));
  function track(kind) {
    const began = performance.now();
    const sample = {kind, startMs: ms(began - start), rowsBefore: rows(), completed: false};
    actions.push(sample);
    const work = new Promise(resolve => setTimeout(resolve, 0)).then(async () => {
      await panel.queue;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      Object.assign(sample, {completed: true, durationMs: ms(performance.now() - began), rowsAfter: rows(),
        failed: Boolean(panel.error), status: panel.status?.text?.() || ''});
      console.table([sample]);
    }).catch(error => {sample.probeError = String(error);}).finally(() => pending.delete(work));
    pending.add(work);
  }
  function listen(element, event, callback) {
    element.addEventListener(event, callback, true);
    listeners.push(() => element.removeEventListener(event, callback, true));
  }
  listen(panel.applyButton[0], 'click', () => track('apply-to-table'));
  listen(panel.search.$input[0], 'awesomplete-select', () => track('selection-to-preview'));
  const scan = panel.scanField?.$input?.[0] || frm.fields_dict.scan_barcode?.$input?.[0];
  if (scan) listen(scan, 'keydown', event => {if (event.key === 'Enter' && scan.value.trim()) track('barcode-to-preview');});
  window.retailPIProbe = {
    report,
    async finish() {await Promise.all([...pending]); await new Promise(resolve => setTimeout(resolve, 100)); return this.stop();},
    stop() {
      if (!stopped) {
        stopped = true; observers.forEach(observer => observer.disconnect()); listeners.forEach(remove => remove());
        report.finalRows = rows(); report.recordingMs = ms(performance.now() - start);
      }
      return report;
    }
  };
  console.log('PI timing probe ready. Select one item, wait for its preview, click Add once, wait for the table, then run: copy(await retailPIProbe.finish())');
})();
