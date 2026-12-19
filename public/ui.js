// Reveals landing sections as they scroll into view. Skipped when the user prefers reduced motion.
const shouldAnimate = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

if (shouldAnimate && 'IntersectionObserver' in window) {
  const targets = document.querySelectorAll('.works, .statement, .ledger .rows li, .scene, .kinds li, .bento-head, .tile, .steps4 li, .wont, .faq, .closer');
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('in');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.15 });
  targets.forEach((node) => {
    node.classList.add('reveal');
    observer.observe(node);
  });
}

// Sidebar rows scroll the app's own pane instead of the page.
const panes = document.getElementById('panes');
document.querySelectorAll('.side a.side-row').forEach((row) => {
  row.addEventListener('click', (event) => {
    event.preventDefault();
    const section = document.querySelector(row.getAttribute('href'))?.closest('section');
    if (!section || section.hidden) return;
    document.querySelectorAll('.side a.side-row').forEach((r) => r.classList.toggle('is-active', r === row));
    panes.scrollTo({ top: section.offsetTop - panes.offsetTop, behavior: shouldAnimate ? 'smooth' : 'auto' });
  });
});
