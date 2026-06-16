const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const fs   = require('fs');
const https = require('https');
const http  = require('http');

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
  if (url.includes('tiktok.com'))   return 'TikTok';
  if (url.includes('instagram.com')) return 'Instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch')) return 'Facebook';
  return 'Video';
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'GET')    { res.status(405).end(); return; }

  const { url } = req.query;
  if (!url) { res.status(400).json({ error: 'URL requerida' }); return; }

  const ytDlp = getYtDlpPath();
  if (!ytDlp) {
    res.status(503).json({ error: 'Servicio no disponible temporalmente. Intenta en unos minutos.' });
    return;
  }

  const platform = detectPlatform(url);

  try {
    // 1. Obtener la URL directa del video con yt-dlp (rápido, ~3-5s)
    const { stdout } = await execFileAsync(
      ytDlp,
      [
        '--get-url',
        '--format', 'best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
        '--no-playlist',
        '--no-warnings',
        url,
      ],
      { timeout: 7000 }
    );

    const lines    = stdout.trim().split('\n').filter(u => u.startsWith('http'));
    const videoUrl = lines[0];
    if (!videoUrl) throw new Error('No se encontró URL de video');

    // 2. Proxy: pedir el video al CDN y enviarlo al navegador con cabecera de descarga
    const proto = videoUrl.startsWith('https') ? https : http;

    const options = new URL(videoUrl);
    const reqOptions = {
      hostname: options.hostname,
      path:     options.pathname + options.search,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Referer':    platform === 'TikTok'    ? 'https://www.tiktok.com/'    :
                      platform === 'Instagram' ? 'https://www.instagram.com/' :
                                                 'https://www.facebook.com/',
        'Accept':     '*/*',
      },
      method: 'GET',
    };

    const proxyReq = proto.request(reqOptions, (videoRes) => {
      if (videoRes.statusCode >= 400) {
        res.status(502).json({ error: `Error al obtener el video del servidor (${videoRes.statusCode}).` });
        return;
      }

      const contentType = videoRes.headers['content-type'] || 'video/mp4';
      const fileName    = `${platform}_video_${Date.now()}.mp4`;

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      if (videoRes.headers['content-length']) {
        res.setHeader('Content-Length', videoRes.headers['content-length']);
      }

      videoRes.pipe(res);
      videoRes.on('error', () => { try { res.end(); } catch {} });
    });

    proxyReq.on('error', (err) => {
      console.error('Proxy request error:', err.message);
      try {
        res.status(502).json({ error: 'Error al conectar con el servidor del video.' });
      } catch {}
    });

    proxyReq.end();

  } catch (err) {
    console.error('Handler error:', err.message);
    if (!res.headersSent) {
      res.status(400).json({
        error: 'No se pudo descargar el video. El enlace puede ser privado o incorrecto.',
      });
    }
  }
};
