"""GRU dan preprocessing."""

import json

import math

from datetime import datetime, timezone

from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent

CHANNELS = ["dust_v", "tvoc_ppb", "eco2_ppm", "temperature_c", "humidity_rh"]

LIMITS = {
    "dust_v": (0, 5),
    "tvoc_ppb": (0, 60000),
    "eco2_ppm": (400, 60000),
    "temperature_c": (-40, 80),
    "humidity_rh": (0, 100),
}

FLOORS = {
    "dust_v": 0.015,
    "tvoc_ppb": 10.0,
    "eco2_ppm": 10.0,
    "temperature_c": 0.15,
    "humidity_rh": 0.75,
}

UNITS = dict(zip(CHANNELS, ["V", "ppb", "ppm-equivalent", "degC", "%RH"]))
UNITS["pm25_ugm3"] = "ug/m3"

WINDOW = 12

LOG_COLUMNS = [1, 2]

def number(x):
    if isinstance(x, (bool, np.bool_)):
        return None
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (ValueError, TypeError):
        return None

def timestamp(x):
    if isinstance(x, (bool, np.bool_)):
        raise ValueError("Timestamp must not be boolean")
    if isinstance(x, (int, float)):
        value = number(x)
        if value is None:
            raise ValueError("Timestamp must be finite")
        return value / 1000 if value > 1e11 else value
    dt = datetime.fromisoformat(str(x).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("Timestamp needs timezone")
    return dt.timestamp()

def safejson(x):
    if isinstance(x, dict):
        return {k: safejson(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [safejson(v) for v in x]
    if isinstance(x, np.ndarray):
        return safejson(x.tolist())
    if isinstance(x, np.generic):
        return safejson(x.item())
    if isinstance(x, float) and (not math.isfinite(x)):
        return None
    return x

def transform(values):
    """Gunakan log1p pada TVOC/eCO2 supaya rentang gas lebih mudah dipelajari."""
    x = np.asarray(values, dtype=np.float32).copy()
    for ci in LOG_COLUMNS:
        x[..., ci] = np.log1p(np.maximum(x[..., ci], 0))
    return x

def normalize(values, scaler):
    """Ubah lima kanal ke skala model menggunakan scaler hasil training."""
    return (transform(values) - np.asarray(scaler["minimum"])) / np.asarray(
        scaler["scale"]
    )

def inverse(values, scaler):
    """Kembalikan keluaran model ke satuan sensor, lalu batasi ke rentang valid."""
    a = np.asarray(values) * np.asarray(scaler["scale"]) + np.asarray(scaler["minimum"])
    for ci in LOG_COLUMNS:
        a[..., ci] = np.expm1(np.clip(a[..., ci], 0, 20))
    for ci, c in enumerate(CHANNELS):
        a[..., ci] = np.clip(a[..., ci], *LIMITS[c])
    return a

def diff_features(filled, diff):
    """Selisih antar-bacaan dalam satuan resolusi sensor, dikompres log bertanda ke sekitar -1..1.

    Nol persis berarti dua bacaan sama (tanda sensor macet); 1 berarti selisih ~100x resolusi."""
    d = np.zeros_like(filled)
    d[1:] = (filled[1:] - filled[:-1]) / np.asarray(diff["floors"])
    return np.clip(np.sign(d) * np.log1p(np.abs(d)) / diff["log_div"], -1.5, 1.5)

def prepare(window, scaler, diff=None):
    """Return features (12,15) atau (12,20), pembacaan terakhir terisi, dan missing mask.

    Nilai di luar batas menjadi NaN. Interpolasi memakai history yang tersedia;
    missing endpoint memakai nilai sebelumnya. MA tiga titik bersifat causal.
    Features: lima readings + lima moving averages + lima missing masks, ditambah lima
    selisih antar-bacaan bila model.json preprocessing.diff diisi (model v6)."""
    raw = np.asarray(window, dtype=float).copy()
    if raw.shape != (WINDOW, 5):
        raise ValueError("Expected 12 x 5 readings")
    for ci, c in enumerate(CHANNELS):
        lo, hi = LIMITS[c]
        raw[(raw[:, ci] < lo) | (raw[:, ci] > hi), ci] = np.nan
    missing = ~np.isfinite(raw)
    filled = raw.copy()
    for ci, c in enumerate(CHANNELS):
        good = np.flatnonzero(~missing[:, ci])
        if not len(good):
            raise ValueError("No history for " + c)
        filled[:, ci] = np.interp(np.arange(WINDOW), good, raw[good, ci])
    smooth = np.empty_like(filled)
    for i in range(WINDOW):
        smooth[i] = np.mean(filled[max(0, i - 2) : i + 1], axis=0)
    x = np.concatenate(
        [normalize(filled, scaler), normalize(smooth, scaler), missing.astype(float)],
        axis=1,
    )
    x = np.clip(x, -0.5, 1.5)
    if diff:
        x = np.concatenate([x, diff_features(filled, diff)], axis=1)
    return (x.astype(np.float32), filled[-1], missing[-1])

def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -60, 60)))

class NumpyGRU:

    def __init__(self, weights_path, hidden=48, residual=True):
        with np.load(weights_path, allow_pickle=False) as f:
            self.w = {k: f[k].astype(np.float32) for k in f.files}
        self.hidden = hidden
        self.residual = residual

    def predict(self, x):
        """Baca window 12 x 15; return estimasi normalized dan sigmoid fault scores."""
        a = np.asarray(x, dtype=np.float32)
        h = [np.zeros(self.hidden, np.float32) for _ in range(2)]
        for row in a:
            value = row
            for layer in range(2):
                input_gates = (
                    self.w[f"gru.weight_ih_l{layer}"] @ value
                    + self.w[f"gru.bias_ih_l{layer}"]
                )
                hidden_gates = (
                    self.w[f"gru.weight_hh_l{layer}"] @ h[layer]
                    + self.w[f"gru.bias_hh_l{layer}"]
                )
                input_reset, input_update, input_candidate = np.split(input_gates, 3)
                hidden_reset, hidden_update, hidden_candidate = np.split(
                    hidden_gates, 3
                )
                reset = sigmoid(input_reset + hidden_reset)
                update = sigmoid(input_update + hidden_update)
                candidate = np.tanh(input_candidate + reset * hidden_candidate)
                h[layer] = (1 - update) * candidate + update * h[layer]
                value = h[layer]
        estimate = self.w["regression.weight"] @ h[-1] + self.w["regression.bias"]
        if self.residual:
            estimate = estimate + a[-1, : len(estimate)]
        probability = sigmoid(self.w["fault.weight"] @ h[-1] + self.w["fault.bias"])
        return (estimate, probability)

