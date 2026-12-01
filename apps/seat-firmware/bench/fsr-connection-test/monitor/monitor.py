import sys, time, json, threading, webbrowser, re, argparse
from pathlib import Path
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
try:
    import serial
    from serial.tools import list_ports
except ImportError as exc:
    raise SystemExit('pyserial is required. Run: python -m pip install -r requirements.txt') from exc

BASE = Path(__file__).resolve().parent
CHANNEL_COUNT = 16
SERIAL_PORT = None
HTTP_PORT = 8765
# 32채널 펌웨어(MUX 2 = C16~C31)의 프레임도 읽는다. 이 모니터는 좌판 C0~C15만 보인다
FRAME_PATTERN = re.compile(b','.join(b'C' + str(k).encode() + rb':(\d+)' for k in range(CHANNEL_COUNT))
                           + b'(?:' + b''.join(b',C' + str(k).encode() + rb':\d+' for k in range(CHANNEL_COUNT, 2 * CHANNEL_COUNT)) + b')?')
lock = threading.Lock()
stop = threading.Event()
wanted = '--paused' not in sys.argv
samples = deque(maxlen=200)
state = {'status':'연결 준비 중', 'port':'', 'values':[None] * CHANNEL_COUNT, 'count':0, 'min':[None] * CHANNEL_COUNT, 'max':[None] * CHANNEL_COUNT, 'mode':f'mux{CHANNEL_COUNT}', 'last':0, 'saving':False}

def reader():
    connection = None
    buffer = bytearray()
    try:
        while not stop.is_set():
            with lock:
                enabled = wanted
            if not enabled:
                if connection:
                    connection.close()
                    connection = None
                with lock:
                    state['status'] = '연결 해제됨'
                stop.wait(.2)
                continue
            if connection is None:
                try:
                    device = SERIAL_PORT
                    if device is None:
                        p = next((p for p in list_ports.comports() if p.vid==0x10C4 and p.pid==0xEA60), None)
                        if p is None:
                            with lock: state['status'] = 'ESP32 포트 없음 · USB 연결 또는 --port 설정을 확인하세요'
                            stop.wait(1)
                            continue
                        device = p.device
                    connection = serial.Serial()
                    connection.port, connection.baudrate, connection.timeout = device, 115200, .1
                    connection.dtr, connection.rts = False, False
                    connection.open()
                    connection.reset_input_buffer()
                    buffer.clear()
                    last_received = time.monotonic()
                    with lock:
                        state['port'] = device
                        state['status'] = device + ' 연결됨 · 데이터 대기 중'
                except (serial.SerialException, OSError) as e:
                    connection = None
                    with lock: state['status'] = '연결 실패: ' + str(e)
                    stop.wait(1)
                    continue
            try:
                buffer.extend(connection.read(max(1, min(connection.in_waiting, 8192))))
                while b'\n' in buffer:
                    line, _, rest = buffer.partition(b'\n')
                    buffer = bytearray(rest)
                    match = FRAME_PATTERN.fullmatch(line.strip())
                    if not match: continue
                    values = [int(v) for v in match.groups()]
                    if any(v > 4095 for v in values): continue
                    now = time.time()
                    last_received = time.monotonic()
                    with lock:
                        samples.append([now, *values])
                        state.update(status=f'C0~C{CHANNEL_COUNT-1} 실제 데이터 수신 중', values=values, last=now,
                                     count=state['count']+1,
                                     min=[v if old is None else min(old,v) for old,v in zip(state['min'],values)],
                                     max=[v if old is None else max(old,v) for old,v in zip(state['max'],values)])
                if len(buffer)>8192: buffer.clear()
                if time.monotonic()-last_received>2:
                    with lock: state['status'] = '포트 열림 · 최근 데이터 없음'
            except (serial.SerialException, OSError) as e:
                try: connection.close()
                except Exception: pass
                connection = None
                with lock: state['status'] = '연결 끊김: ' + str(e)
                stop.wait(1)
    finally:
        if connection: connection.close()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/api':
            with lock: data = dict(state, samples=list(samples), enabled=wanted)
            payload = json.dumps(data, ensure_ascii=False).encode()
            kind = 'application/json; charset=utf-8'
        elif self.path in ('/', '/index.html'):
            payload = (BASE/'monitor.html').read_bytes()
            kind = 'text/html; charset=utf-8'
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(payload)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(payload)
    def do_POST(self):
        global wanted
        if self.path not in ('/connect','/disconnect','/reset'):
            self.send_error(404)
            return
        # Accept controls only from this local page.
        if self.headers.get('Origin') not in (None, f'http://127.0.0.1:{self.server.server_port}', f'http://localhost:{self.server.server_port}'):
            self.send_error(403)
            return
        with lock:
            if self.path == '/reset':
                samples.clear()
                state.update(values=[None] * CHANNEL_COUNT,count=0,min=[None] * CHANNEL_COUNT,max=[None] * CHANNEL_COUNT,last=0)
            else:
                wanted = self.path == '/connect'
        self.send_response(204)
        self.send_header('Content-Length','0')
        self.end_headers()
    def log_message(self,*args): pass

def main():
    global wanted, SERIAL_PORT, HTTP_PORT
    parser = argparse.ArgumentParser(description='SitSense FSR C0-C15 live monitor (no file recording).')
    parser.add_argument('--port', help='Serial port, e.g. COM3 or /dev/ttyUSB0. Default: auto-detect a CP210x board.')
    parser.add_argument('--http-port', type=int, default=8765, help='Local web port (default: 8765).')
    parser.add_argument('--paused', action='store_true', help='Start with serial reception paused.')
    parser.add_argument('--open', action='store_true', help='Open the monitor in the default browser.')
    args = parser.parse_args()
    if not 1 <= args.http_port <= 65535:
        parser.error('--http-port must be between 1 and 65535')
    SERIAL_PORT, HTTP_PORT, wanted = args.port, args.http_port, not args.paused
    url = f'http://127.0.0.1:{HTTP_PORT}'
    try:
        server = ThreadingHTTPServer(('127.0.0.1', HTTP_PORT), Handler)
    except OSError as exc:
        raise SystemExit(f'Cannot open {url}: {exc}. Close the existing monitor or use --http-port.') from exc
    worker = threading.Thread(target=reader, daemon=True)
    worker.start()
    print(f'SitSense FSR monitor: {url} (file recording disabled)', flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        worker.join(timeout=3)
        server.server_close()


if __name__ == '__main__':
    main()
