/*
 * G-LINE 联机服务（P1）
 * ----------------------------------------------------------------
 * 一个进程、零依赖，同时做三件事：
 *   1. 把 index.html 发出去（白名单，不遍历目录）；
 *   2. 房间接口：建房 / 进房 / 落子 / 认输 / 重开；
 *   3. 用 SSE 把落点推给两端，另留一个轮询接口兜底。
 *
 * 它**不懂规则**：只保存「落点序列」，不判合法性、不判输赢、不算手番。
 * 原因是连锁与额外步让同一方可以连走多步，服务端无法用步数奇偶推断
 * 轮到谁；真要裁决就得把浏览器里那套规则再实现一遍，两份必然分叉。
 * 合法性由对手的客户端校验（legalAt + hashOf），代价是作弊者只能改自己
 * 的客户端，而非法着法会被对面直接拒掉。
 *
 * 启动：
 *   node server.js              局域网
 *   node server.js --tunnel     顺便拉起 cloudflared，拿一个公网地址
 *   node server.js 9000         换端口
 */
'use strict';

var http   = require('http');
var fs     = require('fs');
var path   = require('path');
var os     = require('os');
var crypto = require('crypto');
var cp     = require('child_process');

var ARG  = process.argv.slice(2);
var PORT = 8787;
ARG.forEach(function(a){
  if (/^\d+$/.test(a)) PORT = Number(a);
});
var WANT_TUNNEL = ARG.indexOf('--tunnel') >= 0;
var PUBLIC_URL  = process.env.PUBLIC_URL || '';

/*
 * 走隧道时只绑回环地址。
 * cloudflared 本来就只连 127.0.0.1，没必要让同一内网里的其他机器也能
 * 直连这个端口 —— 公司网、宿舍网里"同一个局域网"往往意味着几百台陌生设备。
 * 局域网模式才绑 0.0.0.0。
 */
var HOST = WANT_TUNNEL ? '127.0.0.1' : '0.0.0.0';

var ROOT = __dirname;

/* ============================================================
   静态文件（白名单）
   ============================================================ */
var FILES = {
  '/':                    ['index.html',           'text/html; charset=utf-8'],
  '/index.html':          ['index.html',           'text/html; charset=utf-8'],
  '/tools/vs.html':       ['tools/vs.html',        'text/html; charset=utf-8'],
  '/tools/autotest.html': ['tools/autotest.html',  'text/html; charset=utf-8']
};

/* ============================================================
   房间
   ============================================================ */
var ROOM_TTL   = 30 * 60 * 1000;   // 无人 30 分钟回收
var MAX_ROOMS  = 100;
var MAX_SPECS  = 20;               // 一个房间最多几个观战者
var CODE_ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // 去掉 I O 0 1
var CODE_LEN   = 6;

/*
 * 掉线多久之后允许对手「判胜」。
 * 不自动判负，是为了不让一次地铁过隧道、一次切后台就把人家一局棋吃掉：
 * 掉线只负责开始计时，真正结束这局必须由还在的那一方点一下按钮。
 * 单测里用 GLINE_GRACE_MS 把它压到几十毫秒。
 */
var GRACE_MS = Number(process.env.GLINE_GRACE_MS) > 0
  ? Number(process.env.GLINE_GRACE_MS)
  : 60 * 1000;

var rooms = new Map();

function now(){ return Date.now(); }

function newCode(){
  for (var tries = 0; tries < 500; tries++){
    var s = '';
    for (var i = 0; i < CODE_LEN; i++){
      s += CODE_ALPHA.charAt(crypto.randomInt(CODE_ALPHA.length));
    }
    if (!rooms.has(s)) return s;
  }
  throw new Error('room code exhausted');
}

/*
 * 自选房间码：只收 6 位 A-Z 0-9，统一大写。
 * 不做 O→0 / I→1 这种「聪明」的替换 —— 替错了会把人送进另一个房间，
 * 用户自己敲的码自己负责，别人照着念同一个码就行。
 */
function normCode(v){
  var s = String(v == null ? '' : v).trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(s) ? s : '';
}

function newToken(){ return crypto.randomBytes(12).toString('hex'); }

function makeRoom(cfg, name, code){
  if (rooms.size >= MAX_ROOMS) throw new Error('too many rooms');
  if (code && rooms.has(code)) throw new Error('code taken');
  var r = {
    code: code || newCode(),
    cfg: cfg,
    moves: [],                 // 只存落点：to 是格点序号
    seq: 0,
    status: 'waiting',         // waiting | playing | over
    /*
     * 先手（红方）由哪个「座位」来坐。
     *
     * 座位是身份（谁先进房），阵营是这一局的角色（红/蓝）。平时两者容易混为
     * 一谈，但只要先手要轮换，就必须分开：否则第二局「换你先手」就得连座位、
     * 令牌、在线状态一起搬，一搬全乱。
     *
     * 每开一局翻转一次（只在「双方都同意重开」那一刻翻，认输/判胜/离开都不翻），
     * 于是同一个房间里两位玩家轮流执红先走。客户端据此把座位映射成阵营。
     */
    firstSeat: 0,
    gameNo: 0,                 // 第几局（从 0 开始），只用于界面上说「第 N 局」
    seats: [
      { name:name || '红方', token:newToken(), online:0, leftAt:now() },
      null
    ],
    rematch: [false, false],
    undo: null,                // { by:seat, to:N, at } 待回应的悔棋申请
    left: [false, false],      // 主动点过「离开」的人：两个人都点了就把房间码放回去
    subs: [new Set(), new Set()],
    specs: new Set(),          // 观战者的推送连接
    specTokens: new Set(),     // 观战令牌（刷新后还能接着看）
    created: now(),
    touched: now()
  };
  rooms.set(r.code, r);
  return r;
}

function seatOf(room, token){
  if (!token) return -1;
  for (var i = 0; i < 2; i++){
    if (room.seats[i] && room.seats[i].token === token) return i;
  }
  return -1;
}

/*
 * 座位 → 阵营（0 红 / 1 蓝）。
 *
 * 服务端对外报的 winner 一律是**阵营**，不是座位：客户端只知道自己是红是蓝，
 * 拿座位号去比会正好反过来 —— 而且在先手轮换之后，第二局两边都错。
 * 认输和判胜是由座位发起的，所以在这两处转换一次就够。
 */
function sideOfSeat(room, seat){
  return (seat === room.firstSeat) ? 0 : 1;
}

/*
 * 座位视图。
 * 掉线时长用「已经掉了多少毫秒」而不是「什么时候掉的」：
 * 手机和电脑的时钟经常差几分钟，比对绝对时间会把倒计时算歪。
 * 客户端拿到 offlineMs 之后再自己往后走秒。
 */
function seatView(s){
  if (!s) return null;
  var off = 0;
  if (!s.online && s.leftAt) off = Math.max(0, now() - s.leftAt);
  return { name:s.name, online:!!s.online, offlineMs:off };
}

function roomView(room){
  return {
    t:'state',
    code:room.code,
    cfg:room.cfg,
    moves:room.moves,
    seq:room.seq,
    status:room.status,
    /* 终局结果也要扛得住刷新/离开再回来：只报 status=over 是不够的，
       客户端不知道是谁赢、为什么赢，结果面板就画不出来 */
    winner: (room.status === 'over') ? (room.winner === undefined ? null : room.winner) : null,
    reason: room.status === 'over' ? (room.reason || '') : '',
    seats: [ seatView(room.seats[0]), seatView(room.seats[1]) ],
    /* 先手轮换：客户端靠它把「座位」换算成「阵营」 */
    firstSeat: room.firstSeat,
    gameNo: room.gameNo,
    /* 悔棋申请要能扛住刷新：刷新的人重新拿到 state 时，那条待回应的申请还在 */
    undo: room.undo ? { by:room.undo.by, to:room.undo.to } : null,
    specs: room.specs.size,
    publicUrl: PUBLIC_URL || '',
    graceMs: GRACE_MS
  };
}

/* 观战令牌也有寿命：房间可能开很久，但看的人换了一茬又一茬 */
function rememberSpecToken(room, token){
  room.specTokens.add(token);
  if (room.specTokens.size > 64){
    room.specTokens.delete(room.specTokens.values().next().value);
  }
}

function send(sub, obj){
  try{
    if (sub._ws) sub._ws.write(wsFrame(JSON.stringify(obj)));
    else {
      sub.write('event: msg\n');
      sub.write('data: ' + JSON.stringify(obj) + '\n\n');
    }
  }catch(e){}
}

/* ============================================================
   极简 WebSocket（只够本作用：文本帧 + ping/pong + close）
   ------------------------------------------------------------
   为什么不用 SSE：实测 Cloudflare 隧道会把 SSE 的首包扣在缓冲区里，
   本地 curl 立刻能看到，走隧道一个字节都不下发。WebSocket 是隧道的
   一等公民，双向、无缓冲，顺手也省掉了 POST 落子的一个来回。
   ============================================================ */
var WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsAccept(key){
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function wsFrame(str){
  var payload = Buffer.from(str, 'utf8');
  var len = payload.length, head;
  if (len < 126){
    head = Buffer.from([0x81, len]);
  } else if (len < 65536){
    head = Buffer.alloc(4);
    head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

function wsControl(opcode, payload){
  var p = payload || Buffer.alloc(0);
  return Buffer.concat([Buffer.from([0x80 | opcode, p.length]), p]);
}

/* 客户端帧一定带掩码；不完整就返回 null，等下一块数据 */
function wsParse(buf){
  if (buf.length < 2) return null;
  var opcode = buf[0] & 0x0f;
  var masked = (buf[1] & 0x80) !== 0;
  var len = buf[1] & 0x7f;
  var off = 2;

  if (len === 126){
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2); off = 4;
  } else if (len === 127){
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2)); off = 10;
  }
  if (len > 1 << 20) return { fatal:true };

  var mask = null;
  if (masked){
    if (buf.length < off + 4) return null;
    mask = buf.slice(off, off + 4); off += 4;
  }
  if (buf.length < off + len) return null;

  var payload = buf.slice(off, off + len);
  if (masked){
    for (var i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
  }
  return { opcode:opcode, payload:payload, consumed: off + len };
}

function broadcast(room, obj, exceptSeat){
  for (var i = 0; i < 2; i++){
    if (i === exceptSeat) continue;
    room.subs[i].forEach(function(res){ send(res, obj); });
  }
  /* 观战的也要看：落子、认输、重开、悔棋，他们与对局者收同一份 */
  room.specs.forEach(function(res){ send(res, obj); });
}

function presence(room){
  broadcast(room, roomView(room));
}

/* ============================================================
   工具
   ============================================================ */
function json(res, code, obj){
  res.writeHead(code, {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store'
  });
  res.end(JSON.stringify(obj));
}

function readBody(req, cb){
  var buf = '', size = 0, dead = false;
  req.on('data', function(chunk){
    if (dead) return;
    size += chunk.length;
    if (size > 8192){ dead = true; cb(new Error('body too large')); return; }
    buf += chunk;
  });
  req.on('end', function(){
    if (dead) return;
    if (!buf) return cb(null, {});
    try { cb(null, JSON.parse(buf)); }
    catch(e){ cb(e); }
  });
  req.on('error', function(){ if (!dead){ dead = true; cb(new Error('read error')); } });
}

function clientIp(req){
  /* 走 Cloudflare 隧道时 socket 全是 127.0.0.1，限速得看这两个头 */
  var h = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '';
  if (h) return String(h).split(',')[0].trim();
  return req.socket.remoteAddress || '?';
}

var rate = new Map();
function limited(ip, max){
  var t = now();
  var rec = rate.get(ip);
  if (!rec || t - rec.t > 60000){ rate.set(ip, { n:1, t:t }); return false; }
  rec.n++;
  return rec.n > (max || 120);
}

/* 每分钟清一次闲置房间；短局游戏没有存档价值，落盘反而是负担 */
setInterval(function(){
  var t = now();
  rooms.forEach(function(r, code){
    if (t - r.touched > ROOM_TTL) closeRoom(r, 'idle');
  });
  rate.clear();
}, 60000).unref();

/* ============================================================
   API
   ============================================================ */
/*
 * 统一的「进房」：座位空就坐，座位满就观战，令牌对得上就回到原位。
 * 三种入口共用这一份逻辑 —— 自选码进房、邀请链接、刷新回房。
 */
function roomEntered(room, seat, token, resumed){
  return {
    code: room.code,
    role: seat < 0 ? 'spec' : (seat === 0 ? 'host' : 'guest'),
    seat: seat,
    token: token,
    cfg: room.cfg,
    moves: room.moves,
    seq: room.seq,
    status: room.status,
    winner: (room.status === 'over') ? (room.winner === undefined ? null : room.winner) : null,
    reason: room.status === 'over' ? (room.reason || '') : '',
    specs: room.specs.size,
    graceMs: GRACE_MS,
    firstSeat: room.firstSeat,
    gameNo: room.gameNo,
    resumed: !!resumed
  };
}

function joinOrWatch(room, body, res){
  room.touched = now();

  /* 1) 老座位：令牌对得上就还回原位。离开过也认 —— 这是「凭码回来」的关键 */
  var back = seatOf(room, body.token);
  if (back >= 0){
    room.left[back] = false;
    presence(room);
    return json(res, 200, roomEntered(room, back, room.seats[back].token, true));
  }

  /* 2) 还有空位：先到先坐 */
  if (!room.seats[1]){
    var name = String(body.name || '').slice(0, 12) || '蓝方';
    room.seats[1] = { name:name, token:newToken(), online:0, leftAt:now() };
    room.left[1] = false;
    room.status = 'playing';
    broadcast(room, { t:'join', seats: roomView(room).seats, status:'playing' });
    return json(res, 200, roomEntered(room, 1, room.seats[1].token, false));
  }

  /* 3) 满员：观战。房间码就是这局棋的地址，人满了不等于门关上 */
  var tok = String(body.token || '');
  if (!tok || !room.specTokens.has(tok)){
    if (room.specs.size >= MAX_SPECS) return json(res, 409, { error:'room full' });
    tok = newToken();
    rememberSpecToken(room, tok);
  }
  return json(res, 200, roomEntered(room, -1, tok, true));
}

function apiRoomCreate(req, res){
  var ip = clientIp(req);
  if (limited(ip, 60)) return json(res, 429, { error:'too many requests' });

  readBody(req, function(err, body){
    if (err) return json(res, 400, { error:'bad body' });

    var raw  = String(body.code == null ? '' : body.code).trim();
    var code = normCode(raw);
    if (raw && !code) return json(res, 400, { error:'bad code' });

    /*
     * 「输入哪个进哪个」：这个码已经有人开了，那就不是再开一间，而是进那一间。
     * 只有码没人用时才真的建一张新桌子。
     */
    if (code){
      var hit = rooms.get(code);
      if (hit) return joinOrWatch(hit, body, res);
    }

    var cfg = body.cfg || {};
    var W = Number(cfg.W), H = Number(cfg.H);
    if (!(W >= 3 && W <= 39 && H >= 3 && H <= 39)) return json(res, 400, { error:'bad size' });

    /*
     * 寿命长度：客户端是 5 / 8 / 13 / 20 四档 + 自填 2–99，
     * 这里按同一套范围收（2–99），不认就回默认 5 ——
     * 规则值两边必须一模一样，否则第一步就走岔。
     */
    var lifeLen = Number(cfg.lifeLen);
    if (!(lifeLen >= 2 && lifeLen <= 99)) lifeLen = 5;

    var r;
    try {
      r = makeRoom({
        W: W, H: H,
        cover: !!cfg.cover,
        life: !!cfg.life,
        lifeLen: Math.round(lifeLen),
        lastStand: !!cfg.lastStand
      }, String(body.name || '').slice(0, 12), code);
    } catch(e){
      /* 两个请求同时抢同一个码：后到的那个直接去进房，别再建一张 */
      if (code && rooms.has(code)) return joinOrWatch(rooms.get(code), body, res);
      return json(res, 503, { error:'room table full' });
    }

    json(res, 200, roomEntered(r, 0, r.seats[0].token, false));
  });
}

function apiRoomJoin(req, res, room){
  var ip = clientIp(req);
  if (limited(ip, 120)) return json(res, 429, { error:'too many requests' });

  readBody(req, function(err, body){
    if (err) return json(res, 400, { error:'bad body' });
    joinOrWatch(room, body, res);
  });
}

function apiRoomMove(req, res, room, token){
  var seat = seatOf(room, token);
  if (seat < 0) return json(res, 403, { error:'bad token' });
  if (room.status !== 'playing') return json(res, 409, { error:'not playing' });

  readBody(req, function(err, body){
    if (err) return json(res, 400, { error:'bad body' });

    var to = body.to, seq = Number(body.seq);
    if (typeof to !== 'number' || to < 0 || to >= room.cfg.W * room.cfg.H){
      return json(res, 400, { error:'bad move' });
    }
    if (seq !== room.seq + 1){
      /* 客户端和自己看到的不一致：把权威着法序列发回去，让它重放 */
      return json(res, 409, { error:'seq mismatch', seq: room.seq, moves: room.moves });
    }

    /*
     * 落了子，「最后一手」就变了，之前那条悔棋申请失去依据，直接作废。
     * 通知申请方：「对方已经又走了一步」—— 不回应的僵局也有个了结。
     */
    if (room.undo){
      var waiter = room.undo.by;
      room.undo = null;
      broadcast(room, { t:'undoNo', by: waiter, reason:'moved' });
    }

    room.moves.push(to);
    room.seq++;
    room.touched = now();

    broadcast(room, {
      t:'move', to:to, seq:room.seq,
      hash: String(body.hash || ''), seat:seat
    });

    json(res, 200, { ok:true, seq:room.seq });
  });
}

function apiRoomAct(req, res, room, token){
  var seat = seatOf(room, token);
  if (seat < 0) return json(res, 403, { error:'bad token' });

  readBody(req, function(err, body){
    if (err) return json(res, 400, { error:'bad body' });
    var kind = String(body.kind || '');
    room.touched = now();

    if (kind === 'resign'){
      if (room.status === 'over') return json(res, 200, { ok:true });
      room.status = 'over';
      room.undo = null;
      /* 胜负要记下来：否则离开再回来，棋局虽然还在，结果面板却没了。
         认输的人是 seat，赢的是对面那个座位 —— 再换算成阵营报出去 */
      room.winner = sideOfSeat(room, 1 - seat);
      room.reason = 'resign';
      broadcast(room, { t:'over', winner: room.winner, reason: room.reason, by: seat });
      return json(res, 200, { ok:true });
    }

    if (kind === 'over'){
      /*
       * 胜负是客户端算出来的（服务端不懂规则），这里只做广播与记账。
       * 两端各自都会报一次，重复报不会有害：只是把 status 再置一次。
       */
      room.status = 'over';
      room.undo = null;
      room.winner = (body.winner === -1 || body.winner === 0 || body.winner === 1) ? body.winner : null;
      room.reason = String(body.reason || '');
      broadcast(room, { t:'over', winner: room.winner, reason: room.reason });
      return json(res, 200, { ok:true });
    }

    if (kind === 'rematch'){
      room.rematch[seat] = true;
      var both = room.rematch[0] && room.rematch[1];
      if (both){
        room.moves = [];
        room.seq = 0;
        room.status = 'playing';
        room.winner = null;
        room.reason = '';
        room.rematch = [false, false];
        room.undo = null;
        /*
         * 先手轮换：新的一局换另一方执红。
         * 只在这里翻 —— 认输、判胜、离开都不算「开新局」，翻了会让同一个人
         * 连着两局先走（判胜后重开时最容易撞上）。
         */
        room.firstSeat = 1 - room.firstSeat;
        room.gameNo++;
        broadcast(room, {
          t:'rematch', cfg:room.cfg, seats:roomView(room).seats,
          firstSeat:room.firstSeat, gameNo:room.gameNo
        });
      } else {
        broadcast(room, { t:'rematchWait', by: seat });
      }
      return json(res, 200, { ok:true, waiting: !both, firstSeat:room.firstSeat, gameNo:room.gameNo });
    }

    /*
     * 悔棋：申请 → 对方同意 → 截断着法序列 → 双端各自整局重放。
     *
     * 为什么必须绕服务端一圈：着法序列是这局棋唯一的权威。
     * 谁在自己那边 pop 一步，两端立刻分叉，而分叉在界面上看不出来
     * （棋盘只是长得不一样，谁都不知道谁对）。
     *
     * 只允许退一手（to 必须正好是「最后一手之前」）：
     * 多退几步的能力没有任何界面需要，却能让一个写错的客户端
     * 把整局棋抹掉，而对手屏幕上只写着一句「同意悔棋」。
     * 想连退就再申请一次 —— 每次都由人点一下同意。
     */
    if (kind === 'undoReq'){
      if (room.status !== 'playing') return json(res, 409, { error:'not playing' });
      if (!room.moves.length) return json(res, 409, { error:'no moves' });
      var keep = Number(body.to);
      if (!isFinite(keep) || keep !== room.moves.length - 1){
        return json(res, 400, { error:'not last move' });
      }
      room.undo = { by: seat, to: keep, at: now() };
      broadcast(room, { t:'undoReq', by: seat, to: keep });
      return json(res, 200, { ok:true, to:keep });
    }

    if (kind === 'undoAns'){
      var ask = room.undo;                 /* 注意别用 req：那是 HTTP 请求对象 */
      if (!ask) return json(res, 409, { error:'no request' });
      /* 自己不能同意自己 —— 否则悔棋就是单方面撤销，申请这一步白做 */
      if (ask.by === seat) return json(res, 403, { error:'own request' });

      if (!body.accept){
        room.undo = null;
        broadcast(room, { t:'undoNo', by: seat });
        return json(res, 200, { ok:true, accepted:false });
      }
      /* 申请递过去的时间里对方又走了一步：这时「最后一手」已经换了 */
      if (ask.to !== room.moves.length - 1){
        room.undo = null;
        broadcast(room, { t:'undoNo', by: seat, reason:'moved' });
        return json(res, 409, { error:'stale' });
      }
      room.moves = room.moves.slice(0, ask.to);
      room.seq = ask.to;
      room.undo = null;
      room.touched = now();
      /* 把截断后的完整序列一起发下去：两边拿同一份，各自重放到同一局面 */
      broadcast(room, {
        t:'undo', to:ask.to, seq:room.seq, moves:room.moves, by:ask.by
      });
      return json(res, 200, { ok:true, accepted:true, seq:room.seq });
    }

    if (kind === 'undoCancel'){
      if (!room.undo || room.undo.by !== seat) return json(res, 200, { ok:true });
      room.undo = null;
      broadcast(room, { t:'undoNo', by: seat, cancel:true });
      return json(res, 200, { ok:true });
    }

    if (kind === 'leave'){
      /*
       * 主动「离开」不等于弃局：座位留着、令牌留着，凭房间码还能回到原位。
       * 真正回收这张桌子只有两种情况 —— 两个人都点了离开（没人下了），
       * 或者闲置超过 ROOM_TTL（浏览器直接关掉的人不会点这个按钮）。
       */
      room.undo = null;
      if (room.seats[seat]){
        room.seats[seat].online = 0;
        room.seats[seat].leftAt = now();
        room.left[seat] = true;
      }
      broadcast(room, { t:'leave', seat: seat, seats: roomView(room).seats });

      var here = 0, gone = 0;
      for (var i = 0; i < 2; i++){
        if (!room.seats[i]) continue;
        here++;
        if (room.left[i]) gone++;
      }
      if (here > 0 && gone === here) closeRoom(room, 'empty');
      return json(res, 200, { ok:true });
    }

    /*
     * 掉线判胜。
     * 服务端只认两件事：对手现在确实不在线，且不在线已经超过宽限期。
     * 不下线 → 一直等（掉线的人回来，计时就清零了）。
     */
    if (kind === 'claim'){
      if (room.status === 'over') return json(res, 200, { ok:true, already:true });
      if (room.status !== 'playing') return json(res, 409, { error:'not playing' });
      /* 一手都没下就掉线，不算一局棋 —— 那叫「人没来」，直接离开房间就好 */
      if (!room.moves.length) return json(res, 409, { error:'no moves' });

      var opp = room.seats[1 - seat];
      if (!opp) return json(res, 409, { error:'no opponent' });
      if (opp.online) return json(res, 409, { error:'opponent online', wait:0 });

      var since = opp.leftAt || room.touched || now();
      var off  = now() - since;
      if (off < GRACE_MS){
        return json(res, 409, {
          error:'still in grace',
          wait: Math.ceil((GRACE_MS - off) / 1000)
        });
      }

      room.status = 'over';
      /* 判胜方是申请人（座位），对外同样报阵营 */
      room.winner = sideOfSeat(room, seat);
      room.reason = 'offline';
      room.rematch = [false, false];
      room.undo = null;
      broadcast(room, { t:'over', winner: room.winner, reason:'offline' });
      return json(res, 200, { ok:true, winner:room.winner });
    }

    json(res, 400, { error:'unknown act' });
  });
}

/*
 * 把一个订阅者挂到座位上。SSE 与 WebSocket 共用这一套，
 * 区别只在 send() 里：SSE 写 event/data，WS 写帧。
 */
function attachSub(room, seat, sub){
  var spec = (seat < 0);
  if (spec){
    room.specs.add(sub);
  } else {
    room.subs[seat].add(sub);
    room.seats[seat].online++;
    room.seats[seat].leftAt = 0;      // 回来了，掉线计时清零
    room.left[seat] = false;
  }
  room.touched = now();

  send(sub, roomView(room));
  presence(room);

  var beat = setInterval(function(){
    try{
      if (sub._ws) sub._ws.write(wsControl(0x9));   // ping
      else sub.write(': ping\n\n');
    }catch(e){}
  }, 20000);

  var done = false;
  return function detach(){
    if (done) return;
    done = true;
    clearInterval(beat);
    if (spec){
      room.specs.delete(sub);
    } else {
      room.subs[seat].delete(sub);
      if (room.seats[seat]){
        room.seats[seat].online = Math.max(0, room.seats[seat].online - 1);
        /* 最后一条连接断了才开始计时，多标签页开着的不会误判 */
        if (!room.seats[seat].online) room.seats[seat].leftAt = now();
      }
    }
    room.touched = now();
    presence(room);
  };
}

/*
 * 关掉一张桌子，把房间码立刻还回去。
 * 只在「已经没有对局者」时调用（双方都点了离开，或者闲置超时）：
 * 观战者也许会看到一半，所以先告诉他们一声再断开。
 */
function closeRoom(room, why){
  var bye = { t:'closed', code:room.code, reason:why || '' };
  function endSub(sub){
    send(sub, bye);
    try{ if (sub._ws) sub._ws.end(); else sub.end(); }catch(e){}
  }
  room.subs[0].forEach(endSub);
  room.subs[1].forEach(endSub);
  room.specs.forEach(endSub);
  room.subs[0].clear(); room.subs[1].clear(); room.specs.clear();
  rooms.delete(room.code);
}

function apiRoomEvents(req, res, room, token){
  var seat = seatOf(room, token);
  var spec = (seat < 0) && token && room.specTokens.has(token);
  if (seat < 0 && !spec){
    res.writeHead(403, { 'Content-Type':'text/plain; charset=utf-8' });
    res.end('bad token');
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  /* 断线后浏览器自动重连的间隔 */
  res.write('retry: 1500\n\n');

  var detach = attachSub(room, seat, res);   // seat === -1 表示观战
  /* res 的 close 更可靠：客户端 abort 时 req 上不一定每次都能收到 */
  res.on('close', detach);
  req.on('close', detach);
  req.on('error', detach);
}

function apiRoomState(req, res, room, token, url){
  var seat = seatOf(room, token);
  var spec = (seat < 0) && token && room.specTokens.has(token);
  if (seat < 0 && !spec) return json(res, 403, { error:'bad token' });
  var since = Number(url.searchParams.get('since') || -1);
  if (since >= 0 && since === room.seq){
    return json(res, 200, { t:'noop', seq: room.seq });
  }
  json(res, 200, roomView(room));
}

/* ============================================================
   路由
   ============================================================ */
var server = http.createServer(function(req, res){
  var url = new URL(req.url || '/', 'http://x');
  var p = url.pathname;

  /* ---- API ---- */
  if (p === '/api/info'){
    return json(res, 200, {
      publicUrl: PUBLIC_URL || '',
      rooms: rooms.size,
      uptime: Math.round(process.uptime())
    });
  }

  if (p === '/api/room' && req.method === 'POST'){
    return apiRoomCreate(req, res);
  }

  var m = p.match(/^\/api\/room\/([A-Z0-9]{6})\/(join|move|act|events|state)$/);
  if (m){
    var code = m[1], kind = m[2];
    var room = rooms.get(code);
    if (!room) return json(res, 404, { error:'no such room' });

    var token = url.searchParams.get('token') || '';
    if (!token && req.method === 'POST'){
      /* token 也可以放在 body 里；这里先取 query，body 由各 handler 读 */
    }

    if (kind === 'join' && req.method === 'POST') return apiRoomJoin(req, res, room);
    if (kind === 'events' && req.method === 'GET') return apiRoomEvents(req, res, room, token);
    if (kind === 'state' && req.method === 'GET') return apiRoomState(req, res, room, token, url);

    if (kind === 'move' && req.method === 'POST') return apiRoomMove(req, res, room, token);
    if (kind === 'act' && req.method === 'POST')  return apiRoomAct(req, res, room, token);
    return json(res, 405, { error:'method not allowed' });
  }

  if (p.indexOf('/api/') === 0) return json(res, 404, { error:'not found' });

  /* ---- 静态 ---- */
  var hit = FILES[p];
  if (!hit){
    res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'});
    return res.end('404');
  }
  fs.readFile(path.join(ROOT, hit[0]), function(err, buf){
    if (err){
      res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'});
      return res.end('404');
    }
    res.writeHead(200, {
      'Content-Type': hit[1],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(buf);
  });
});

server.on('error', function(e){
  if (e.code === 'EADDRINUSE'){
    console.error('\n端口 ' + PORT + ' 已被占用。换一个：node server.js 8788\n');
    process.exit(1);
  }
  throw e;
});

/* ============================================================
   WebSocket 入口：/api/room/:code/ws?token=...
   ------------------------------------------------------------
   隧道下 SSE 会被缓冲，所以推送主通道换成 WS；SSE 保留给
   老浏览器 / 本机调试（两端逻辑在 attachSub 里是同一份）。
   ============================================================ */
server.on('upgrade', function(req, socket){
  var url;
  try { url = new URL(req.url || '/', 'http://x'); }
  catch(e){ socket.destroy(); return; }

  var m = url.pathname.match(/^\/api\/room\/([A-Z0-9]{6})\/ws$/);
  var room = m ? rooms.get(m[1]) : null;
  var token = url.searchParams.get('token') || '';
  var seat = room ? seatOf(room, token) : -1;
  var spec = (room && seat < 0 && token && room.specTokens.has(token)) ? true : false;
  var key = req.headers['sec-websocket-key'];

  if (!room || (seat < 0 && !spec) || !key){
    try { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch(e){}
    socket.destroy();
    return;
  }

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + wsAccept(String(key)) + '\r\n\r\n'
  );
  socket.setNoDelay(true);

  var detach = attachSub(room, seat, { _ws: socket });

  var buf = Buffer.alloc(0);
  socket.on('data', function(chunk){
    buf = Buffer.concat([buf, chunk]);
    for (;;){
      var f = wsParse(buf);
      if (!f) break;
      if (f.fatal){ socket.destroy(); return; }
      buf = buf.slice(f.consumed);

      if (f.opcode === 0x8){ detach(); try{ socket.end(); }catch(e){} return; }
      if (f.opcode === 0x9){ try{ socket.write(wsControl(0xA, f.payload)); }catch(e){} continue; }
      if (f.opcode === 0xA) continue;
      /* 文本帧：客户端目前不用它发业务消息（落子走 POST），留着不处理 */
    }
  });

  socket.on('close', detach);
  socket.on('error', detach);
});

/* ============================================================
   Cloudflare 隧道
   ------------------------------------------------------------
   由 node 自己拉起 cloudflared，省掉第二个窗口和手工复制地址。
   它把公网地址打在 stderr 的框里，这里扫出来存进 PUBLIC_URL，
   页面通过 /api/info 拿到它，邀请链接就不会是 localhost。
   ============================================================ */
function startTunnel(){
  var local = path.join(ROOT, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  var bin = fs.existsSync(local) ? local : (process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  var child;
  try {
    child = cp.spawn(bin, ['tunnel', '--url', 'http://127.0.0.1:' + PORT, '--no-autoupdate'], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch(e){
    return false;
  }

  var buf = '';
  function scan(s){
    buf += s;
    var m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && PUBLIC_URL !== m[0]){
      PUBLIC_URL = m[0];
      console.log('');
      console.log('  ★ 公网地址（发给对方即可）');
      console.log('    ' + PUBLIC_URL);
      console.log('');
    }
  }
  child.stdout.on('data', function(d){ scan(d.toString()); });
  child.stderr.on('data', function(d){ scan(d.toString()); });

  child.on('error', function(){
    console.log('');
    console.log('  没找到 cloudflared，先只跑局域网。');
    console.log('  想跨网络：到 https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
    console.log('  下载 cloudflared.exe 放到本目录，再重新运行 start.bat');
    console.log('');
  });
  child.on('exit', function(code){
    if (PUBLIC_URL) console.log('  cloudflared 已退出（code ' + code + '），公网地址失效。');
  });

  return true;
}

server.listen(PORT, HOST, function(){
  var ips = [];
  var nets = os.networkInterfaces();
  Object.keys(nets).forEach(function(name){
    (nets[name] || []).forEach(function(n){
      if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
    });
  });

  console.log('');
  console.log('  G-LINE 联机服务');
  console.log('  ------------------------------------------');
  console.log('  本机   http://localhost:' + PORT + '/');

  if (WANT_TUNNEL){
    console.log('  绑定   127.0.0.1（仅本机，内网其他机器连不上）');
  } else {
    ips.forEach(function(ip){
      console.log('  局域网 http://' + ip + ':' + PORT + '/');
    });
  }

  if (WANT_TUNNEL){
    console.log('');
    console.log('  正在拉起 cloudflared…（地址生成后大约还要 10 秒才能访问）');
    startTunnel();
  } else {
    console.log('');
    console.log('  仅局域网。要跨网络：node server.js --tunnel');
  }
  console.log('');
  console.log('  Ctrl+C 停止。');
  console.log('');
});
