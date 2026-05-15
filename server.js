const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT || 3000);
const IS_VERCEL = Boolean(process.env.VERCEL);
const ROOT = __dirname;
const rooms = new Map();
const clients = new Map();

const sampleQuestions = [
  { q: '臺灣最高的山是？', options: ['玉山', '雪山', '阿里山', '合歡山'], answer: 0, seconds: 20 },
  { q: '下列哪一個是程式設計中的條件判斷？', options: ['if', 'loop', 'array', 'print'], answer: 0, seconds: 25 },
  { q: 'SimiHoot 最適合用來做什麼？', options: ['即時互動測驗', '期末成績單', '校務公文', '檔案備份'], answer: 0, seconds: 15 }
];

async function app(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, { ok: true, name: 'ldjh-simihoot', runtime: IS_VERCEL ? 'vercel' : 'node' });
    if (req.method === 'GET' && url.pathname === '/api/config') return sendJson(res, {
      ok: true,
      port: PORT,
      lanUrls: IS_VERCEL ? [] : localHosts().map(host => `http://${host}:${PORT}`),
      realtime: IS_VERCEL ? 'polling' : 'sse'
    });
    if (req.method === 'GET' && url.pathname === '/api/events') return handleEvents(req, res, url);
    if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, { ok: true, state: publicState(requireRoom(url.searchParams.get('room')), url.searchParams.get('token')) });
    if (req.method === 'GET' && url.pathname === '/api/qr') return handleQr(res, url);
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) return handleApi(req, res, url.pathname.replace('/api/', ''));
    return serveStatic(res, url.pathname);
  } catch (err) {
    sendJson(res, { ok: false, error: err.message || String(err) }, 400);
  }
}

const server = http.createServer(app);

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SimiHoot ready: http://localhost:${PORT}`);
    for (const host of localHosts()) console.log(`LAN URL: http://${host}:${PORT}`);
  });
}

if (!IS_VERCEL) setInterval(() => {
  let changed = false;
  for (const room of rooms.values()) {
    if (room.status === 'playing' && leftSecondsFor(room) <= 0) {
      room.status = 'locked';
      room.locked = true;
      changed = true;
      broadcast(room.room);
    }
  }
  return changed;
}, 1000);

module.exports = app;

async function handleApi(req, res, action) {
  const body = await readJson(req);
  let payload;
  if (action === 'create-room') payload = createRoom(body);
  else if (action === 'join-room') payload = joinRoom(body);
  else if (action === 'import-questions') payload = importQuestions(body);
  else if (action === 'load-sample') payload = importQuestions({ ...body, questions: sampleQuestions });
  else if (action === 'set-competition') payload = setCompetition(body);
  else if (action === 'start') payload = startQuiz(body);
  else if (action === 'lock') payload = lockQuestion(body);
  else if (action === 'next') payload = nextQuestion(body);
  else if (action === 'answer') payload = submitAnswer(body);
  else if (action === 'reset-room') payload = resetRoom(body);
  else throw new Error('Unknown API action: ' + action);
  if (payload.room) broadcast(payload.room);
  sendJson(res, { ok: true, ...payload });
}

function createRoom(body) {
  const roomCode = uniqueRoomCode();
  const hostToken = crypto.randomUUID();
  const room = {
    room: roomCode,
    hostToken,
    status: 'waiting',
    competition: body.competition !== false,
    index: -1,
    startedAt: 0,
    locked: false,
    questions: [],
    players: [],
    answers: {}
  };
  rooms.set(roomCode, room);
  return { room: roomCode, hostToken, state: publicState(room) };
}

function joinRoom(body) {
  const room = requireRoom(body.room);
  const name = String(body.name || '').trim().slice(0, 24) || '學生';
  const token = crypto.randomUUID();
  room.players.push({ token, name, score: 0, joinedAt: Date.now() });
  return { room: room.room, token, state: publicState(room, token) };
}

function importQuestions(body) {
  const room = requireHostRoom(body);
  room.questions = normalizeQuestions(body.questions || []);
  room.status = 'ready';
  room.index = -1;
  room.startedAt = 0;
  room.locked = false;
  room.answers = {};
  for (const player of room.players) player.score = 0;
  return { room: room.room, count: room.questions.length, state: publicState(room, body.token) };
}

function setCompetition(body) {
  const room = requireHostRoom(body);
  room.competition = body.competition !== false;
  return { room: room.room, state: publicState(room, body.token) };
}

function startQuiz(body) {
  const room = requireHostRoom(body);
  if (!room.questions.length) throw new Error('請先匯入題庫。');
  room.status = 'playing';
  room.index = 0;
  room.startedAt = Date.now();
  room.locked = false;
  return { room: room.room, state: publicState(room, body.token) };
}

function lockQuestion(body) {
  const room = requireHostRoom(body);
  room.status = 'locked';
  room.locked = true;
  return { room: room.room, state: publicState(room, body.token) };
}

function nextQuestion(body) {
  const room = requireHostRoom(body);
  if (!room.questions.length) throw new Error('請先匯入題庫。');
  const nextIndex = room.index + 1;
  if (nextIndex >= room.questions.length) {
    room.status = 'finished';
    room.locked = true;
    room.index = room.questions.length - 1;
  } else {
    room.status = 'playing';
    room.locked = false;
    room.index = nextIndex;
    room.startedAt = Date.now();
  }
  return { room: room.room, state: publicState(room, body.token) };
}

function resetRoom(body) {
  const room = requireHostRoom(body);
  room.status = room.questions.length ? 'ready' : 'waiting';
  room.index = -1;
  room.startedAt = 0;
  room.locked = false;
  room.answers = {};
  for (const player of room.players) player.score = 0;
  return { room: room.room, state: publicState(room, body.token) };
}

function submitAnswer(body) {
  const room = requireRoom(body.room);
  if (room.status !== 'playing') throw new Error('目前不是作答時間。');
  const player = room.players.find(item => item.token === body.token);
  if (!player) throw new Error('尚未加入房間。');
  const question = currentQuestion(room);
  if (!question) throw new Error('目前沒有題目。');
  const key = String(room.index);
  room.answers[key] ||= {};
  if (room.answers[key][player.token]) {
    const old = room.answers[key][player.token];
    return { room: room.room, correct: old.correct, gain: old.gain, state: publicState(room, body.token) };
  }
  const selected = Number(body.index);
  const correct = selected === Number(question.answer);
  const left = leftSecondsFor(room);
  const gain = correct ? (room.competition ? 500 + left * 20 : 100) : 0;
  room.answers[key][player.token] = { index: selected, correct, gain, answeredAt: Date.now() };
  player.score += gain;
  return { room: room.room, correct, gain, state: publicState(room, body.token) };
}

function publicState(room, token) {
  const answerMap = room.answers[String(room.index)] || {};
  const question = currentQuestion(room);
  const players = room.players
    .map(player => ({ name: player.name, score: player.score, answered: Boolean(answerMap[player.token]) }))
    .sort((a, b) => b.score - a.score);
  const mePlayer = room.players.find(player => player.token === token);
  return {
    room: room.room,
    status: room.status,
    competition: room.competition,
    index: room.index,
    total: room.questions.length,
    question: question ? { q: question.q, options: question.options, seconds: question.seconds } : null,
    leftSeconds: question ? leftSecondsFor(room) : 0,
    locked: room.locked,
    players,
    stats: makeStats(question, answerMap),
    me: mePlayer ? { name: mePlayer.name, score: mePlayer.score, answered: Boolean(answerMap[mePlayer.token]) } : null,
    myAnswer: token ? answerMap[token] || null : null
  };
}

function makeStats(question, answerMap) {
  if (!question) return [];
  return question.options.map((option, index) => ({
    option,
    index,
    count: Object.values(answerMap).filter(answer => Number(answer.index) === index).length,
    correct: Number(question.answer) === index
  }));
}

function normalizeQuestions(questions) {
  if (!Array.isArray(questions) || !questions.length) throw new Error('題庫至少需要 1 題。');
  return questions.map((item, index) => {
    const options = (item.options || [item.a, item.b, item.c, item.d].filter(Boolean)).map(String);
    const answer = Number(item.answer ?? item.ans);
    if (!item.q || options.length < 2) throw new Error(`第 ${index + 1} 題缺少題目或選項。`);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) throw new Error(`第 ${index + 1} 題答案索引錯誤。`);
    return { q: String(item.q), options, answer, seconds: Math.max(5, Number(item.seconds || item.sec || 20)) };
  });
}

function currentQuestion(room) {
  if (room.index < 0 || room.index >= room.questions.length) return null;
  return room.questions[room.index];
}

function leftSecondsFor(room) {
  const question = currentQuestion(room);
  if (!question || !room.startedAt) return Number(question?.seconds || 0);
  return Math.max(0, Number(question.seconds || 20) - Math.floor((Date.now() - room.startedAt) / 1000));
}

function requireRoom(roomCode) {
  const code = String(roomCode || '').trim();
  const room = rooms.get(code);
  if (!room) throw new Error('找不到房間：' + code);
  return room;
}

function requireHostRoom(body) {
  const room = requireRoom(body.room);
  if (room.hostToken !== body.token) throw new Error('老師權限驗證失敗，請重新開房。');
  return room;
}

function uniqueRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!rooms.has(code)) return code;
  }
  throw new Error('房號產生失敗，請再試一次。');
}

function handleEvents(req, res, url) {
  const roomCode = url.searchParams.get('room');
  const token = url.searchParams.get('token') || '';
  const room = requireRoom(roomCode);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });
  res.write('retry: 1000\n\n');
  const client = { res, token };
  if (!clients.has(room.room)) clients.set(room.room, new Set());
  clients.get(room.room).add(client);
  sendEvent(client, publicState(room, token));
  req.on('close', () => clients.get(room.room)?.delete(client));
}

function broadcast(roomCode) {
  const room = rooms.get(roomCode);
  const set = clients.get(roomCode);
  if (!room || !set) return;
  for (const client of set) sendEvent(client, publicState(room, client.token));
}

function sendEvent(client, state) {
  client.res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
}

async function handleQr(res, url) {
  const text = url.searchParams.get('text') || '';
  if (!text) throw new Error('缺少 QR text。');
  const buffer = await QRCode.toBuffer(text, { width: 320, margin: 2 });
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
  res.end(buffer);
}

function serveStatic(res, pathname) {
  const filePath = pathname === '/' ? path.join(ROOT, 'quiz.html') : path.join(ROOT, decodeURIComponent(pathname));
  if (!filePath.startsWith(ROOT)) return sendText(res, 'Forbidden', 403);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) return sendText(res, 'Not found', 404);
  const ext = path.extname(filePath).toLowerCase();
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' }[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(filePath).pipe(res);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => raw += chunk);
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('JSON 格式錯誤。'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendText(res, text, status = 200) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function localHosts() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(item => item && item.family === 'IPv4' && !item.internal)
    .map(item => item.address);
}
