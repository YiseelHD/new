/* new file */
const STREAM_URL = 'https://cp.sonicpanel.stream/8004/stream';
const PANEL_INFO = 'https://cp.sonicpanel.stream/cp/get_info.php?p=8004';
const POLL_INTERVAL = 8000;

const el = {
  art: document.getElementById('artistArt'),
  bgArt: document.getElementById('bgArt'),
  bgArt2: document.getElementById('bgArt2'),
  title: document.getElementById('title'),
  sub: document.getElementById('sub'),
  playToggle: document.getElementById('playToggle'),
  listeners: document.getElementById('listeners'),
  volRange: document.getElementById('volRange'),
  volPercent: document.getElementById('volPercent'),
  viz: document.getElementById('viz'),
  // new menu elements
  historyBtn: document.getElementById('historyBtn'),
  menuPanel: document.getElementById('menuPanel'),
  menuClose: document.getElementById('menuClose'),
  menuArtImg: document.getElementById('menuArtImg'),
  menuTitle: document.getElementById('menuTitle'),
  menuSub: document.getElementById('menuSub'),
  menuListeners: document.getElementById('menuListeners'),
  menuBitrate: document.getElementById('menuBitrate'),
  // install prompt button
  installBtn: document.getElementById('installBtn')
};

let deferredInstallPrompt = null;

let audio;
let isPlaying = false;
let lastTitle = null;
let audioContext = null;
let analyser = null;
let dataArray = null;
let vizAnimation = null;

function setupAudio() {
  if (audio) return;
  audio = new Audio(STREAM_URL);
  audio.preload = 'none';
  audio.crossOrigin = "anonymous";
  // create audio context and analyser when user interacts (or when setupAudio called)
  try{
    if(!audioContext){
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = audioContext.createMediaElementSource(audio);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyser.connect(audioContext.destination);
      const bufferLength = analyser.frequencyBinCount;
      dataArray = new Uint8Array(bufferLength);
      startViz();
    }
  }catch(e){
    console.warn('WebAudio init failed', e);
  }
  // initialize volume from saved value or default 1.0
  const saved = parseFloat(localStorage.getItem('radio_vol'));
  audio.volume = (isFinite(saved) ? saved : 1);
  if(el.volRange) el.volRange.value = Math.round(audio.volume * 100);
  if(el.volPercent) el.volPercent.textContent = `${Math.round(audio.volume*100)}%`;
  audio.addEventListener('playing', () => updatePlayState(true));
  audio.addEventListener('pause', () => updatePlayState(false));
  audio.addEventListener('error', () => updatePlayState(false));
}

function updatePlayState(playing) {
  isPlaying = playing;
  if(el.playToggle){
    el.playToggle.textContent = playing ? '❚❚' : '▶';
    el.playToggle.setAttribute('aria-label', playing ? 'Pausa' : 'Reproducir');
  }
}

if(el.playToggle){
  el.playToggle.addEventListener('click', async () => {
    setupAudio();
    if (!audio) return;
    try {
      if (isPlaying) {
        audio.pause();
        updatePlayState(false);
      } else {
        await audio.play();
        updatePlayState(true);
      }
    } catch (e) {
      console.warn('Play toggle error', e);
    }
  });
}

// volume control events
if(el.volRange){
  el.volRange.addEventListener('input', (e)=>{
    const v = Math.max(0, Math.min(100, Number(e.target.value)));
    if(audio) audio.volume = v/100;
    el.volPercent.textContent = `${v}%`;
    localStorage.setItem('radio_vol', String(v/100));
  });
}

async function fetchPanel() {
  try {
    const res = await fetch(PANEL_INFO, {cache:'no-store'});
    const data = await res.json();
    applyPanelData(data);
  } catch (err) {
    console.error('Panel fetch error', err);
  }
}

function safeText(s){ return (s||'').toString(); }

function applyPanelData(data) {
  const titleRaw = safeText(data.title || data.song || '');
  if (titleRaw && titleRaw !== lastTitle) {
    lastTitle = titleRaw;
    el.title.textContent = titleRaw;
    // Try to extract artist and track for deezer search
    const parts = titleRaw.split(' - ').map(p => p.trim());
    let artist = parts.length>1 ? parts[0] : '';
    let track = parts.length>1 ? parts.slice(1).join(' - ') : parts[0];
    if (!artist) {
      // fallback: use djusername if available
      artist = data.djusername || '';
    }
    // ensure we immediately show any panel-provided art while Deezer is fetched
    setArtFromPanel(data);
    fetchItunesArt(artist, track).catch(()=>{/* keep panel art if iTunes fails */});
  }

  el.sub.textContent = `${data.djusername || data.djprofile ? data.djusername : 'No DJ'} · ${data.bitrate || '—'} kbps`;
  el.listeners.textContent = `${data.listeners || '0'} oyentes`;

  // update menu panel metadata if open
  if(el.menuTitle) el.menuTitle.textContent = lastTitle || '—';
  if(el.menuSub) el.menuSub.textContent = `${data.djusername || 'No DJ'}`;
  if(el.menuListeners) el.menuListeners.textContent = `Oyentes: ${data.listeners || '—'}`;
  if(el.menuBitrate) el.menuBitrate.textContent = `Bitrate: ${data.bitrate || '—'} kbps`;

  // historial eliminado — no action

  // if panel art is provided and no deezer image arrived yet, set it
  // siempre intentar usar el art proporcionado por el panel (evita que quede vacío)
  setArtFromPanel(data);
}

function setArtFromPanel(data){
  // robustly find an image from various possible fields
  if (!data) return;
  const candidates = [
    data.art,
    data.cover,
    data.image,
    data.song_image,
    data.current_song_art,
    data.album_cover,
    data.picture,
    data.thumb
  ].filter(Boolean);
  if(candidates.length){
    const newArt = normalizeUrl(candidates[0]);
    if (!el.art.src || (el.art.src && el.art.src !== newArt)) {
      loadArt(newArt);
    }
  }
}

// ensure protocol-relative URLs are normalized to explicit https
function normalizeUrl(url){
  if(!url) return url;
  // trim whitespace
  url = url.trim();
  // protocol-relative //example.com/path -> https://example.com/path
  if(url.startsWith('//')) return 'https:' + url;
  // add https:// if starts with single slash or missing protocol and a hostname-like pattern
  if(url.startsWith('/')) return window.location.origin + url;
  if(!/^https?:\/\//i.test(url) && url.match(/^[\w\-]+\.[\w\-]+/)) return 'https://' + url;
  return url;
}

// try iTunes API for better artist/track artwork
async function fetchItunesArt(artist, track){
  try{
    if(!artist && !track) throw new Error('no artist/track');
    // prefer track artwork via iTunes lookup by term; limit 1
    const q = encodeURIComponent(`${artist} ${track}`.trim());
    const url = `https://itunes.apple.com/search?term=${q}&limit=1&entity=song`;
    const res = await fetch(url);
    const data = await res.json();
    if(data && data.results && data.results.length){
      // iTunes returns artworkUrl100 - replace size with larger variant if needed
      let art = data.results[0].artworkUrl100;
      if(art){
        art = art.replace(/100x100bb\.jpg$/, '600x600bb.jpg');
        loadArt(art);
        return;
      }
    }
    // fallback: try artist lookup for artwork (artist entity gives no direct art, so try album)
    const q2 = encodeURIComponent(artist.trim());
    const url2 = `https://itunes.apple.com/search?term=${q2}&limit=1&entity=album`;
    const res2 = await fetch(url2);
    const data2 = await res2.json();
    if(data2 && data2.results && data2.results.length){
      let art2 = data2.results[0].artworkUrl100;
      if(art2){
        art2 = art2.replace(/100x100bb\.jpg$/, '600x600bb.jpg');
        loadArt(art2);
        return;
      }
    }
  }catch(e){
    console.warn('iTunes fetch failed', e);
  }
  throw new Error('no itunes art');
}

function loadArt(url){
  if(!url) return;
  url = normalizeUrl(url);
  el.art.classList.add('loading');
  const img = new Image();
  // set crossOrigin before assigning src to avoid taint issues
  img.crossOrigin = "anonymous";
  img.onload = () => {
    el.art.src = url;
    // update menu/history image as well
    if(el.menuArtImg){
      el.menuArtImg.crossOrigin = "anonymous";
      el.menuArtImg.src = url;
      // if image already cached it may be complete — ensure visible state
      if(el.menuArtImg.complete) el.menuArtImg.classList && el.menuArtImg.classList.add('visible');
    }
    // set blurred background image and make it visible
    if(el.bgArt){
      // reset previous state so new image transition always triggers
      el.bgArt.classList.remove('visible');
      el.bgArt.style.opacity = '';
      el.bgArt.crossOrigin = "anonymous";
      el.bgArt.onload = () => el.bgArt.classList.add('visible');
      el.bgArt.src = url;
      // if the background image is cached and complete, ensure class is added
      if(el.bgArt.complete) el.bgArt.classList.add('visible');
    }
    // secondary blurred layer with reduced opacity for depth
    if(el.bgArt2){
      el.bgArt2.classList.remove('visible');
      el.bgArt2.style.opacity = '0';
      el.bgArt2.crossOrigin = "anonymous";
      el.bgArt2.onload = () => { el.bgArt2.classList.add('visible'); el.bgArt2.style.opacity = '0.45'; };
      el.bgArt2.src = url;
      if(el.bgArt2.complete){ el.bgArt2.classList.add('visible'); el.bgArt2.style.opacity = '0.45'; }
    }
    el.art.classList.remove('loading');

    // new: derive accent color from image and apply to player
    applyAccentFromImage(img);
  };
  img.onerror = () => {
    el.art.classList.remove('loading');
  };
  img.src = url;
}

function applyAccentFromImage(img){
  try{
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    // sample smaller canvas for performance
    const w = 80, h = 80;
    c.width = w; c.height = h;
    // draw centered crop to better represent main subject
    const sx = Math.max(0, (img.width - img.height)/2);
    const sy = Math.max(0, (img.height - img.width)/2);
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, w, h);
    const data = ctx.getImageData(0,0,w,h).data;
    let r=0,g=0,b=0,count=0;
    for(let i=0;i<data.length;i+=4){
      const alpha = data[i+3];
      if(alpha<125) continue;
      r+=data[i]; g+=data[i+1]; b+=data[i+2]; count++;
    }
    if(count===0) return;
    r=Math.round(r/count); g=Math.round(g/count); b=Math.round(b/count);
    // create two variants: opaque accent for backgrounds and bright foreground for controls
    const accent = `rgba(${r},${g},${b},0.14)`;
    // pick foreground as white or dark depending on luminance
    const luminance = (0.2126*r + 0.7152*g + 0.0722*b);
    const fg = luminance < 160 ? '#ffffff' : '#0b0b0b';
    document.documentElement.style.setProperty('--player-accent', accent);
    document.documentElement.style.setProperty('--player-foreground', fg);
    // subtle tint to center background for depth
    document.querySelector('.center').style.background = `linear-gradient(180deg, rgba(${r},${g},${b},0.04), rgba(0,0,0,0.02))`;

    // FORCE a small repaint and add a transient class so transitions trigger visibly
    const center = document.querySelector('.center');
    if(center){
      center.classList.remove('accent-updated');
      // force reflow
      void center.offsetWidth;
      center.classList.add('accent-updated');
      // remove the class after transition to allow re-trigger on next image change
      clearTimeout(center._accentTimeout);
      center._accentTimeout = setTimeout(()=> center.classList.remove('accent-updated'), 800);
    }
  }catch(e){
    console.warn('accent derive failed', e);
  }
}

function startViz(){
  if(!el.viz || !analyser) return;
  const canvas = el.viz;
  const ctx = canvas.getContext('2d');
  // adapt resolution to device for crisp bars
  function resize(){
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.floor(canvas.clientWidth * ratio);
    canvas.height = Math.floor(canvas.clientHeight * ratio);
    ctx.scale(ratio, ratio);
  }
  resize();
  window.addEventListener('resize', resize);

  const bars = 48; // number of bars
  function draw(){
    vizAnimation = requestAnimationFrame(draw);
    analyser.getByteFrequencyData(dataArray);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.clearRect(0,0, width, height);
    // background subtle fade
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(0,0,width,height);
    const barWidth = (width - (bars-1)*4) / bars;
    for(let i=0;i<bars;i++){
      const idx = Math.floor(i * (dataArray.length / bars));
      const v = dataArray[idx] / 255;
      const barH = Math.max(2, v * height);
      const x = i * (barWidth + 4);
      const y = height - barH;
      // gradient based on current accent color
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--player-foreground').trim() || '#fff';
      const g = ctx.createLinearGradient(x, y, x, y + barH);
      // use semi-transparent tint for top and stronger near base
      g.addColorStop(0, 'rgba(255,255,255,0.9)');
      g.addColorStop(0.6, `rgba(255,255,255,0.6)`);
      g.addColorStop(1, 'rgba(255,255,255,0.18)');
      ctx.fillStyle = g;
      roundRect(ctx, x, y, barWidth, barH, 3);
      ctx.fill();
      // subtle glow
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, y, barWidth, 2);
    }
  }
  function roundRect(ctx, x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.lineTo(x+w-r,y);
    ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r);
    ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);
    ctx.quadraticCurveTo(x,y+h,x,y+h-r);
    ctx.lineTo(x,y+r);
    ctx.quadraticCurveTo(x,y,x+r,y);
    ctx.closePath();
  }
  cancelAnimationFrame(vizAnimation);
  draw();
}

/* stop viz if needed (not strictly required but good cleanup) */
function stopViz(){
  if(vizAnimation) cancelAnimationFrame(vizAnimation);
}

/* start polling */
fetchPanel();
setInterval(fetchPanel, POLL_INTERVAL);

/* expose play on tap for mobile - create audio but don't autoplay */
document.body.addEventListener('touchstart', () => setupAudio(), {once:true});

// menu toggle behavior
if(el.historyBtn && el.menuPanel && el.menuClose){
  function openMenu(){
    el.menuPanel.setAttribute('aria-hidden','false');
    // populate art and fields (use el.art if available, fallback to bgArt)
    const artSrc = (el.art && el.art.src) ? el.art.src : (el.bgArt && el.bgArt.src ? el.bgArt.src : '');
    if(el.menuArtImg) el.menuArtImg.src = artSrc;
    if(el.menuTitle) el.menuTitle.textContent = el.title.textContent || '—';
    if(el.menuSub) el.menuSub.textContent = el.sub.textContent || '—';
    if(el.menuListeners) el.menuListeners.textContent = el.listeners.textContent || 'Oyentes: —';
  }
  function closeMenu(){
    el.menuPanel.setAttribute('aria-hidden','true');
  }
  el.historyBtn.addEventListener('click', (e)=> { openMenu(); });
  el.menuClose.addEventListener('click', closeMenu);
  // close if click outside
  document.addEventListener('click', (ev)=>{
    if(!el.menuPanel) return;
    if(el.menuPanel.getAttribute('aria-hidden')==='true') return;
    const inside = el.menuPanel.contains(ev.target) || (el.historyBtn && el.historyBtn.contains(ev.target));
    if(!inside) closeMenu();
  });
}

// show install UI when available
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if(el.installBtn){
    el.installBtn.hidden = false;
  }
});

if(el.installBtn){
  el.installBtn.addEventListener('click', async () => {
    if(!deferredInstallPrompt) return;
    try{
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      // hide regardless of choice
      el.installBtn.hidden = true;
      deferredInstallPrompt = null;
      console.log('PWA install choice', choice);
    }catch(err){
      console.warn('Install prompt failed', err);
    }
  });
}

// hide button after installed
window.addEventListener('appinstalled', () => {
  if(el.installBtn) el.installBtn.hidden = true;
});

// register service worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(err => {
      console.warn('SW registration failed:', err);
    });
  });
}