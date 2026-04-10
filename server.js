const express = require('express');
const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json());

// --- In-memory storage ---
const openEvents = {};  // { trackingID: [event, ...] }
const registrations = {}; // { trackingID: { email, subject, registeredAt } }

// 1x1 transparent PNG pixel
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMBAQAi3pEAAAAASUVORK5CYII=',
  'base64'
);

// Detect device from user agent
function detectDevice(ua) {
  ua = (ua || '').toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('macintosh') || ua.includes('mac os')) return 'Mac';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('linux')) return 'Linux';
  return 'Unknown';
}

// Detect browser from user agent
function detectBrowser(ua) {
  ua = (ua || '').toLowerCase();
  if (ua.includes('edg')) return 'Edge';
  if (ua.includes('chrome') && !ua.includes('edg')) return 'Chrome';
  if (ua.includes('firefox')) return 'Firefox';
  if (ua.includes('safari') && !ua.includes('chrome')) return 'Safari';
  if (ua.includes('opera') || ua.includes('opr')) return 'Opera';
  return '';
}

// --- Health check ---
app.get('/', (req, res) => {
  res.send('MailTracker Server Running');
});

// --- Register tracked email ---
app.post('/api/register', (req, res) => {
  const { trackingID, recipientEmail, subject } = req.body;
  if (trackingID) {
    registrations[trackingID] = {
      recipientEmail: recipientEmail || '',
      subject: subject || '',
      registeredAt: new Date().toISOString()
    };
    console.log(`[REGISTER] ${trackingID} | ${recipientEmail} | ${subject}`);
  }
  res.json({ ok: true });
});

// --- Tracking pixel endpoint ---
app.get('/track/:filename', (req, res) => {
  const trackingID = req.params.filename.replace('.png', '');
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  const userAgent = req.headers['user-agent'] || 'unknown';
  const deviceType = detectDevice(userAgent);
  const browser = detectBrowser(userAgent);
  const reg = registrations[trackingID];

  const event = {
    trackingID,
    timestamp: new Date().toISOString(),
    ipAddress: ip.split(',')[0].trim(),  // Take first IP if multiple
    userAgent,
    deviceType: browser ? `${browser} on ${deviceType}` : deviceType,
    approximateLocation: null,
    recipientEmail: reg ? reg.recipientEmail : null,
    subject: reg ? reg.subject : null
  };

  if (!openEvents[trackingID]) openEvents[trackingID] = [];

  // Simple dedup: skip if same IP within 3 seconds
  const existing = openEvents[trackingID];
  const lastFromSameIP = existing.filter(e => e.ipAddress === event.ipAddress).pop();
  if (lastFromSameIP) {
    const diff = (new Date(event.timestamp) - new Date(lastFromSameIP.timestamp)) / 1000;
    if (diff < 3) {
      // Still serve pixel, just don't log
      res.set({
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache'
      });
      return res.send(PIXEL);
    }
  }

  openEvents[trackingID].push(event);
  console.log(`[OPEN] ${trackingID} | ${event.deviceType} | ${event.ipAddress}`);

  res.set({
    'Content-Type': 'image/png',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0',
    'Pragma': 'no-cache',
    'Expires': 'Thu, 01 Jan 1970 00:00:00 GMT',
    'ETag': `"${Date.now()}"`,
    'Surrogate-Control': 'no-store'
  });
  res.send(PIXEL);
});

// --- Get all events ---
app.get('/api/events', (req, res) => {
  const all = Object.values(openEvents).flat();
  res.json(all);
});

// --- Get events for specific tracking ID ---
app.get('/api/events/:trackingID', (req, res) => {
  const events = openEvents[req.params.trackingID] || [];
  res.json(events);
});

app.listen(PORT, () => {
  console.log(`MailTracker server running on port ${PORT}`);
});
