"""Bentuk window sintetis dari sumber publik; simpan provenance setiap contoh."""

import argparse
import json
import hashlib
import sys
from pathlib import Path
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aerosense.common import CHANNELS, FLOORS, LIMITS, WINDOW, writejson

P = ROOT / "data/public"
SITES = {
    "train": [
        "medan",
        "palembang",
        "jakarta",
        "bandung",
        "denpasar",
        "palangkaraya",
        "makassar",
        "manado",
    ],
    "validation": ["ambon", "kupang"],
    "test": ["gresik", "jayapura"],
}
SGP_IDS = {"train": [0, 1], "validation": [2], "test": [3, 4]}


def clip_values(a):
    a = np.asarray(a).copy()
    for i, channel_name in enumerate(CHANNELS):
        a[:, i] = np.clip(a[:, i], *LIMITS[channel_name])
    return a


def weather_bias(clean):
    """Koefisien simulasi untuk stress test; belum hasil kalibrasi sensor fisik."""
    a = clean.copy()
    temperature_delta = clean[:, 3] - 25.0
    humidity_delta = clean[:, 4] - 50.0
    a[:, 0] += 0.0003 * temperature_delta + 0.0008 * humidity_delta
    a[:, 1] = (
        clean[:, 1] * (1 + 0.002 * temperature_delta + 0.004 * humidity_delta)
        + 0.4 * humidity_delta
    )
    a[:, 2] = (
        clean[:, 2] * (1 + 0.001 * temperature_delta + 0.002 * humidity_delta)
        + 0.5 * humidity_delta
    )
    return clip_values(a)


def inject(clean, rng):
    """Tambahkan noise/spike/dropout/stuck; clean proxy menjadi regression target."""
    a = weather_bias(clean)
    a += rng.normal(size=a.shape) * np.array([0.001, 1.0, 1.0, 0.03, 0.15])
    a = clip_values(a)
    labels = []
    kinds = []
    for channel_index, channel_name in enumerate(CHANNELS):
        spread = max(float(np.std(clean[:, channel_index])), FLOORS[channel_name])
        kind = str(
            rng.choice(["none", "spike", "dropout", "stuck"], p=[0.6, 0.18, 0.12, 0.1])
        )
        if kind == "spike":
            a[-1, channel_index] += rng.choice([-1, 1]) * rng.uniform(6, 35) * spread
        elif kind == "dropout":
            a[-int(rng.integers(1, 4)) :, channel_index] = np.nan
        elif kind == "stuck":
            if np.ptp(clean[-5:, channel_index]) < FLOORS[channel_name] * 0.25:
                kind = "spike"
                a[-1, channel_index] += rng.uniform(6, 35) * spread
            else:
                a[-5:, channel_index] = a[-6, channel_index]
        labels.append(int(kind != "none"))
        kinds.append(kind)
    return (a, np.array(labels, dtype="f4"), kinds)


def contiguous_windows(df, col="minute_start"):
    """Pilih window dengan jarak pembacaan tepat satu menit."""
    ends = []
    for end in range(WINDOW - 1, len(df)):
        if np.all(np.diff(df[col].iloc[end - WINDOW + 1 : end + 1]) == 60):
            ends.append(end)
    return np.asarray(ends)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--samples", type=int, default=30000)
    parser.add_argument("--seed", type=int, default=20261012)
    args = parser.parse_args()
    rng = np.random.default_rng(args.seed)
    out = ROOT / "data/gru"
    out.mkdir(parents=True, exist_ok=True)
    context = pd.read_csv(P / "indonesia_hourly_context.csv.gz")
    sites = {s: d.reset_index(drop=True) for s, d in context.groupby("site")}
    sgp = [pd.read_csv(f) for f in sorted(P.glob("*_dataset_*.csv"))]
    ends = [contiguous_windows(d) for d in sgp]
    sharp = pd.read_csv(P / "sharp_lab_280us.csv").dust_v.to_numpy()
    jakarta = pd.read_csv(P / "jakarta_airnow_pm25_hourly.csv").pm25_ugm3.to_numpy()
    peat = pd.read_csv(P / "kalimantan_pm25_daily.csv")
    peat = peat[peat.sensor_type == "outdoor"]
    uci = pd.read_csv(P / "additional/uci_occupancy.csv.gz")
    ntrain = int(args.samples * 0.7)
    nval = int(args.samples * 0.15)
    counts = {"train": ntrain, "validation": nval, "test": args.samples - ntrain - nval}
    provenance = []
    report = {
        "seed": args.seed,
        "split_counts": counts,
        "ratio": "70/15/15 generated examples with disjoint source groups",
        "window": WINDOW,
        "cadence_seconds": 60,
        "channels": CHANNELS,
        "target": "proxy before injected bias/noise/faults; not field ground truth",
        "assumptions": {
            "group_mix": "45% TUG joint gas/weather; 35% composite NASA weather+TUG gas; 20% composite UCI weather+TUG gas",
            "weather_bias": {
                "dust_additive_V": {
                    "temperature_delta_from_25C": 0.0003,
                    "RH_delta_from_50": 0.0008,
                },
                "tvoc_gain": {"temperature": 0.002, "RH": 0.004},
                "tvoc_RH_add_ppb": 0.4,
                "eco2_gain": {"temperature": 0.001, "RH": 0.002},
                "eco2_RH_add_ppm": 0.5,
            },
            "small_noise_std": [0.001, 1, 1, 0.03, 0.15],
            "fault_mix": [0.6, 0.18, 0.12, 0.1],
            "spike_scale": "6-35 x max(window std,floor)",
            "weather_bias_scope": "fixed synthetic coefficients, not calibrated SG/Sharp physics",
        },
        "unused_sources": {
            "Chen": "raw ticks not converted into TVOC/eCO2; not in this five-channel GRU",
            "BMKG": "true monthly CO2 is not an SGP30 target; not in this five-channel GRU",
        },
    }
    bounds = {"train": (0, 0.7), "validation": (0.7, 0.85), "test": (0.85, 1.0)}
    for split, count in counts.items():
        lo, hi = bounds[split]
        dust = sharp[int(lo * len(sharp)) : int(hi * len(sharp))]
        jpm = jakarta[int(lo * len(jakarta)) : int(hi * len(jakarta))]
        daylo, dayhi = (int(lo * 108), int(hi * 108))
        kpm = peat[peat.day_index.between(daylo, dayhi - 1)].pm25_ugm3.to_numpy()
        weather = uci[uci.split == split].reset_index(drop=True)
        clean_all = []
        observed_all = []
        flags = []
        faults = []
        groups = []
        for sample in range(count):
            gas_session_index = int(rng.choice(SGP_IDS[split]))
            end = int(rng.choice(ends[gas_session_index]))
            seg = sgp[gas_session_index].iloc[end - WINDOW + 1 : end + 1]
            clean = np.empty((WINDOW, 5))
            clean[:, 1:] = seg[
                ["tvoc_ppb", "eco2_ppm", "temperature_c", "humidity_rh"]
            ].to_numpy()
            group = str(
                rng.choice(
                    ["TUG_joint", "NASA_composite", "UCI_composite"],
                    p=[0.45, 0.35, 0.2],
                )
            )
            weather_source = "TUG_weather"
            weather_position = str(int(seg.minute_start.iloc[-1]))
            if group == "NASA_composite":
                site = str(rng.choice(SITES[split]))
                df = sites[site]
                pos = int(rng.integers(1, len(df)))
                minute = int(rng.integers(11, 60))
                fraction = np.arange(minute - WINDOW + 1, minute + 1) / 60
                for channel_index, channel_name in [
                    (3, "temperature_c"),
                    (4, "humidity_rh"),
                ]:
                    clean[:, channel_index] = df[channel_name].iloc[
                        pos - 1
                    ] + fraction * (
                        df[channel_name].iloc[pos] - df[channel_name].iloc[pos - 1]
                    )
                    clean[:, channel_index] += rng.normal(
                        0, 0.025 if channel_index == 3 else 0.12, WINDOW
                    )
                weather_source = "NASA_" + site
                weather_position = str(df.timestamp_utc.iloc[pos])
            elif group == "UCI_composite":
                pos = int(rng.integers(WINDOW - 1, len(weather)))
                w = weather.iloc[pos - WINDOW + 1 : pos + 1]
                clean[:, 3:] = w[["temperature_c", "humidity_rh"]].to_numpy()
                weather_source = "UCI_" + str(w.source_session.iloc[-1])
                weather_position = str(pos)
            dust_end_index = int(rng.integers(WINDOW - 1, len(dust)))
            clean[:, 0] = dust[dust_end_index - WINDOW + 1 : dust_end_index + 1]
            mode = int(rng.choice([0, 1, 2], p=[0.5, 0.3, 0.2]))
            if mode == 0:
                site = str(rng.choice(SITES[split]))
                pm = float(rng.choice(sites[site].pm25_model_ugm3))
                pm_source = "CAMS_" + site
            elif mode == 1:
                pm = float(rng.choice(jpm))
                pm_source = "Jakarta"
            else:
                pm = float(rng.choice(kpm))
                pm_source = "Kalimantan_outdoor"
            gain = 0.65 + 0.55 * np.clip(np.log1p(pm) / np.log(301), 0, 1.5)
            clean[:, 0] *= gain
            for channel_index, channel_name in enumerate(CHANNELS):
                spread = max(
                    float(np.std(clean[:, channel_index])), FLOORS[channel_name]
                )
                if rng.random() < 0.2:
                    start = int(rng.integers(5, WINDOW))
                    clean[start:, channel_index] += (
                        rng.choice([-1, 1]) * rng.uniform(2, 8) * spread
                    )
                if rng.random() < 0.08:
                    clean[-1, channel_index] += (
                        rng.choice([-1, 1]) * rng.uniform(2, 10) * spread
                    )
            clean = clip_values(clean)
            observed, label, kind = inject(clean, rng)
            clean_all.append(clean)
            observed_all.append(observed)
            flags.append(label)
            faults.append(kind)
            groups.append(group)
            provenance.append(
                {
                    "split": split,
                    "sample": sample,
                    "group": group,
                    "gas_session": gas_session_index,
                    "gas_end_utc_seconds": int(seg.minute_start.iloc[-1]),
                    "weather_source": weather_source,
                    "weather_position": weather_position,
                    "sharp_end_in_split": dust_end_index,
                    "PM_source": pm_source,
                    "PM_context": pm,
                    "faults": "|".join(kind),
                    "pairing": "same-session gas/weather only for TUG; Sharp and other combinations explicitly composite",
                }
            )
        np.savez_compressed(
            out / f"{split}.npz",
            clean=np.asarray(clean_all, dtype="f4"),
            observed=np.asarray(observed_all, dtype="f4"),
            flags=np.asarray(flags, dtype="f4"),
            faults=np.asarray(faults),
            group=np.asarray(groups),
        )
        print(split, count, flush=True)
    pd.DataFrame(provenance).to_csv(
        out / "provenance.csv.gz", index=False, compression="gzip"
    )
    used = list(sorted(P.glob("*_dataset_*.csv"))) + [
        P / "sharp_lab_280us.csv",
        P / "indonesia_hourly_context.csv.gz",
        P / "jakarta_airnow_pm25_hourly.csv",
        P / "kalimantan_pm25_daily.csv",
        P / "additional/uci_occupancy.csv.gz",
    ]
    report["input_sha256"] = {
        str(f.relative_to(ROOT)): hashlib.sha256(f.read_bytes()).hexdigest()
        for f in used
    }
    writejson(out / "generation.json", report)


if __name__ == "__main__":
    main()
