// ===========================
// Configuración – API de cobalt.tools
// ===========================
const COBALT_API = 'https://api.cobalt.tools/';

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
  if (url.includes('tiktok.com'))                                          return 'TikTok';
  if (url.includes('instagram.com'))                                       return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch') || url.includes('fb.com')) return 'Facebook';
  if (url.includes('youtube.com') || url.includes('youtu.be'))            return 'YouTube';
  if (url.includes('twitter.com') || url.includes('x.com'))               return 'Twitter/X';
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
  setProgress(15, `Contactando servidor...`, '');

  try {
    setProgress(35, `Obteniendo video de ${platform}...`, '');

    const response = await fetch(COBALT_API, {
      method: 'POST',
      headers: {
        'Accept':       'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ url })
    });

    if (!response.ok) {
      throw new Error(`Error del servidor (${response.status}). Intenta de nuevo.`);
    }

    const data = await response.json();
    setProgress(70, 'Preparando descarga...', '');

    if (data.status === 'error') {
      throw new Error(getErrorMessage(data.error?.code));
    }

    if (data.status === 'picker') {
      // Carrusel de Instagram u otros
      if (data.picker && data.picker.length > 0) {
        setProgress(90, 'Descargando archivos...', '');
        for (const item of data.picker) {
          triggerBrowserDownload(item.url, platform);
          await sleep(400);
        }
        setProgress(100, '¡Completado!', '');
        setTimeout(() => {
          progressSection.classList.add('hidden');
          showSuccess(`${data.picker.length} archivo(s) de ${platform}`, null);
          saveToHistory(url, platform);
        }, 700);
      } else {
        throw new Error('No se encontraron videos en este enlace.');
      }

    } else if (data.status === 'tunnel' || data.status === 'redirect') {
      setProgress(90, 'Iniciando descarga...', '');
      triggerBrowserDownload(data.url, platform);
      setProgress(100, '¡Completado!', '');
      setTimeout(() => {
        progressSection.classList.add('hidden');
        showSuccess(`Video de ${platform}`, data.url);
        saveToHistory(url, platform);
      }, 700);

    } else {
      throw new Error('Respuesta inesperada. Intenta con otro enlace.');
    }

  } catch (err) {
    progressSection.classList.add('hidden');
    showError(err.message || 'Ocurrió un error inesperado. Intenta de nuevo.');
  } finally {
    state.downloading = false;
    resetDownloadBtn();
  }
}

function triggerBrowserDownload(url, platform) {
  const a = document.createElement('a');
  a.href = url;
  a.download = `${platform}_${Date.now()}.mp4`;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ===========================
// Mensajes de error de cobalt
// ===========================
function getErrorMessage(code) {
  const msgs = {
    'error.api.unreachable':          'No se pudo contactar el servicio de descarga. Intenta en unos momentos.',
    'error.api.fetch.fail':           'No se pudo obtener el video. El link puede ser privado o incorrecto.',
    'error.api.link.invalid':         'El enlace no es válido o no está soportado.',
    'error.api.link.unsupported':     'Esta plataforma o tipo de contenido no está soportado aún.',
    'error.api.content.too_long':     'El video es demasiado largo para descargarse.',
    'error.api.content.unavailable':  'El video no está disponible (privado, eliminado o región bloqueada).',
    'error.api.auth.required':        'Este video requiere inicio de sesión para descargarse.',
    'error.api.rate_exceeded':        'Demasiadas solicitudes. Espera un momento e intenta de nuevo.',
  };
  return msgs[code] || `No se pudo descargar el video. Verifica que el enlace sea correcto y el video sea público.`;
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
    const date = new Date(entry.date).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    });
    const short = entry.url.length > 45 ? entry.url.slice(0, 45) + '…' : entry.url;
    const item = document.createElement('div');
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
  document.getElementById('progress-bar').style.width        = `${percent}%`;
  document.getElementById('progress-percent').textContent    = `${Math.round(percent)}%`;
  document.getElementById('progress-label').textContent      = label;
  document.getElementById('progress-details').textContent    = details;
}

function showSuccess(label, downloadUrl) {
  successSection.classList.remove('hidden');
  document.getElementById('success-filename').textContent = label || 'Video descargado';
  const link = document.getElementById('success-link');
  if (downloadUrl) {
    link.href     = downloadUrl;
    link.download = 'video.mp4';
    link.style.display = '';
  } else {
    link.style.display = 'none';
  }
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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ===========================
// Init
// ===========================
renderHistory();
