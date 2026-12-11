/*
 * skin.js — the small scroll animation for the site-wide skin.
 * Page content "reveals" (fades and slides up) as it scrolls into view. It does nothing for
 * visitors who prefer reduced motion, and if anything goes wrong the content just stays visible.
 */
(function () {
  'use strict';
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // What gets revealed: the page title and each top-level block of the page's content.
  var targets = document.querySelectorAll(
    'main .wp-block-post-title, main .wp-block-post-content > *, main .entry-content > *'
  );
  if (!targets.length) return;

  document.documentElement.classList.add('va-js');            // from now on, .va-reveal starts hidden

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('va-in');
      observer.unobserve(entry.target);                         // reveal once, then leave it alone
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });

  Array.prototype.forEach.call(targets, function (el, i) {
    el.classList.add('va-reveal');
    el.style.transitionDelay = Math.min(i, 6) * 60 + 'ms';     // a gentle stagger for the first few
    observer.observe(el);
  });

  // Safety net: never leave content hidden if something odd happens.
  window.setTimeout(function () {
    Array.prototype.forEach.call(document.querySelectorAll('.va-reveal:not(.va-in)'), function (el) {
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight) el.classList.add('va-in');
    });
  }, 1500);
})();
