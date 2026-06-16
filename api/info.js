const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const fs = require('fs');

const execFileAsync = promisify(execFile);

function getYtDlpPath() {
  const candidates = [
    path.join(__dirname, 'bin', 'yt-dlp'),
    path.join(process.cwd(), 'api', 'bin', 'yt-dlp'),
  ];
  return candidates.find(p => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || null;
}

function detectPlatform(url) {
  if (url.includes('tiktok.com'))                                                    return 'TikTok';
  if (url.includes('instagram.com'))                                                 return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch') || url.includes('fb.com')) return 'Facebook';
  return 'Video';
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'POST')   { res.status(405).json({ error: 'Método no permitido' }); return; }

  const body = req.body || {};
  const url  = typeof body === 'string' ? JSON.parse(body).url : body.url;

  if (!url) { res.status(400).json({ error: 'URL requerida' }); return; }

  const ytDlp = getYtDlpPath();
  if (!ytDlp) {
    res.status(503).json({ error: 'Servicio no disponible temporalmente. Intenta en unos minutos.' });
    return;
  }

  try {
    const { stdout } = await execFileAsync(
      ytDlp,
      ['--dump-json', '--no-playlist', '--no-warnings', url],
      { timeout: 8000 }
    );

    const lines = stdout.trim().split('\n').filter(l => l.trim());
    const info  = JSON.parse(lines[lines.length - 1]);

    res.status(200).json({
      title:    info.title    || 'Video',
      thumbnail: info.thumbnail || '',
      duration: info.duration  || 0,
      uploader: info.uploader  || info.creator || info.channel || '',
      platform: detectPlatform(url),
    });
  } catch (err) {
    res.status(400).json({
      error: 'No se pudo obtener información. Verifica que el enlace sea correcto y que el video sea público.',
    });
  }
};
