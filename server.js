// Máy chủ dùng chung cho Quản lý Job & Nhân sự. Chỉ dùng thư viện có sẵn của Node.js.
// Chạy: node server.js   (mặc định cổng 3000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
// Ảnh kho để riêng ra file, không nhét vào state.json cho nhẹ
const UP_DIR = path.join(DATA_DIR, 'anh');
const SESSION_MS = 12 * 3600 * 1000;
const ROLES = ['admin', 'leader', 'member'];
const DEPTS = ['Tiền kỳ', 'Sản xuất', 'Hậu kỳ'];
// Tiếng Việt có hai cách mã hóa dấu, nên so sánh tên phòng sau khi chuẩn hóa.
const toDept = d => DEPTS.find(x => x.normalize('NFC') === String(d || '').normalize('NFC')) || '';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UP_DIR, { recursive: true });

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}
function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function makeUser(username, password, role, dept) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { username, role, dept: toDept(dept), salt, hash: hashPw(password, salt) };
}

// Tài khoản: lần chạy đầu tiên tạo admin. Đặt ADMIN_PASSWORD để chọn mật khẩu, nếu không sẽ in ra màn hình.
let users = readJSON(USERS_FILE, null);
if (!users) {
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('hex');
  users = [makeUser('admin', pw, 'admin')];
  writeJSON(USERS_FILE, users);
  console.log('Đã tạo tài khoản admin lần đầu.');
  console.log(process.env.ADMIN_PASSWORD ? 'Mật khẩu: lấy từ biến ADMIN_PASSWORD.' : 'Mật khẩu tạm: ' + pw);
} else if (users.some(u => !u.role)) {
  // Tương thích với dữ liệu cũ: tài khoản chưa có vai trò thì admin là admin, còn lại là thành viên.
  users = users.map(u => ({ ...u, role: u.role || (u.username === 'admin' ? 'admin' : 'member') }));
  writeJSON(USERS_FILE, users);
}

let doc = readJSON(STATE_FILE, { version: 0, data: { staff: [], jobs: [], assign: [] } });

// Nếu có data/them-du-lieu.json: thêm vào dữ liệu hiện có (bỏ qua mục trùng id), rồi đổi tên file để không thêm lần nữa.
const ADD_FILE = path.join(DATA_DIR, 'them-du-lieu.json');
const extra = readJSON(ADD_FILE, null);
if (extra && ['staff', 'jobs', 'assign'].every(k => Array.isArray(extra[k]))) {
  const data = {};
  for (const k of ['staff', 'jobs', 'assign']) {
    const have = new Set(doc.data[k].map(x => x.id));
    data[k] = doc.data[k].concat(extra[k].filter(x => !have.has(x.id)));
  }
  doc = { version: doc.version + 1, data };
  writeJSON(STATE_FILE, doc);
  fs.renameSync(ADD_FILE, path.join(DATA_DIR, 'them-du-lieu.da-xong.json'));
  console.log(`Đã thêm dữ liệu: hiện có ${data.jobs.length} job, ${data.staff.length} nhân sự.`);
}

const sessions = new Map();// token -> { user, role, exp }

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((ok, bad) => {
    let s = '';
    req.on('data', c => {
      s += c;
      if (s.length > 5e6) { req.destroy(); bad(new Error('too large')); }
    });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
function tokenOf(req) {
  const m = /(?:^|;\s*)session=([a-f0-9]{48})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function currentSession(req) {
  const s = sessions.get(tokenOf(req));
  if (!s || s.exp < Date.now()) return null;
  s.exp = Date.now() + SESSION_MS;
  return s;
}
function dropSessionsOf(username) {
  for (const [t, s] of sessions) if (s.user === username) sessions.delete(t);
}
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 6 || pw.length > 200) return 'Mật khẩu phải từ 6 ký tự';
  return null;
}
function adminCount() {
  return users.filter(u => u.role === 'admin').length;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // Ảnh đã tải lên
    if (req.method === 'GET' && p.startsWith('/anh/')) {
      const name = path.basename(p);
      if (!/^[a-z0-9]+\.(jpg|png)$/i.test(name)) return send(res, 404, { error: 'không tìm thấy' });
      const f = path.join(UP_DIR, name);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'không tìm thấy' });
      res.writeHead(200, {
        'Content-Type': name.endsWith('.png') ? 'image/png' : 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable'
      });
      return res.end(fs.readFileSync(f));
    }

    // Nhận một ảnh dạng dataURL, lưu thành file, trả về đường dẫn
    if (p === '/api/anh' && req.method === 'POST') {
      if (!currentSession(req)) return send(res, 401, { error: 'chưa đăng nhập' });
      const b = await readBody(req);
      const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
      if (!m) return send(res, 400, { error: 'ảnh không hợp lệ' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 3e6) return send(res, 400, { error: 'ảnh quá lớn' });
      const name = crypto.randomBytes(8).toString('hex') + (m[1] === 'png' ? '.png' : '.jpg');
      fs.writeFileSync(path.join(UP_DIR, name), buf);
      return send(res, 200, { url: '/anh/' + name });
    }

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }

    if (p === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      const u = users.find(x => x.username === String(b.username || '').toLowerCase());
      const ok = u && crypto.timingSafeEqual(
        Buffer.from(hashPw(b.password || '', u.salt), 'hex'),
        Buffer.from(u.hash, 'hex'));
      if (!ok) return send(res, 401, { error: 'Sai tài khoản hoặc mật khẩu' });
      const token = crypto.randomBytes(24).toString('hex');
      sessions.set(token, { user: u.username, role: u.role, dept: u.dept || '', exp: Date.now() + SESSION_MS });
      res.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
      return send(res, 200, { user: u.username, role: u.role, dept: u.dept || '' });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      const t = tokenOf(req);
      if (t) sessions.delete(t);
      res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return send(res, 200, { ok: true });
    }

    if (p === '/api/me') {
      const s = currentSession(req);
      return s ? send(res, 200, { user: s.user, role: s.role, dept: s.dept || '' }) : send(res, 401, { error: 'chưa đăng nhập' });
    }

    // Đổi mật khẩu của chính mình
    if (p === '/api/password' && req.method === 'POST') {
      const s = currentSession(req);
      if (!s) return send(res, 401, { error: 'chưa đăng nhập' });
      const b = await readBody(req);
      const u = users.find(x => x.username === s.user);
      const oldOk = u && crypto.timingSafeEqual(
        Buffer.from(hashPw(b.old || '', u.salt), 'hex'),
        Buffer.from(u.hash, 'hex'));
      if (!oldOk) return send(res, 400, { error: 'Mật khẩu hiện tại không đúng' });
      const err = checkPassword(b.new);
      if (err) return send(res, 400, { error: err });
      const salt = crypto.randomBytes(16).toString('hex');
      Object.assign(u, { salt, hash: hashPw(b.new, salt) });
      writeJSON(USERS_FILE, users);
      return send(res, 200, { ok: true });
    }

    // Quản lý tài khoản: chỉ admin
    if (p === '/api/users' || p.startsWith('/api/users/')) {
      const s = currentSession(req);
      if (!s) return send(res, 401, { error: 'chưa đăng nhập' });
      if (s.role !== 'admin') return send(res, 403, { error: 'Chỉ admin mới làm được việc này' });

      if (p === '/api/users' && req.method === 'GET')
        return send(res, 200, users.map(u => ({ username: u.username, role: u.role, dept: u.dept || '' })));

      if (p === '/api/users' && req.method === 'POST') {
        const b = await readBody(req);
        const username = String(b.username || '').trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,32}$/.test(username))
          return send(res, 400, { error: 'Tên đăng nhập 3–32 ký tự: chữ thường, số, dấu . _ -' });
        if (users.some(u => u.username === username))
          return send(res, 400, { error: 'Tên đăng nhập đã tồn tại' });
        const err = checkPassword(b.password);
        if (err) return send(res, 400, { error: err });
        const role = ROLES.includes(b.role) ? b.role : 'member';
        users.push(makeUser(username, b.password, role, b.dept));
        writeJSON(USERS_FILE, users);
        return send(res, 200, { ok: true });
      }

      const m = /^\/api\/users\/([^/]+)(\/password)?$/.exec(p);
      if (m) {
        const name = decodeURIComponent(m[1]);
        const target = users.find(u => u.username === name);
        if (!target) return send(res, 404, { error: 'Không có tài khoản này' });

        if (!m[2] && req.method === 'DELETE') {
          if (name === s.user) return send(res, 400, { error: 'Không thể xóa chính tài khoản đang dùng' });
          if (target.role === 'admin' && adminCount() <= 1)
            return send(res, 400, { error: 'Phải còn ít nhất một admin' });
          users = users.filter(u => u.username !== name);
          dropSessionsOf(name);
          writeJSON(USERS_FILE, users);
          return send(res, 200, { ok: true });
        }

        if (m[2] && req.method === 'POST') {
          const b = await readBody(req);
          const err = checkPassword(b.password);
          if (err) return send(res, 400, { error: err });
          const salt = crypto.randomBytes(16).toString('hex');
          Object.assign(target, { salt, hash: hashPw(b.password, salt) });
          dropSessionsOf(name);
          writeJSON(USERS_FILE, users);
          return send(res, 200, { ok: true });
        }

        if (!m[2] && req.method === 'PATCH') {
          const b = await readBody(req);
          if (b.role !== undefined) {
            if (!ROLES.includes(b.role)) return send(res, 400, { error: 'Vai trò không hợp lệ' });
            if (target.role === 'admin' && b.role !== 'admin' && adminCount() <= 1)
              return send(res, 400, { error: 'Phải còn ít nhất một admin' });
            target.role = b.role;
          }
          if (b.dept !== undefined) {
            if (b.dept && !toDept(b.dept)) return send(res, 400, { error: 'Phòng không hợp lệ' });
            target.dept = toDept(b.dept);
          }
          sessions.forEach(x => { if (x.user === name) { x.role = target.role; x.dept = target.dept || ''; } });
          writeJSON(USERS_FILE, users);
          return send(res, 200, { ok: true });
        }
      }
      return send(res, 404, { error: 'không tìm thấy' });
    }

    if (p === '/api/state') {
      if (!currentSession(req)) return send(res, 401, { error: 'chưa đăng nhập' });
      if (req.method === 'GET') return send(res, 200, doc);
      if (req.method === 'PUT') {
        const b = await readBody(req);
        // Kiểm tra phiên bản: nếu người khác đã lưu trước, trả 409 để client tải bản mới.
        if (b.baseVersion !== doc.version) return send(res, 409, doc);
        const d = b.data;
        if (!d || !Array.isArray(d.staff) || !Array.isArray(d.jobs) || !Array.isArray(d.assign)
            || (d.kho !== undefined && !Array.isArray(d.kho)))
          return send(res, 400, { error: 'dữ liệu không hợp lệ' });
        doc = { version: doc.version + 1, data: d };
        writeJSON(STATE_FILE, doc);
        return send(res, 200, doc);
      }
    }

    send(res, 404, { error: 'không tìm thấy' });
  } catch (e) {
    send(res, 500, { error: 'lỗi máy chủ' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Mở trên máy này: http://localhost:${PORT}`);
  console.log('Máy khác trong cùng mạng: http://<IP-máy-này>:' + PORT);
});
