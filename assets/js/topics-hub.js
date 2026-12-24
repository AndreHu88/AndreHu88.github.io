(function () {
  'use strict';

  var hub = document.querySelector('[data-topics-hub]');
  if (!hub) return;

  var viewButtons = Array.from(hub.querySelectorAll('[data-topics-view]'));
  var viewPanels = Array.from(hub.querySelectorAll('[data-topics-panel]'));
  var domainButtons = Array.from(hub.querySelectorAll('[data-domain-tab]'));
  var domainPanes = Array.from(hub.querySelectorAll('[data-domain-pane]'));

  var domainKeys = domainButtons.map(function (btn) {
    return btn.getAttribute('data-domain-tab');
  });

  function activateView(viewName, updateHash) {
    viewButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-topics-view') === viewName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    viewPanels.forEach(function (panel) {
      panel.hidden = panel.getAttribute('data-topics-panel') !== viewName;
    });
    if (updateHash && window.history && window.history.replaceState) {
      var hash = viewName === 'domains' ? '' : '#' + viewName;
      window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
    }
  }

  function activateDomain(domainKey, updateHash) {
    if (domainKeys.indexOf(domainKey) === -1) return;
    activateView('domains', false);
    domainButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-domain-tab') === domainKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    domainPanes.forEach(function (pane) {
      pane.hidden = pane.getAttribute('data-domain-pane') !== domainKey;
    });
    if (updateHash && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + domainKey);
    }
  }

  function syncFromHash() {
    var raw = (window.location.hash || '').replace(/^#/, '');
    if (!raw) return;
    if (raw === 'pathways' || raw === 'checklists' || raw === 'domains') {
      activateView(raw, false);
      return;
    }
    if (domainKeys.indexOf(raw) !== -1) {
      activateDomain(raw, false);
      return;
    }
    // Support #domain-section anchors like #investing-accounting
    var matchedDomain = domainKeys.find(function (key) {
      return raw.indexOf(key + '-') === 0;
    });
    if (matchedDomain) {
      activateDomain(matchedDomain, false);
      var target = document.getElementById(raw);
      if (target) {
        setTimeout(function () {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
      }
    }
  }

  viewButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activateView(btn.getAttribute('data-topics-view'), true);
    });
  });

  domainButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activateDomain(btn.getAttribute('data-domain-tab'), true);
    });
  });

  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
})();
