"""Latih konversi linear PM per node dari paired_pm25.csv; simpan konfigurasi kandidat."""
import argparse
import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from model import ROOT, number, timestamp
from run import dust_proxy


def fit_profile(rows, node_id, nominal):
    rows=[r for r in rows if r["node_id"]==node_id]
    if len(rows)<120:
        raise ValueError("Minimal 120 pasangan untuk node ini; kecukupan kondisi tetap perlu ditinjau")
    if any(str(r.get("simulation")).lower()!="false" for r in rows):
        raise ValueError("Fitting reading asli menolak data simulasi/tanpa label")
    refs={r["reference_id"] for r in rows}
    if len(refs)!=1 or not next(iter(refs)):
        raise ValueError("Gunakan satu reference_id per fitting node")
    rows=sorted(rows,key=lambda r:timestamp(r["timestamp_utc"]))
    times=[timestamp(r["timestamp_utc"]) for r in rows]
    if len(times)!=len(set(times)):
        raise ValueError("Timestamp node duplikat")
    for r in rows:
        v,y=number(r["dust_v"]),number(r["ref_pm25_ugm3"])
        if v is None or y is None or not 0<=v<=5 or y<0:
            raise ValueError("Tegangan/PM reference tidak valid")
        if abs(timestamp(r["timestamp_utc"])-timestamp(r["ref_timestamp_utc"]))>30:
            raise ValueError("Pasangan waktu melebihi 30 detik")
    x=np.array([float(r["dust_v"]) for r in rows])
    y=np.array([float(r["ref_pm25_ugm3"]) for r in rows])
    a,b=int(.6*len(rows)),int(.8*len(rows))
    if np.ptp(x[:a])<1e-6:
        raise ValueError("Tegangan train konstan; slope tidak dapat dipelajari")
    slope,intercept=np.linalg.lstsq(np.column_stack([x[:a],np.ones(a)]),y[:a],rcond=None)[0]
    def metric(pred,target):
        error=pred-target
        return {"mae":float(np.abs(error).mean()),"rmse":float(np.sqrt((error**2).mean()))}
    metrics={}
    passed=bool(slope>0)
    for name,part in [("validation",slice(a,b)),("test",slice(b,None))]:
        target=y[part]
        metrics[name]={"linear":metric(np.maximum(0,slope*x[part]+intercept),target),
                       "nominal":metric(np.array([dust_proxy(float(v),nominal) for v in x[part]]),target),
                       "train_mean":metric(np.full_like(target,y[:a].mean()),target)}
        passed &= all(metrics[name]["linear"][m]<metrics[name][baseline][m]
                      for m in ("mae","rmse") for baseline in ("nominal","train_mean"))
    return {"slope":float(slope),"intercept":float(intercept),"reference_id":next(iter(refs)),
            "simulation":False,"input_min_v":float(x[:a].min()),"input_max_v":float(x[:a].max()),
            "evaluation_passed":passed,"metrics":metrics,"split_counts":{"train":a,"validation":b-a,"test":len(rows)-b},
            "target":"paired reference PM2.5 ug/m3","validation_scope":"chronological held-out pairs; not regulatory certification"}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pairs",required=True)
    parser.add_argument("--node-id",required=True)
    parser.add_argument("--output")
    args=parser.parse_args()
    config=json.loads((ROOT/"models/pm25.json").read_text())
    with open(args.pairs,encoding="utf-8-sig",newline="") as stream:
        profile=fit_profile(list(csv.DictReader(stream)),args.node_id,config["nominal"])
    config["nodes"][args.node_id]=profile
    output=Path(args.output) if args.output else ROOT/"runs"/("pm25-"+datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))/"pm25.json"
    if output.resolve()==(ROOT/"models/pm25.json").resolve():
        parser.error("Simpan kandidat terpisah; jangan menimpa konfigurasi aktif")
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(config,indent=2))
    print(json.dumps(profile,indent=2))
    print("Konfigurasi kandidat:",output,"; konfigurasi aktif tetap.")


if __name__=="__main__":
    main()
