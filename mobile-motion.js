// A small image atlas drives the story while the seekable video buffers.
window.initMobileStory = function () {
  'use strict';
  const root = document.documentElement;
  const story = document.querySelector('.story');
  const stage = document.querySelector('.story-stage');
  const poster = document.createElement('img');
  poster.className = 'motion-poster'; poster.alt = ''; poster.setAttribute('aria-hidden', 'true');
  poster.decoding = 'async';
  poster.src = './assets/fire-mobile-poster.webp';
  const shade = document.querySelector('.story-shade');
  stage.insertBefore(poster, shade);
  const preview = document.createElement('canvas');
  const frameSize = 160, framesPerScene = 8;
  preview.width = preview.height = frameSize;
  preview.className = 'motion-preview';
  preview.setAttribute('aria-hidden', 'true');
  stage.insertBefore(preview, shade);
  const previewContext = preview.getContext('2d', {alpha: false});
  const atlas = new Image();
  let previewStarted = false, previewSettled = false, previewReady = false, lastPreviewFrame = -1;
  const chapters = [...document.querySelectorAll('[data-chapter]')];
  const buttons = [...document.querySelectorAll('[data-scene]')];
  const tracks = buttons.map(button => button.querySelector('i'));
  const toggle = document.querySelector('.motion-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ids = ['fire', 'slice', 'wrap'];
  const clips = ids.map((id, index) => {
    const video = document.createElement('video');
    video.className = 'story-video';
    video.muted = true; video.defaultMuted = true;
    video.playsInline = true; video.preload = 'auto';
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.disablePictureInPicture = true;
    stage.insertBefore(video, shade);
    const clip = {video, id, state:'idle', busy:false, ready:false, wanted:0, lastSeek:0};
    video.addEventListener('loadeddata', () => { clip.ready = true; wake(); });
    video.addEventListener('seeked', () => {
      clip.busy = false;
      if (active === index && Math.abs(video.currentTime - clip.wanted) < .25) video.classList.add('is-ready');
      wake();
    });
    video.addEventListener('error', () => {
      clip.busy = false; clip.ready = false; clip.state = 'failed';
      video.classList.remove('is-ready');
      wake();
    });
    return clip;
  });
  let enabled = false, disabled = false, visible = true;
  let active = -1, target = 0, progress = 0, raf = 0, previousTime = 0;
  let travel = 1, start = 0, loading = 0;
  root.classList.add('video-motion');

  function wake() {
    if (!raf && enabled && visible && !document.hidden) raf = requestAnimationFrame(tick);
  }
  function startPreview() {
    if (previewStarted) return;
    previewStarted = true;
    atlas.onload = atlas.onerror = event => {
      previewSettled = true;
      previewReady = event.type === 'load' && Boolean(previewContext);
      root.classList.add('story-fonts-ready');
      warm();
      wake();
    };
    atlas.fetchPriority = 'high';
    atlas.src = './assets/motion/mobile-preview.webp';
  }
  function drawPreview(scene, local) {
    if (!previewReady) {
      poster.style.transform = `scale(${1 + .08 * local})`;
      return;
    }
    const frame = Math.round(local * (framesPerScene - 1));
    const index = scene * framesPerScene + frame;
    if (index === lastPreviewFrame) return;
    previewContext.drawImage(atlas, frame * frameSize, scene * frameSize, frameSize, frameSize, 0, 0, frameSize, frameSize);
    lastPreviewFrame = index;
    preview.classList.add('is-ready');
  }
  async function load(clip) {
    const connection = navigator.connection;
    const slow = connection?.effectiveType && connection.effectiveType !== '4g';
    if (!previewSettled || clip.state !== 'idle' || loading >= (slow ? 1 : 2)
      || !enabled || !visible || document.hidden || connection?.saveData) return;
    clip.state = 'loading'; loading++;
    try {
      const path = `./assets/motion/${clip.id}-mobile.mp4`;
      let source = path;
      if (location.protocol !== 'file:') {
        const response = await fetch(path, {priority: 'low'});
        if (!response.ok) throw new Error('Video unavailable');
        source = URL.createObjectURL(await response.blob());
      }
      clip.video.src = source;
      clip.video.load();
      clip.state = 'loaded';
    } catch (_) { clip.state = 'failed'; }
    finally { loading--; warm(); wake(); }
  }
  function warm() {
    const index = Math.max(0, active);
    load(clips[index]);
    const connection = navigator.connection;
    // On slow connections, spend bandwidth on the current scene only.
    if ((!connection?.effectiveType || connection.effectiveType === '4g') && clips[index].state === 'loaded') {
      for (const candidate of [index + 1, index - 1, 2]) if (clips[candidate]) load(clips[candidate]);
    }
  }
  function chapter(scene, local) {
    if (scene !== active) {
      active = scene;
      poster.src = `./assets/${ids[scene]}-mobile-poster.webp`;
      clips[scene].video.classList.remove('is-ready');
      clips.forEach((clip, index) => clip.video.classList.toggle('is-current', index === scene));
      chapters.forEach((el, index) => {
        el.classList.toggle('is-current', index === scene);
        el.inert = index !== scene; el.setAttribute('aria-hidden', String(index !== scene));
      });
      buttons.forEach((button, index) => {
        button.classList.toggle('is-active', index === scene);
        if (index === scene) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
      });
      stage.dataset.scene = ids[scene];
      warm();
    }
    tracks.forEach((track, index) => track.style.transform = `scaleX(${index < scene ? 1 : index === scene ? local : 0})`);
  }
  function tick(now) {
    raf = 0;
    if (!enabled || !visible || document.hidden) { previousTime = 0; return; }
    const dt = previousTime ? Math.min(50, now - previousTime) : 16.7;
    previousTime = now;
    const difference = target - progress;
    progress = Math.abs(difference) < .0002 ? target : progress + difference * (1 - Math.exp(-dt / 105));
    const p = Math.min(2.999999, progress * 3), scene = Math.floor(p), local = p - scene;
    chapter(scene, local);
    drawPreview(scene, local);
    const clip = clips[scene], video = clip.video;
    if (clip.ready && Number.isFinite(video.duration)) {
      clip.wanted = Math.round(local * Math.max(0, video.duration - 1 / 24) * 24) / 24;
      // Never queue currentTime writes while the decoder is seeking. Keep only the latest target.
      if (!clip.busy && !video.seeking) {
        const distance = Math.abs(video.currentTime - clip.wanted);
        if (distance <= 1 / 48) video.classList.add('is-ready');
        else if (now - clip.lastSeek >= 32) {
          clip.busy = true; clip.lastSeek = now;
          video.currentTime = clip.wanted;
        }
      }
    }
    if (progress !== target || (clip.ready && Math.abs(video.currentTime - clip.wanted) > 1 / 48 && !clip.busy)) wake();
    else previousTime = 0;
  }
  function scroll() {
    target = Math.max(0, Math.min(1, (scrollY - start) / travel));
    wake();
  }
  function measure() {
    start = scrollY + story.getBoundingClientRect().top;
    travel = Math.max(1, story.offsetHeight - stage.offsetHeight);
    scroll();
  }
  function setMotion() {
    enabled = !disabled && !reduced.matches;
    root.classList.toggle('motion-enabled', enabled);
    toggle.disabled = reduced.matches;
    toggle.setAttribute('aria-pressed', String(!enabled));
    toggle.setAttribute('aria-label', reduced.matches ? 'Анимация отключена настройкой устройства' : enabled ? 'Выключить анимацию' : 'Включить анимацию');
    toggle.querySelector('span').textContent = reduced.matches ? 'Движение уменьшено' : enabled ? 'Без анимации' : 'Включить анимацию';
    if (!enabled) {
      root.classList.add('story-fonts-ready');
      cancelAnimationFrame(raf); raf = 0; previousTime = 0;
      chapter(0, 0);
    } else { active = -1; startPreview(); warm(); }
    measure();
  }
  function goScene(scene) {
    if (!enabled) { story.scrollIntoView(); return; }
    load(clips[scene]);
    scrollTo({top:start + travel * ((scene + .025) / 3), behavior:'smooth'});
  }
  buttons.forEach(button => button.addEventListener('click', () => goScene(Number(button.dataset.scene))));
  document.querySelectorAll('[data-scene-link]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); goScene(Number(link.dataset.sceneLink)); }));
  document.querySelector('[data-next-scene]').addEventListener('click', () => goScene(Math.min(2, active + 1)));
  toggle.addEventListener('click', () => {
    const inside = story.getBoundingClientRect().bottom > 0 && story.getBoundingClientRect().top < innerHeight;
    disabled = !disabled; setMotion(); if (inside) scrollTo({top:start, behavior:'instant'});
  });
  reduced.addEventListener('change', setMotion);
  addEventListener('scroll', scroll, {passive:true});
  // Mobile browser chrome changes the window height on every swipe. Observe actual layout instead.
  new ResizeObserver(measure).observe(stage);
  new ResizeObserver(measure).observe(story);
  addEventListener('pageshow', measure);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; previousTime = 0; }
    else { warm(); scroll(); }
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) { warm(); scroll(); }
    else { cancelAnimationFrame(raf); raf = 0; previousTime = 0; }
  }).observe(story);
  setMotion();
};
