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
