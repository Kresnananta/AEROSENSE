"""Jalankan pipeline training dan simpan setiap run secara terpisah."""

import argparse
import subprocess
import sys
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aerosense.common import output_directory


def main():
    """Simpan run baru; --install mencadangkan model lama sebelum menggantinya."""
    p = argparse.ArgumentParser()
    p.add_argument("--rebuild", action="store_true")
    p.add_argument("--install", action="store_true")
    p.add_argument("--output")
    p.add_argument("--epochs", type=int, default=45)
    args = p.parse_args()
    out = output_directory(args.output, "gru-v4")

    def run(script, *extra):
        subprocess.run(
            [sys.executable, str(ROOT / script), *extra], cwd=ROOT, check=True
        )

    if args.rebuild or not (ROOT / "data/gru/train.npz").exists():
        run("training/build_sequences.py")
    run("training/train_gru.py", "--output", str(out), "--epochs", str(args.epochs))
    if args.install:
        destination = ROOT / "models/public-gru"
        destination.mkdir(parents=True, exist_ok=True)
        backup = out / "previous-deployed"
        backup.mkdir(exist_ok=True)
        for name in [
            "model.json",
            "weights.npz",
            "evaluation.json",
            "checkpoint.pt",
            "test_predictions.npz",
        ]:
            if (destination / name).exists():
                shutil.copy2(destination / name, backup / name)
            shutil.copy2(out / name, destination / name)
    print("Finished; model:", out / "model.json")
    print(
        'Replay: python run.py --model "'
        + str(out / "model.json")
        + '" --input examples/demo_node.jsonl'
    )


if __name__ == "__main__":
    main()
