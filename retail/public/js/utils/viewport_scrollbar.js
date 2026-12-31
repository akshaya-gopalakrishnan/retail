// Keep wide tables reachable without travelling to their final row.
(() => {
	const selector = '.form-grid-container, .report-wrapper .dt-scrollable, .report-wrapper .table-responsive, .report-content .dt-scrollable, .report-content .table-responsive';
	const entries = new Map();
	let queued = false;
	let discover = true;
	const assign = (style, key, value) => { if (style[key] !== value) style[key] = value; };
	function schedule(findSources = false) {
		if (findSources === true) discover = true;
		if (queued) return;
		queued = true;
		requestAnimationFrame(update);
	}
	function attach(source) {
		const bar = document.createElement('div');
		bar.className = 'retail-viewport-scrollbar';
		bar.setAttribute('role', 'region');
		bar.setAttribute('aria-label', 'Scroll table columns');
		bar.tabIndex = 0;
		const spacer = bar.appendChild(document.createElement('div'));
		bar.hidden = true;
		document.body.appendChild(bar);
		const fromSource = () => { bar.scrollLeft = source.scrollLeft; };
		bar.addEventListener('scroll', () => {
			if (!bar.hidden && Math.abs(source.scrollLeft - bar.scrollLeft) > 1)
				source.scrollLeft = bar.scrollLeft;
		}, {passive: true});
		source.addEventListener('scroll', fromSource, {passive: true});
		const resize = new ResizeObserver(schedule);
		resize.observe(source);
		entries.set(source, {bar, spacer, resize, fromSource});
	}
	function update() {
		queued = false;
		// Scrolling changes geometry, not the set of tables. A full-document
		// discovery pass on every frame also scanned cached, hidden forms.
		if (discover) {
			discover = false;
			document.querySelectorAll(selector).forEach(source => {
				if (!entries.has(source)) attach(source);
			});
		}
		for (const [source, entry] of entries) {
			const {bar, spacer} = entry;
			if (!source.isConnected) {
				entry.resize.disconnect();
				source.removeEventListener('scroll', entry.fromSource);
				bar.remove();
				entries.delete(source);
				continue;
			}
			// Cached Desk pages remain connected. Ignore their hidden grids before
			// measuring every ancestor or searching their row subtrees.
			if (!source.getClientRects().length || source.scrollWidth <= source.clientWidth + 2) {
				bar.hidden = true;
				continue;
			}
			const rect = source.getBoundingClientRect();
			let left = Math.max(0, rect.left + source.clientLeft);
			let right = Math.min(innerWidth, rect.left + source.clientLeft + source.clientWidth);
			let top = Math.max(0, rect.top);
			let bottom = Math.min(innerHeight, rect.bottom);
			for (let parent = source.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
				const css = getComputedStyle(parent);
				const bounds = parent.getBoundingClientRect();
				if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) {
					top = Math.max(top, bounds.top);
					bottom = Math.min(bottom, bounds.bottom);
				}
				if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) {
					left = Math.max(left, bounds.left);
					right = Math.min(right, bounds.right);
				}
			}
			const visible = bottom - top > 48 && right - left > 80 &&
				!source.querySelector('.grid-row-open') && /auto|scroll/.test(getComputedStyle(source).overflowX);
			bar.hidden = !visible;
			if (!visible) continue;
			assign(bar.style, 'left', `${left}px`);
			assign(bar.style, 'top', `${bottom - 18}px`);
			assign(bar.style, 'width', `${right - left}px`);
			assign(bar.style, 'direction', getComputedStyle(source).direction);
			assign(bar.style, 'zIndex', source.closest('.modal') ? '1060' : '1035');
			// Preserve the exact scroll range even when an ancestor clips the viewport.
			assign(spacer.style, 'width', `${source.scrollWidth - source.clientWidth + right - left}px`);
			bar.scrollLeft = source.scrollLeft;
		}
	}
	function boot() {
		if (!document.body) return document.addEventListener('DOMContentLoaded', boot, {once: true});
		new MutationObserver(records => {
			const relevant = records.filter(record => !record.target.closest?.('.retail-viewport-scrollbar'));
			if (!relevant.length) return;
			const mounted = relevant.some(record => record.type === 'childList'
				? Array.from(record.addedNodes).some(node => node.nodeType === 1 &&
					(node.matches(selector) || node.querySelector(selector)))
				: record.attributeName === 'class' &&
					((record.target.matches(selector) && !entries.has(record.target)) ||
					 (record.target.matches('.report-wrapper, .report-content') && record.target.querySelector(selector))));
			schedule(mounted);
		}).observe(document.body, {childList: true, subtree: true, attributes: true,
			attributeFilter: ['class', 'style', 'hidden']});
		window.addEventListener('scroll', schedule, {capture: true, passive: true});
		window.addEventListener('resize', schedule, {passive: true});
		schedule();
	}
	boot();
})();
