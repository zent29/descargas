// ===========================
// Estado de la aplicación
// ===========================
const state = {
  downloading: false,
  currentUrl: '',
  eventSource: null
};

// ===========================
// Elementos DOM
// ===========================
const urlInput       = document.getElementById('url-input');
const pasteBtn       = document.getElementById('paste-btn');
const clearBtn       = document.getElementById('clear-btn');
const downloadBtn    = document.getElementById('download-btn');
const videoInfo      = document.getElementById('video-info');
const progressSection = document.getElementById('progress-section');
const successSection = document.getElementById('success-section');
const errorSection   = document.getElementById('error-section');
const installAlert   = document.getElementById('install-alert');
const historySection = document.getElementById('history-section');
const historyList    = document.getElementById('history-list');
const ytdlpStatus    = document.getElementById('ytdlp-status');
const statusLabel    = ytdlpStatus.querySelector('.status-label');

// ===========================
// Verificar yt-dlp al cargar
// ===========================
async function checkYtDlp() {
  try {
    const res = await fetch('/api/check');
    const data = await res.json();

    if (data.available) {
      ytdlpStatus.className = 'status-badge ok';
      statusLabel.textContent = `yt-dlp ${data.version}`;
      installAlert.classList.add('hidden');
    } else {
      ytdlpStatus.className = 'status-badge error';
      statusLabel.textContent = 'yt-dlp no instalado';
      installAlert.classList.remove('hidden');
    }
  } catch {
    ytdlpStatus.className = 'status-badge error';
    statusLabel.textContent = 'Sin conexión al servidor';
  }
}

// ===========================
// Cargar historial
// ===========================
async function loadHistory() {
  try {
    const res = await fetch('/api/downloads');
    const data = await res.json();

    if (data.files && data.files.length > 0) {
      historySection.classList.remove('hidden');
      historyList.innerHTML = '';

      data.files.slice(0, 8).forEach(file => {
        const size = formatBytes(file.size);
        const date = new Date(file.date).toLocaleDateString('es-ES', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        });

        const item = document.createElement('div');
        item.className = 'history-item';
        item.innerHTML = `
          <div class="history-item-icon">🎬</div>
          <div class="history-item-info">
            <div class="history-item-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
            <div class="history-item-meta">${size} · ${date}</div>
          </div>
          <a href="${file.url}" class="history-item-dl" title="Descargar" download>⬇</a>
        `;
        historyList.appendChild(item);
      });
    } else {
      historySection.classList.add('hidden');
    }
  } catch {
    historySection.classList.add('hidden');
  }
}

// ===========================
// Input: detectar URL pegada
// ===========================
urlInput.addEventListener('input', () => {
  const val = urlInput.value.trim();
  clearBtn.classList.toggle('hidden', !val);
  downloadBtn.disabled = !val || state.downloading;

  if (!val) {
    hideAll();
    state.currentUrl = '';
  } else if (val !== state.currentUrl && isValidUrl(val)) {
    state.currentUrl = val;
    debounce(fetchVideoInfo, 600)(val);
  }
});

urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    const val = urlInput.value.trim();
    if (val && isValidUrl(val)) {
      fetchVideoInfo(val);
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
      if (isValidUrl(text)) fetchVideoInfo(text);
    }
  } catch {
    urlInput.focus();
  }
});

// Botón limpiar
clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  state.currentUrl = '';
  clearBtn.classList.add('hidden');
  downloadBtn.disabled = true;
  hideAll();
  urlInput.focus();
});

// ===========================
// Obtener info del video
// ===========================
async function fetchVideoInfo(url) {
  hideAll();

  try {
    const res = await fetch('/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });

    const data = await res.json();

    if (!res.ok || data.error) {
      if (data.installInstructions) {
        installAlert.classList.remove('hidden');
      }
      return;
    }

    // Mostrar info del video
    const thumbEl = document.getElementById('video-thumb');
    const titleEl = document.getElementById('video-title');
    const uploaderEl = document.getElementById('video-uploader');
    const durationEl = document.getElementById('video-duration');
    const platformTag = document.getElementById('video-platform-tag');

    thumbEl.src = data.thumbnail || '';
    thumbEl.onerror = () => { thumbEl.style.display = 'none'; };
    titleEl.textContent = data.title || 'Video';
    uploaderEl.textContent = data.uploader ? `@${data.uploader}` : '';
    durationEl.textContent = data.duration ? formatDuration(data.duration) : '';
    platformTag.textContent = data.platform || '';
    platformTag.className = `video-platform-tag ${data.platform || ''}`;

    videoInfo.classList.remove('hidden');
    downloadBtn.disabled = false;

  } catch (err) {
    console.error('Error al obtener info:', err);
  }
}

// ===========================
// Descargar video
// ===========================
downloadBtn.addEventListener('click', () => {
  const url = urlInput.value.trim();
  if (!url || state.downloading) return;
  startDownload(url);
});

function startDownload(url) {
  state.downloading = true;

  // UI
  hideAll();
  progressSection.classList.remove('hidden');
  downloadBtn.classList.add('loading');
  downloadBtn.disabled = true;
  downloadBtn.querySelector('.btn-text').textContent = 'Descargando...';

  const progressBar   = document.getElementById('progress-bar');
  const progressPercent = document.getElementById('progress-percent');
  const progressLabel = document.getElementById('progress-label');
  const progressDetails = document.getElementById('progress-details');

  setProgress(0, 'Iniciando...', '');

  // Cerrar EventSource anterior
  if (state.eventSource) state.eventSource.close();

  const encodedUrl = encodeURIComponent(url);
  const evtSource = new EventSource(`/api/download?url=${encodedUrl}`);
  state.eventSource = evtSource;

  evtSource.onmessage = (e) => {
    const msg = JSON.parse(e.data);

    switch (msg.type) {
      case 'start':
        setProgress(2, msg.message, '');
        break;

      case 'filename':
        progressLabel.textContent = `Descargando: ${msg.filename}`;
        break;

      case 'progress':
        if (msg.percent !== undefined) {
          setProgress(msg.percent, msg.message || 'Descargando...', msg.speed ? `${msg.size} · ${msg.speed}` : '');
        }
        break;

      case 'complete':
        setProgress(100, '¡Completado!', '');

        setTimeout(() => {
          progressSection.classList.add('hidden');
          showSuccess(msg.filename, msg.downloadUrl);
          resetDownloadBtn();
          loadHistory();
        }, 800);

        evtSource.close();
        state.downloading = false;
        state.eventSource = null;
        break;

      case 'error':
        progressSection.classList.add('hidden');
        showError(msg.message || 'Error durante la descarga.');
        resetDownloadBtn();
        evtSource.close();
        state.downloading = false;
        state.eventSource = null;
        break;
    }
  };

  evtSource.onerror = () => {
    if (state.downloading) {
      progressSection.classList.add('hidden');
      showError('Se perdió la conexión con el servidor. ¿Está corriendo el servidor?');
      resetDownloadBtn();
      evtSource.close();
      state.downloading = false;
      state.eventSource = null;
    }
  };
}

function setProgress(percent, label, details) {
  document.getElementById('progress-bar').style.width = `${percent}%`;
  document.getElementById('progress-percent').textContent = `${Math.round(percent)}%`;
  document.getElementById('progress-label').textContent = label;
  document.getElementById('progress-details').textContent = details;
}

function showSuccess(filename, downloadUrl) {
  successSection.classList.remove('hidden');
  document.getElementById('success-filename').textContent = filename || 'Video descargado';
  const link = document.getElementById('success-link');
  if (downloadUrl) {
    link.href = downloadUrl;
    link.download = filename || 'video.mp4';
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
  videoInfo.classList.add('hidden');
  progressSection.classList.add('hidden');
  successSection.classList.add('hidden');
  errorSection.classList.add('hidden');
}

// ===========================
// Abrir carpeta de descargas
// ===========================
document.getElementById('open-folder-btn').addEventListener('click', async () => {
  try {
    await fetch('/api/open-folder');
  } catch {
    alert('Los videos están en la carpeta "downloads/" dentro del proyecto.');
  }
});

// ===========================
// Copiar comando de instalación
// ===========================
function copyInstallCmd() {
  const cmd = document.getElementById('install-cmd').textContent;
  navigator.clipboard.writeText(cmd).then(() => {
    const btn = document.querySelector('.copy-code-btn');
    btn.textContent = '¡Copiado!';
    setTimeout(() => btn.textContent = 'Copiar', 2000);
  });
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

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// ===========================
// Init
// ===========================
checkYtDlp();
loadHistory();
