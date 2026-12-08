/* ICCS header v2 behaviour (loaded only with the v2 header).
   1. Menu parents whose link is "#": drop the dead link so the sub-menu button (which covers the item) is the one control.
   2. Mobile accessibility button opens UserWay (the floating icon is hidden on mobile by CSS).
   2b. Mobile: a parent that is also a page (e.g. משאבים) opens its sub-menu like the others; the page itself becomes the
       first sub-menu item ("כל המשאבים"). Desktop is unchanged (the link and the dropdown stay as they are).
   3. Bottom-bar menu toggle: keeps its state (X icon, aria-expanded, label) in step with the panel, however it was closed. */
(function () {
	'use strict';
	function initParents(root) {
		root.querySelectorAll('.iccs-hdr__menu .brx-submenu-toggle > a[href="#"]').forEach(function (a) {
			var span = document.createElement('span');
			span.textContent = a.textContent;
			span.setAttribute('aria-hidden', 'true'); // the button already carries the name ("<item> sub-menu")
			a.replaceWith(span);
			var li = span.closest('li');
			if (li) { li.classList.add('iccs-hdr__parent'); }
			span.addEventListener('click', function () { var b = span.parentNode.querySelector('button'); if (b) { b.click(); } });
		});
	}
	function withUserWay(cb, tries) {
		if (window.UserWay && typeof window.UserWay.widgetOpen === 'function') { cb(window.UserWay); return; }
		if ((tries || 0) > 100) { return; }
		setTimeout(function () { withUserWay(cb, (tries || 0) + 1); }, 150);
	}
	// Mobile accessibility button: opens UserWay. The floating icon is hidden on mobile by CSS only (header.css),
	// so nothing about the icon is stored and desktop keeps the plugin default.
	function initA11y(root) {
		var btn = root.querySelector('.iccs-hdr__a11y');
		if (!btn) { return; }
		if (btn.tagName === 'BUTTON' && !btn.hasAttribute('type')) { btn.setAttribute('type', 'button'); }
		btn.setAttribute('aria-haspopup', 'dialog');
		var busy = false;
		btn.addEventListener('click', function (e) {
			e.preventDefault();
			if (busy) { return; }
			busy = true; btn.setAttribute('aria-busy', 'true');
			withUserWay(function (uw) {
				try { uw.widgetOpen(); } catch (err) {
					var icon = document.querySelector('.userway_buttons_wrapper [role="button"], .userway_buttons_wrapper button, .userway_buttons_wrapper .uai');
					if (icon) { icon.click(); }
				}
			});
			setTimeout(function () { busy = false; btn.removeAttribute('aria-busy'); }, 800);
		});
	}
	// Mobile panel top: just below the WordPress admin bar when it is on screen, else the top of the viewport.
	// (On phones the admin bar scrolls away with the page, so a fixed offset would leave a gap when scrolled.)
	function initPanelTop(root) {
		var set = function () {
			var ab = document.getElementById('wpadminbar');
			var top = ab ? Math.max(0, Math.round(ab.getBoundingClientRect().bottom)) : 0;
			root.style.setProperty('--iccs-hdr-panel-top', top + 'px');
		};
		new MutationObserver(function () { if (root.classList.contains('brx-open')) { set(); } }).observe(root, { attributes: true, attributeFilter: ['class'] });
		window.addEventListener('resize', set);
		set();
	}
	var ALL = { he: 'כל ה', en: 'All ', ar: 'كل ' };
	function initLinkParents(root) {
		var lang = (document.documentElement.lang || 'he').slice(0, 2);
		var mq = window.matchMedia('(max-width: 830px)');
		var links = [];
		root.querySelectorAll('.iccs-hdr__main .menu-item-has-children:not(.iccs-hdr__parent), .iccs-hdr__secondary .menu-item-has-children:not(.iccs-hdr__parent)').forEach(function (li) {
			var a = li.querySelector(':scope > .brx-submenu-toggle > a');
			var sub = li.querySelector(':scope > .sub-menu');
			if (!a || !sub || a.getAttribute('href') === '#') { return; }
			li.classList.add('iccs-hdr__linkparent');
			var item = document.createElement('li');
			item.className = 'menu-item iccs-hdr__all-item';
			var link = document.createElement('a');
			link.href = a.href;
			var name = a.textContent.trim();
			link.textContent = lang === 'en' ? ALL.en + name.toLowerCase() : (ALL[lang] || ALL.he) + name;
			item.appendChild(link);
			sub.insertBefore(item, sub.firstChild);
			links.push(a);
		});
		// On mobile the sub-menu button covers the row, so the page link is taken out of the tab order and the tree.
		var apply = function () {
			links.forEach(function (a) {
				if (mq.matches) { a.setAttribute('tabindex', '-1'); a.setAttribute('aria-hidden', 'true'); }
				else { a.removeAttribute('tabindex'); a.removeAttribute('aria-hidden'); }
			});
		};
		if (mq.addEventListener) { mq.addEventListener('change', apply); } else { mq.addListener(apply); }
		apply();
	}
	var LABELS = {
		he: ['פתיחת התפריט', 'סגירת התפריט'],
		en: ['Open menu', 'Close menu'],
		ar: ['فتح القائمة', 'إغلاق القائمة']
	};
	function initToggle(root) {
		var btn = root.querySelector('.iccs-hdr__mbar .brxe-toggle');
		var panel = root.querySelector('.brx-nav-nested-items');
		if (!btn || !panel) { return; }
		if (!panel.id) { panel.id = 'iccs-hdr-panel'; }
		btn.setAttribute('aria-controls', panel.id);
		var lang = (document.documentElement.lang || 'he').slice(0, 2);
		var labels = LABELS[lang] || LABELS.he;
		var sync = function () {
			var open = root.classList.contains('brx-open') && !root.classList.contains('brx-closing');
			btn.classList.toggle('is-active', open);
			btn.setAttribute('aria-expanded', open ? 'true' : 'false');
			btn.setAttribute('aria-label', labels[open ? 1 : 0]);
		};
		new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
		sync();
	}
	function init() {
		var root = document.querySelector('.iccs-hdr');
		if (!root) { return; }
		initParents(root);
		initLinkParents(root);
		initA11y(root);
		initPanelTop(root);
		initToggle(root);
	}
	if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }
})();
