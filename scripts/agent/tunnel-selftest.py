# Local tunnel self-test: WebSocket handshake to websockify on 127.0.0.1:PORT (websockify
# ignores the path; Caddy routes by it), then expect the sshd banner in the first frame.
# Exit 0 if it works.
#   python3 tunnel-selftest.py PORT
import socket, sys
s = socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=5)
s.sendall(b"GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
          b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: binary\r\n\r\n")
buf = b""
while b"SSH-2.0" not in buf:
    d = s.recv(4096)
    if not d: break
    buf += d
ok = b" 101 " in buf.split(b"\r\n")[0] and b"SSH-2.0" in buf
print("selftest", "OK" if ok else "FAIL", buf[:60])
sys.exit(0 if ok else 1)
