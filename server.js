const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { spawn, execSync } = require('child_process');

const app = express();
const PORT = 3000;

// Carpeta de descargas
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
if (!fs.existsSync(DOWNLOADS_DIR)) {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/downloads', express.static(DOWNLOADS_DIR));

// ===========================
// Detectar yt-dlp
// ===========================
function getYtDlpInvocation() {
  const LOCALAPPDATA = process.env.LOCALAPPDATA || '';
  const APPDATA = process.env.APPDATA || '';

  const exeCandidates = [
    'yt-dlp',
    'yt-dlp.exe',
    path.join(LOCALAPPDATA, 'Python', 'pythoncore-3.14-64', 'Scripts', 'yt-dlp.exe'),
    path.join(LOCALAPPDATA, 'Python', 'pythoncore-3.13-64', 'Scripts', 'yt-dlp.exe'),
    path.join(APPDATA, 'Python', 'Scripts', 'yt-dlp.exe'),
    path.join(LOCALAPPDATA, 'Programs', 'Python', 'Python312', 'Scripts', 'yt-dlp.exe'),
    path.join(LOCALAPPDATA, 'Programs', 'Python', 'Python311', 'Scripts', 'yt-dlp.exe'),
    path.join(LOCALAPPDATA, 'Programs', 'Python', 'Python310', 'Scripts', 'yt-dlp.exe'),
  ];

  for (const exe of exeCandidates) {
    try {
      execSync(`"${exe}" --version`, { stdio: 'pipe', shell: true });
      return { cmd: exe, prefixArgs: [] };
    } catch { continue; }
  }

  for (const py of ['python', 'python3', 'py']) {
    try {
      execSync(`${py} -m yt_dlp --version`, { stdio: 'pipe', shell: true });
      return { cmd: py, prefixArgs: ['-m', 'yt_dlp'] };
    } catch { continue; }
  }

  return null;
}

function getVersionString(inv) {
  try {
    const { cmd, prefixArgs } = inv;
    return execSync(`"${cmd}" ${prefixArgs.join(' ')} --version`, { encoding: 'utf8', shell: true }).trim();
  } catch { return 'desconocida'; }
}

function spawnYtDlp(inv, args) {
  const { cmd, prefixArgs } = inv;
  return spawn(cmd, [...prefixArgs, ...args], { shell: false });
}

// Detectar plataforma
function detectPlatform(url) {
  if (url.includes('tiktok.com')) return 'TikTok';
  if (url.includes('instagram.com')) return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch') || url.includes('fb.com')) return 'Facebook';
  return 'Desconocida';
}

// Validar URL
function isValidUrl(url) {
  try { new URL(url); return true; } catch { return false; }
}

// Listar archivos de video en downloads
function getVideoFiles() {
  const VIDEO_EXTS = ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v', '.3gp', '.flv'];
  try {
    return fs.readdirSync(DOWNLOADS_DIR)
      .filter(f => VIDEO_EXTS.includes(path.extname(f).toLowerCase()))
      .map(f => {
        const fullPath = path.join(DOWNLOADS_DIR, f);
        return { name: f, mtime: fs.statSync(fullPath).mtimeMs };
      });
  } catch { return []; }
}

// Encontrar el archivo nuevo después de la descarga
function findNewFile(beforeSnapshot, startTime) {
  const afterFiles = getVideoFiles();
  const beforeNames = new Set(beforeSnapshot.map(f => f.name));

  // Primero buscar archivos completamente nuevos que hayan sido creados DESPUÉS de empezar
  const newFiles = afterFiles.filter(f => !beforeNames.has(f.name) && f.mtime >= startTime);
  if (newFiles.length > 0) {
    // Devolver el más reciente
    return newFiles.sort((a, b) => b.mtime - a.mtime)[0].name;
  }

  // Si no hay archivos nuevos, buscar archivos modificados recientemente (reemplazados)
  const beforeMap = {};
  beforeSnapshot.forEach(f => { beforeMap[f.name] = f.mtime; });
  const modified = afterFiles.filter(f => beforeMap[f.name] && f.mtime > beforeMap[f.name] && f.mtime >= startTime);
  if (modified.length > 0) {
    return modified.sort((a, b) => b.mtime - a.mtime)[0].name;
  }

  return null;
}

// ===========================
// Endpoint: info del video
// ===========================
app.post('/api/info', (req, res) => {
  const { url } = req.body;

  if (!url || !isValidUrl(url)) {
    return res.status(400).json({ error: 'URL no válida' });
  }

  const inv = getYtDlpInvocation();
  if (!inv) {
    return res.status(500).json({
      error: 'yt-dlp no encontrado. Por favor instálalo con: pip install yt-dlp',
      installInstructions: true
    });
  }

  const platform = detectPlatform(url);

  const proc = spawnYtDlp(inv, ['--dump-json', '--no-playlist', url]);
  let out = '', err = '';
  proc.stdout.on('data', d => out += d.toString());
  proc.stderr.on('data', d => err += d.toString());
  proc.on('close', code => {
    if (code !== 0 || !out.trim()) {
      return res.status(400).json({
        error: 'No se pudo obtener información. URL incorrecta, privada o no soportada.',
        details: err.substring(0, 400),
        platform
      });
    }
    try {
      const lines = out.trim().split('\n').filter(l => l.trim());
      const info = JSON.parse(lines[lines.length - 1]);
      res.json({
        title: info.title || 'Video',
        duration: info.duration,
        thumbnail: info.thumbnail,
        platform,
        uploader: info.uploader || info.creator || info.channel || '',
        formats: info.formats ? info.formats.length : 0
      });
    } catch {
      res.status(500).json({ error: 'Error al procesar la información del video' });
    }
  });
});

// ===========================
// Endpoint: descargar (SSE)
// ===========================
app.get('/api/download', (req, res) => {
  const { url } = req.query;

  if (!url || !isValidUrl(url)) {
    return res.status(400).json({ error: 'URL no válida' });
  }

  const inv = getYtDlpInvocation();
  if (!inv) {
    return res.status(500).json({
      error: 'yt-dlp no encontrado. Por favor instálalo con: pip install yt-dlp'
    });
  }

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const sendEvent = (data) => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch {}
  };

  sendEvent({ type: 'start', message: 'Iniciando descarga...' });

  // Snapshot de archivos ANTES de descargar para detectar el archivo nuevo después
  const beforeSnapshot = getVideoFiles();
  const startTime = Date.now();

  const outputTemplate = path.join(DOWNLOADS_DIR, '%(title).100B.%(ext)s');

  // Formato: intenta primero mp4, luego lo mejor disponible sin ffmpeg
  const args = [
    '--no-playlist',
    '--format', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best',
    '--merge-output-format', 'mp4',
    '--output', outputTemplate,
    '--newline',
    '--progress',
    // Ignorar errores no fatales (ej. capítulos, thumbnails)
    '--ignore-errors',
    // Reintentos ante fallas de red
    '--retries', '3',
    '--fragment-retries', '3',
    url
  ];

  const proc = spawnYtDlp(inv, args);

  let parsedFilename = '';   // del output de yt-dlp
  let fatalError = false;
  let fatalErrorMsg = '';
  let allStderr = '';
  let allStdout = '';

  proc.stdout.on('data', (data) => {
    const text = data.toString();
    allStdout += text;

    const lines = text.split('\n');
    lines.forEach(line => {
      if (!line.trim()) return;

      // Capturar nombre del archivo destino
      if (line.includes('[download] Destination:')) {
        parsedFilename = path.basename(line.replace('[download] Destination:', '').trim());
        sendEvent({ type: 'filename', filename: parsedFilename });
      }

      // También capturar cuando ya existe y lo está descargando
      if (line.includes('[download]') && line.includes('has already been downloaded')) {
        const match = line.match(/\[download\]\s+(.+)\s+has already been downloaded/);
        if (match) {
          parsedFilename = path.basename(match[1].trim());
        }
      }

      // Progreso: múltiples formatos de yt-dlp
      const progressMatch = line.match(/(\d+\.?\d*)%(?:\s+of\s+~?\s*([\d.]+\s*\S+))?(?:\s+at\s+([\d.]+\s*\S+\/s))?/);
      if (progressMatch && parseFloat(progressMatch[1]) > 0) {
        sendEvent({
          type: 'progress',
          percent: Math.min(parseFloat(progressMatch[1]), 99),
          size: progressMatch[2] || '',
          speed: progressMatch[3] || ''
        });
      }

      // Merger/ffmpeg
      if (line.includes('[Merger]') || line.includes('[ffmpeg]') || line.includes('Merging')) {
        sendEvent({ type: 'progress', percent: 98, message: 'Procesando video...' });
      }
    });
  });

  proc.stderr.on('data', (data) => {
    const msg = data.toString();
    allStderr += msg;
    console.error('[yt-dlp stderr]', msg.trim());

    // Solo marcar error fatal si es un ERROR real (no warnings ni notices)
    const lines = msg.split('\n');
    lines.forEach(line => {
      const trimmed = line.trim();
      // ERROR: al inicio de línea = error fatal
      if (/^ERROR:/i.test(trimmed)) {
        fatalError = true;
        fatalErrorMsg = trimmed.replace(/^ERROR:\s*/i, '');
        sendEvent({ type: 'error', message: fatalErrorMsg.substring(0, 300) });
      }
    });
  });

  proc.on('close', (code) => {
    console.log(`[yt-dlp] Proceso terminó con código: ${code}`);

    if (fatalError) {
      // Ya enviamos el error via SSE, solo cerrar
      res.end();
      return;
    }

    // Buscar el archivo descargado real en el disco
    const newFile = findNewFile(beforeSnapshot, startTime);

    if (newFile) {
      // Éxito real: el archivo existe y es nuevo o fue modificado
      const fileSize = fs.statSync(path.join(DOWNLOADS_DIR, newFile)).size;
      sendEvent({
        type: 'complete',
        message: '¡Descarga completada!',
        filename: newFile,
        fileSize,
        downloadUrl: `/downloads/${encodeURIComponent(newFile)}`
      });
    } else if (parsedFilename && fs.existsSync(path.join(DOWNLOADS_DIR, parsedFilename))) {
       // El archivo existe con el nombre parseado (quizás ya estaba descargado o se modificó muy rápido)
       const fileSize = fs.statSync(path.join(DOWNLOADS_DIR, parsedFilename)).size;
       sendEvent({
          type: 'complete',
          message: '¡Video descargado exitosamente!',
          filename: parsedFilename,
          fileSize,
          downloadUrl: `/downloads/${encodeURIComponent(parsedFilename)}`
       });
    } else {
      // No hay archivo nuevo ni parseado válido. Falló la descarga.
      const errSummary = allStderr
        .split('\n')
        .filter(l => l.trim() && !l.includes('WARNING') && !l.includes('ERROR:')) // filtrar warnings y el prefijo de error
        .slice(-5)
        .join(' ')
        .substring(0, 300);

      sendEvent({
        type: 'error',
        message: errSummary || 'No se pudo descargar el video. Es posible que el link esté roto, el video sea privado, o TikTok requiera un inicio de sesión que yt-dlp no soporta sin cookies.'
      });
    }

    res.end();
  });

  req.on('close', () => {
    try { proc.kill(); } catch {}
  });
});

// ===========================
// Endpoint: listar descargas
// ===========================
app.get('/api/downloads', (req, res) => {
  try {
    const VIDEO_EXTS = ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v', '.3gp', '.flv'];
    const files = fs.readdirSync(DOWNLOADS_DIR)
      .filter(f => VIDEO_EXTS.includes(path.extname(f).toLowerCase()))
      .map(f => {
        const stat = fs.statSync(path.join(DOWNLOADS_DIR, f));
        return { name: f, size: stat.size, date: stat.mtime, url: `/downloads/${encodeURIComponent(f)}` };
      })
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json({ files });
  } catch {
    res.json({ files: [] });
  }
});

// ===========================
// Endpoint: verificar yt-dlp
// ===========================
app.get('/api/check', (req, res) => {
  const inv = getYtDlpInvocation();
  if (inv) {
    const version = getVersionString(inv);
    res.json({ available: true, version, command: inv.cmd });
  } else {
    res.json({ available: false });
  }
});

app.listen(PORT, () => {
  console.log(`\n🎬 Video Downloader corriendo en: http://localhost:${PORT}`);
  console.log(`📁 Los videos se guardarán en: ${DOWNLOADS_DIR}`);
  console.log('\nPresiona Ctrl+C para detener el servidor.\n');
});
