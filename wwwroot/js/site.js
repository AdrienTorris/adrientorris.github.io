/* Light / dark theme toggle.
   Light is the default; the reader's choice is remembered in localStorage.
   A small inline script in each page's <head> applies a saved "dark" choice
   before the first paint, so there is no flash of the wrong theme. */
(function () {
  'use strict';

  var root = document.documentElement;
  var STORAGE_KEY = 'theme';

  function isDark() {
    return root.getAttribute('data-theme') === 'dark';
  }

  function syncButtons() {
    var dark = isDark();
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      button.setAttribute('aria-pressed', dark ? 'true' : 'false');
      var label = dark ? button.getAttribute('data-label-light') : button.getAttribute('data-label-dark');
      if (label) {
        button.setAttribute('aria-label', label);
        button.setAttribute('title', label);
      }
    }
  }

  function setTheme(theme) {
    if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (e) {
      /* Storage can be unavailable (private mode, blocked cookies): the toggle still works for this page. */
    }
    syncButtons();
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-theme-toggle]')) {
      setTheme(isDark() ? 'light' : 'dark');
    } else if (target.closest('[data-print]')) {
      window.print();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncButtons);
  } else {
    syncButtons();
  }
})();
