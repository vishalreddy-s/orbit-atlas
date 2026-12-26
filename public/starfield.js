(() => {
  const canvases = [...document.querySelectorAll('canvas.cosmic-stars')];
  if (!canvases.length) return;
  const colors = ['222,233,255','181,207,255','245,233,205','211,199,255'];
  const layers = [];
  let frame = 0, previous = 0, lastFlare = 0, cursor = 0;
  const flares = [];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  function randomGenerator(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function build(canvas, seed) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const base = document.createElement('canvas');
    base.width = canvas.width;
    base.height = canvas.height;
    const paint = base.getContext('2d');
    paint.setTransform(scale, 0, 0, scale, 0, 0);
    const rand = randomGenerator(seed);
    const candidates = [];
    const count = Math.round(width * height / 1250);
    for (let i = 0; i < count; i++) {
      const x = rand() * width, y = rand() * height;
      const magnitude = rand();
      const color = colors[Math.floor(rand() * colors.length)];
      const radius = magnitude > .97 ? 1.25 + rand() * .55 : .35 + rand() * .68;
      const opacity = magnitude > .97 ? .82 : .19 + rand() * .49;
      paint.beginPath();
      paint.fillStyle = 'rgba(' + color + ',' + opacity + ')';
      paint.arc(x, y, radius, 0, Math.PI * 2);
      paint.fill();
      if (magnitude > .78) candidates.push({x, y, color, radius});
    }
    return {canvas, ctx, base, candidates, width, height};
  }
  function flare(layer, star, strength) {
    const {ctx} = layer;
    const size = star.radius * 7 + 3;
    const glow = ctx.createRadialGradient(star.x, star.y, 0, star.x, star.y, size);
    glow.addColorStop(0, 'rgba(' + star.color + ',' + (.75 * strength) + ')');
    glow.addColorStop(.2, 'rgba(' + star.color + ',' + (.28 * strength) + ')');
    glow.addColorStop(1, 'rgba(' + star.color + ',0)');
    ctx.fillStyle = glow;
    ctx.fillRect(star.x-size, star.y-size, size*2, size*2);
    ctx.fillStyle = 'rgba(245,248,255,' + strength + ')';
    ctx.beginPath();
    const spike = size * .65, thin = .45 + strength * .22;
    ctx.moveTo(star.x, star.y-spike);
    ctx.quadraticCurveTo(star.x+thin, star.y-thin, star.x+spike*.78, star.y);
    ctx.quadraticCurveTo(star.x+thin, star.y+thin, star.x, star.y+spike);
    ctx.quadraticCurveTo(star.x-thin, star.y+thin, star.x-spike*.78, star.y);
    ctx.quadraticCurveTo(star.x-thin, star.y-thin, star.x, star.y-spike);
    ctx.fill();
  }
  function draw(time) {
    for (const layer of layers) {
      layer.ctx.clearRect(0, 0, layer.width, layer.height);
      layer.ctx.drawImage(layer.base, 0, 0, layer.width, layer.height);
    }
    if (!time) return;
    if (time - lastFlare > 650) {
      const options = layers.filter(layer => layer.candidates.length);
      if (options.length) {
        const layer = options[cursor % options.length];
        const index = (Math.imul(cursor + 1, 2654435761) >>> 0) % layer.candidates.length;
        flares.push({layer, star: layer.candidates[index], start: time});
        cursor++;
      }
      lastFlare = time;
    }
    for (let i = flares.length - 1; i >= 0; i--) {
      const item = flares[i], progress = (time - item.start) / 2000;
      if (progress >= 1) { flares.splice(i, 1); continue; }
      flare(item.layer, item.star, Math.sin(Math.PI * progress) ** 2);
    }
  }
  function tick(time) {
    frame = requestAnimationFrame(tick);
    if (time - previous < 33) return;
    previous = time;
    draw(time);
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    flares.length = 0;
    lastFlare = 0;
    const paused = document.documentElement.dataset.motion === 'paused' ||
      (!document.documentElement.dataset.motion && reduced.matches);
    if (paused || document.hidden) draw(0);
    else frame = requestAnimationFrame(tick);
  }
  function resize() {
    layers.length = 0;
    canvases.forEach((canvas, i) => {
      const layer = build(canvas, 731 + i * 103);
      if (layer) layers.push(layer);
    });
    flares.length = 0;
    draw(0);
  }
  resize();
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(resize);
    canvases.forEach(canvas => observer.observe(canvas));
  } else window.addEventListener('resize', resize);
  document.addEventListener('space-motion-change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
})();
