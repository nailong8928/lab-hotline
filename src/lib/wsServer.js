'use strict';

const crypto = require('node:crypto');
const EventEmitter = require('node:events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Minimal, RFC 6455 compliant WebSocket connection wrapper (zero external deps).
 * Supports text frames, fragmented frames, masked client frames, ping/pong, and close.
 */
class WebSocketConnection extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket;
    this.req = req;
    this.readyState = 1; // OPEN
    this._buffer = Buffer.alloc(0);
    this._fragOpcode = null;
    this._fragChunks = [];

    this._pingTimer = setInterval(() => {
      if (this.readyState === 1) this.ping();
    }, 25000);
    this._pingTimer.unref();

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._cleanup());
    socket.on('error', (err) => {
      this.emit('error', err);
      this._cleanup();
    });
  }

  send(data) {
    if (this.readyState !== 1) return;
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    this._writeFrame(0x1, Buffer.from(text, 'utf8'));
  }

  ping(payload = Buffer.alloc(0)) {
    if (this.readyState !== 1) return;
    this._writeFrame(0x9, payload);
  }

  pong(payload = Buffer.alloc(0)) {
    if (this.readyState !== 1) return;
    this._writeFrame(0xA, payload);
  }

  close(code = 1000, reason = '') {
    if (this.readyState !== 1) return;
    this.readyState = 2; // CLOSING
    const reasonBuf = Buffer.from(reason, 'utf8');
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this._writeFrame(0x8, payload);
    this.socket.end();
    this._cleanup();
  }

  _cleanup() {
    if (this.readyState === 3) return;
    this.readyState = 3; // CLOSED
    clearInterval(this._pingTimer);
    this.emit('close');
  }

  _writeFrame(opcode, payload) {
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  _onData(chunk) {
    this._buffer = Buffer.concat([this._buffer, chunk]);

    while (this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < offset + 2) return;
        payloadLen = this._buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this._buffer.length < offset + 8) return;
        const bigLen = this._buffer.readBigUInt64BE(offset);
        payloadLen = Number(bigLen);
        offset += 8;
      }

      const maskLen = masked ? 4 : 0;
      if (this._buffer.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this._buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(this._buffer.subarray(offset, offset + payloadLen));
      this._buffer = this._buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      this._handleFrame(fin, opcode, payload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      // Close frame
      this.close(1000);
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      this.pong(payload);
      return;
    }
    if (opcode === 0xA) {
      // Pong
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        this.emit('message', opcode === 0x1 ? payload.toString('utf8') : payload);
      } else {
        this._fragOpcode = opcode;
        this._fragChunks = [payload];
      }
      return;
    }

    if (opcode === 0x0 && this._fragOpcode !== null) {
      this._fragChunks.push(payload);
      if (fin) {
        const full = Buffer.concat(this._fragChunks);
        const op = this._fragOpcode;
        this._fragOpcode = null;
        this._fragChunks = [];
        this.emit('message', op === 0x1 ? full.toString('utf8') : full);
      }
    }
  }
}

/**
 * Attaches an RFC 6455 WebSocket upgrade handler to an existing Node.js http.Server.
 */
function attachWebSocketServer(httpServer, { path: wsPath = '/ws', verifyClient = null, onConnection }) {
  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== wsPath) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    if (verifyClient && !verifyClient(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + WS_GUID, 'utf8')
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ].join('\r\n');

    socket.write(responseHeaders);
    const conn = new WebSocketConnection(socket, req);
    if (head && head.length > 0) {
      conn._onData(head);
    }
    onConnection(conn, req);
  });
}

module.exports = { attachWebSocketServer, WebSocketConnection };
