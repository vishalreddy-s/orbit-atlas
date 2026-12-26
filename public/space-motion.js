(() => {
  const scene = document.getElementById('space-scene');
  const button = document.getElementById('motion-toggle');
  if (!scene || !button) return;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = preference.matches;
  try {
    const saved = localStorage.getItem('orbit-atlas-motion');
    if (saved !== null) paused = saved === 'paused';
  } catch {}
  function apply() {
    document.documentElement.dataset.motion = paused ? 'paused' : 'running';
    if (paused) scene.pauseAnimations?.();
    else scene.unpauseAnimations?.();
    button.setAttribute('aria-pressed', String(paused));
    button.setAttribute('aria-label', paused ? 'Resume space animation' : 'Pause space animation');
    button.querySelector('.motion-label').textContent = paused ? 'Resume motion' : 'Pause motion';
    document.dispatchEvent(new Event('space-motion-change'));
  }
  button.addEventListener('click', () => {
    paused = !paused;
    try { localStorage.setItem('orbit-atlas-motion', paused ? 'paused' : 'running'); } catch {}
    apply();
  });
  preference.addEventListener('change', event => {
    paused = event.matches;
    apply();
  });
  apply();
})();
