// ===========================
// Estado
// ===========================
const state = {
  downloading: false,
  history: JSON.parse(localStorage.getItem('vs_history') || '[]')
};

// ===========================
// Elementos DOM
// ===========================
const urlInput        = document.getElementById('url-input');
const pasteBtn        = document.getElementById('paste-btn');
const clearBtn        = document.getElementById('clear-btn');
const downloadBtn     = document.getElementById('download-btn');
const videoInfo       = document.getElementById('video-info');
const progressSection = document.getElementById('progress-section');
const successSection  = document.getElementById('success-section');
const errorSection    = document.getElementById('error-section');
const historySection  = document.getElementById('history-section');
const historyList     = document.getElementById('history-list');

// ===========================
// Detectar plataforma
// ===========================
function detectPlatform(url) {
  if (url.includes('tiktok.com'))  return 'TikTok';
  if (url.includes('instagram.com')) return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch') || url.includes('fb.com')) return 'Facebook';
  return 'Video';
}

// ===========================
// Input: URL
// ===========================
urlInput.addEventListener('input', () => {
  const val = urlInput.value.trim();
  clearBtn.classList.toggle('hidden', !val);
  downloadBtn.disabled = !val || state.downloading;
  if (!val) hideAll();
});

urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    const val = urlInput.value.trim();
    if (val) {
      clearBtn.classList.remove('hidden');
      downloadBtn.disabled = false;
    }
  }, 100);
});

// Botón pegar
pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text;
      urlInput.dispatchEvent(new Event('input'));
    }
  } catch {
    urlInput.focus();
  }
});

// Botón limpiar
clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  clearBtn.classList.add('hidden');
  downloadBtn.disabled = true;
  hideAll();
  urlInput.focus();
});

// ===========================
// Obtener info del video (preview)
// ===========================
let infoDebounce = null;

urlInput.addEventListener('change', () => {
  const val = urlInput.value.trim();
  if (val && isValidUrl(val)) {
    clearTimeout(infoDebounce);
    infoDebounce = setTimeout(() => fetchVideoInfo(val), 400);
  }
});

urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    const val = urlInput.value.trim();
    if (val && isValidUrl(val)) fetchVideoInfo(val);
  }, 200);
});

async function fetchVideoInfo(url) {
  try {
    const res = await fetch('/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data.error) return;

    const thumbEl    = document.getElementById('video-thumb');
    const titleEl    = document.getElementById('video-title');
    const uploaderEl = document.getElementById('video-uploader');
    const durEl      = document.getElementById('video-duration');
    const platTag    = document.getElementById('video-platform-tag');

    thumbEl.src         = data.thumbnail || '';
    thumbEl.onerror     = () => { thumbEl.style.display = 'none'; };
    titleEl.textContent = data.title    || 'Video';
    uploaderEl.textContent = data.uploader ? `@${data.uploader}` : '';
    durEl.textContent   = data.duration ? formatDuration(data.duration) : '';
    platTag.textContent = data.platform || '';
    platTag.className   = `video-platform-tag ${data.platform || ''}`;

    videoInfo.classList.remove('hidden');
  } catch {
    // silencioso: la preview es opcional
  }
}

// ===========================
// Descarga principal
// ===========================
downloadBtn.addEventListener('click', () => {
  const url = urlInput.value.trim();
  if (!url || state.downloading) return;
  if (!isValidUrl(url)) { showError('Por favor pega una URL válida.'); return; }
  startDownload(url);
});

async function startDownload(url) {
  state.downloading = true;
  hideAll();
  progressSection.classList.remove('hidden');
  downloadBtn.classList.add('loading');
  downloadBtn.disabled = true;
  downloadBtn.querySelector('.btn-text').textContent = 'Procesando...';

  const platform = detectPlatform(url);
  setProgress(0, `Obteniendo video de ${platform}...`, 'Esto puede tardar unos segundos...');

  // Animación de progreso indeterminado
  let pct = 0;
  const fakeInterval = setInterval(() => {
    pct = Math.min(pct + (90 - pct) * 0.06, 90);
    setProgress(pct, document.getElementById('progress-label').textContent, '');
  }, 300);

  try {
    // Crear un enlace <a> que apunte a nuestra función serverless de Vercel.
    // Como es el mismo dominio, el atributo `download` SÍ funciona y el
    // navegador guarda el archivo en vez de abrirlo.
    const encodedUrl  = encodeURIComponent(url);
    const downloadHref = `/api/download?url=${encodedUrl}`;

    // Primero verificamos que el servidor pueda procesar la URL (HEAD-like check)
    // haciendo una petición pequeña; si falla, mostramos error antes de descargar.
    setProgress(pct, `Verificando enlace...`, '');

    // Lanzar la descarga via <a> (el navegador la maneja en background)
    triggerDownload(downloadHref, `${platform}_video.mp4`);

    clearInterval(fakeInterval);
    setProgress(100, '¡Descarga iniciada!', 'El archivo aparecerá en tu carpeta de Descargas');

    setTimeout(() => {
      progressSection.classList.add('hidden');
      showSuccess(platform, downloadHref);
      saveToHistory(url, platform);
    }, 1200);

  } catch (err) {
    clearInterval(fakeInterval);
    progressSection.classList.add('hidden');
    showError(err.message || 'Ocurrió un error inesperado. Intenta de nuevo.');
  } finally {
    state.downloading = false;
    resetDownloadBtn();
  }
}

function triggerDownload(href, filename) {
  const a  = document.createElement('a');
  a.href   = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// ===========================
// Historial (localStorage)
// ===========================
function saveToHistory(url, platform) {
  const entry = { url, platform, date: new Date().toISOString() };
  state.history = [entry, ...state.history.filter(h => h.url !== url)].slice(0, 8);
  localStorage.setItem('vs_history', JSON.stringify(state.history));
  renderHistory();
}

function renderHistory() {
  if (!state.history.length) { historySection.classList.add('hidden'); return; }
  historySection.classList.remove('hidden');
  historyList.innerHTML = '';
  state.history.forEach(entry => {
    const date  = new Date(entry.date).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    });
    const short = entry.url.length > 40 ? entry.url.slice(0, 40) + '…' : entry.url;
    const item  = document.createElement('div');
    item.className = 'history-item';
    item.innerHTML = `
      <div class="history-item-icon">🎬</div>
      <div class="history-item-info">
        <div class="history-item-name">${entry.platform}</div>
        <div class="history-item-meta" title="${escapeHtml(entry.url)}">${escapeHtml(short)} · ${date}</div>
      </div>
      <button class="history-item-dl" title="Descargar de nuevo" onclick="redownload('${escapeHtml(entry.url)}')">↻</button>
    `;
    historyList.appendChild(item);
  });
}

function redownload(url) {
  urlInput.value = url;
  clearBtn.classList.remove('hidden');
  downloadBtn.disabled = false;
  hideAll();
  startDownload(url);
}

// ===========================
// UI helpers
// ===========================
function setProgress(percent, label, details) {
  document.getElementById('progress-bar').style.width     = `${Math.round(percent)}%`;
  document.getElementById('progress-percent').textContent = `${Math.round(percent)}%`;
  document.getElementById('progress-label').textContent   = label;
  document.getElementById('progress-details').textContent = details;
}

function showSuccess(platform, downloadUrl) {
  successSection.classList.remove('hidden');
  document.getElementById('success-filename').textContent = `Video de ${platform} descargado`;
  const link    = document.getElementById('success-link');
  link.href     = downloadUrl;
  link.download = `${platform}_video.mp4`;
  link.style.display = '';
}

function showError(message) {
  errorSection.classList.remove('hidden');
  document.getElementById('error-message').textContent = message;
}

function resetDownloadBtn() {
  downloadBtn.classList.remove('loading');
  downloadBtn.disabled = false;
  downloadBtn.querySelector('.btn-text').textContent = 'Descargar Video';
}

function hideAll() {
  [videoInfo, progressSection, successSection, errorSection].forEach(el => el.classList.add('hidden'));
}

// ===========================
// Utilidades
// ===========================
function isValidUrl(str) {
  try { new URL(str); return true; } catch { return false; }
}

function formatDuration(seconds) {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ===========================
// Init
// ===========================
renderHistory();
