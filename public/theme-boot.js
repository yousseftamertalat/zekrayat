/* Paint the right theme and direction before the first frame.
   A file of its own, loaded in <head>, so the strict CSP does not need an
   exception for an inline script. */
(function () {
  var lang = localStorage.getItem('zk.lang') || ((navigator.language || 'ar').toLowerCase().indexOf('ar') === 0 ? 'ar' : 'en');
  var pref = localStorage.getItem('zk.theme') || 'system';
  var dark = pref === 'dark' || (pref === 'system' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  var root = document.documentElement;
  root.lang = lang;
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.themePref = pref;
})();
