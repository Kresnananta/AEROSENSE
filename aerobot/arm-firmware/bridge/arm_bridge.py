#!/usr/bin/env python3
"""Jembatan SSE aerobot/display (:4210/events?display=arm) -> USB-C Serial ESP32 lengan motor DC."""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from typing import Optional

ACTION_TO_CMD = {
    "wake": "GREET",
    "waking": "GREET",
    "person_greet": "GREET",
    "speak": "SPEAK",
    "speaking": "SPEAK",
    "sleep": "SLEEP",
    "sleeping": "SLEEP",
    "listening": "IDLE",
    "thinking": "IDLE",
    "stop": "IDLE",
    "person_engaged": "IDLE",
}

USB_HINTS = ("cp210", "ch340", "ch341", "ch9102", "ftdi", "esp32", "usb serial", "uart")


def map_event_to_command(event: object) -> Optional[str]:
    """Ubah event JSON dari aerobot/display atau aerobot/vision menjadi perintah pendek ESP32."""
    if not isinstance(event, dict):
        return None
    action = event.get("action")
    if isinstance(action, str):
        return ACTION_TO_CMD.get(action.strip().lower())
    kind = event.get("type")
    if isinstance(kind, str):
        return ACTION_TO_CMD.get(kind.strip().lower())
    return None


def parse_sse_data_line(raw_line: str) -> Optional[dict]:
    """Ambil payload JSON dari satu baris SSE `data: ...`."""
    line = raw_line.strip()
    if not line.startswith("data:"):
        return None
    payload = line[5:].strip()
    if not payload or not payload.startswith("{"):
        return None
    try:
        parsed = json.loads(payload)
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def detect_esp32_port(serial_tools_module) -> Optional[str]:
    ports = list(serial_tools_module.comports())
    if not ports:
        return None
    for p in ports:
        desc = f"{p.description or ''} {p.manufacturer or ''} {p.hwid or ''}".lower()
        if any(hint in desc for hint in USB_HINTS):
            return p.device
    return ports[0].device if len(ports) == 1 else None


class SerialWriter:
    def __init__(self, port: str, baud: int, dry_run: bool = False, verbose: bool = False):
        self.port = port
        self.baud = baud
        self.dry_run = dry_run
        self.verbose = verbose
        self._conn = None
        self._serial = None
        self._list_ports = None
        self.reconnected = False

        if not dry_run:
            try:
                import serial  # type: ignore
                import serial.tools.list_ports  # type: ignore
            except ImportError as exc:
                raise SystemExit(
                    "pyserial belum terpasang. Jalankan: pip install -r aerobot/arm-firmware/bridge/requirements.txt"
                ) from exc
            self._serial = serial
            self._list_ports = serial.tools.list_ports

    def is_connected(self) -> bool:
        return not self.dry_run and self._conn is not None and self._conn.is_open

    def ensure_open(self) -> bool:
        if self.dry_run:
            return True
        if self._conn is not None and self._conn.is_open:
            return True

        target = self.port
        if target.lower() == "auto":
            target = detect_esp32_port(self._list_ports) or ""
            if not target:
                print("[warn] Port ESP32 belum terdeteksi (colok USB-C atau isi --port COMx).", flush=True)
                return False

        try:
            self._conn = self._serial.Serial(target, self.baud, timeout=0.2, write_timeout=1.0)
            # Beri waktu ESP32 selesai reset bila DTR memicu reset saat port dibuka
            time.sleep(1.5)
            self._drain_rx()
            self.reconnected = True
            print(f"[info] Serial terhubung ke {target} @ {self.baud} baud", flush=True)
            return True
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] Gagal membuka serial {target}: {exc}", flush=True)
            self._conn = None
            return False

    def _drain_rx(self) -> None:
        if self._conn is None or not self._conn.is_open:
            return
        try:
            waiting = getattr(self._conn, "in_waiting", 0)
            if waiting > 0:
                data = self._conn.read(waiting).decode("utf-8", errors="ignore")
                if self.verbose and data.strip():
                    for line in data.splitlines():
                        if line.strip():
                            print(f"[esp32] {line.strip()}", flush=True)
        except Exception:  # noqa: BLE001
            pass

    def send(self, cmd: str) -> bool:
        if self.dry_run:
            print(f"[dry-run] -> {cmd}", flush=True)
            return True
        if not self.ensure_open():
            return False
        try:
            self._drain_rx()
            self._conn.write((cmd + "\n").encode("ascii"))
            self._conn.flush()
            print(f"[arm] -> {cmd}", flush=True)
            if self.verbose:
                time.sleep(0.05)
                self._drain_rx()
            return True
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] Koneksi serial terputus ({exc}); akan menyambung ulang.", flush=True)
            self.close()
            return False

    def safe_shutdown(self) -> None:
        if self.is_connected():
            try:
                self._conn.write(b"SLEEP\n")
                self._conn.flush()
                print("[arm] -> SLEEP (shutdown aman)", flush=True)
                time.sleep(0.1)
            except Exception:  # noqa: BLE001
                pass
        self.close()

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:  # noqa: BLE001
                pass
            self._conn = None


def run_bridge(url: str, writer: SerialWriter, reconnect_delay: float = 2.0) -> None:
    last_cmd: Optional[str] = None
    print(f"[info] Mendengarkan event robot di {url}", flush=True)

    while True:
        try:
            req = urllib.request.Request(url, headers={"Accept": "text/event-stream"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                print("[info] Tersambung ke hub aerobot/display", flush=True)
                for raw in resp:
                    line = raw.decode("utf-8", errors="ignore")
                    event = parse_sse_data_line(line)
                    if not event:
                        continue
                    cmd = map_event_to_command(event)
                    if not cmd:
                        continue
                    if writer.reconnected:
                        last_cmd = None
                        writer.reconnected = False
                    if cmd == last_cmd:
                        continue
                    if writer.send(cmd):
                        if writer.reconnected:
                            writer.reconnected = False
                        last_cmd = cmd
                    else:
                        # Reset agar state terkini langsung disinkronkan saat serial terhubung lagi.
                        last_cmd = None
        except KeyboardInterrupt:
            print("\n[info] Bridge dihentikan.", flush=True)
            writer.safe_shutdown()
            return
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            print(f"[warn] Hub belum bisa dihubungi ({exc}); ulang dalam {reconnect_delay:.0f}s...", flush=True)
            last_cmd = None
            time.sleep(reconnect_delay)


def main() -> int:
    parser = argparse.ArgumentParser(description="Bridge status aerobot/display ke USB-C Serial ESP32 lengan.")
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:4210/events?display=arm",
        help="URL SSE aerobot/display (default: http://127.0.0.1:4210/events?display=arm)",
    )
    parser.add_argument(
        "--port",
        default="auto",
        help="Port serial ESP32, mis. COM5 atau /dev/ttyUSB0, atau 'auto' (default)",
    )
    parser.add_argument("--baud", type=int, default=115200, help="Baud rate serial (default: 115200)")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Uji pembacaan event tanpa membuka port serial ESP32",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Tampilkan respons balasan dari ESP32 di terminal",
    )
    args = parser.parse_args()

    writer = SerialWriter(args.port, args.baud, dry_run=args.dry_run, verbose=args.verbose)
    run_bridge(args.url, writer)
    return 0


if __name__ == "__main__":
    sys.exit(main())
