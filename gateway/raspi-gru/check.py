"""Cek perilaku inti dan parity dengan runtime sebelumnya. python check.py."""
import copy
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
import numpy as np
from model import ROOT, prepare
from run import Processor, Log, dust_proxy, serial_lines, clean_line
from spatial import distance_m, estimate
from drift import DriftMonitor


class Checks(unittest.TestCase):
    def setUp(self):
        self.packet={"node_id":"A1","ts":1700000000,"boot_id":"b1","seq":0,"uptime_s":3600,
                     "dust_v":1.2,"temperature_c":28,"humidity_rh":70,"tvoc_ppb":50,"eco2_ppm":500}

    def test_raw_and_firmware_retained(self):
        row=Processor().process({**self.packet,"pm25_ugm3":45})
        self.assertEqual(row["raw"]["dust_v"],1.2)
        self.assertEqual(row["firmware_pm25_ugm3"],45)
        self.assertAlmostEqual(row["particulate"]["value"],60)
        self.assertFalse(row["particulate"]["spatial_eligible"])
        p=Processor()
        profile={"simulation":False,"evaluation_passed":False,"slope":100,"intercept":-80,
                 "input_min_v":1,"input_max_v":1.5,"reference_id":"SOFTWARE_FIXTURE"}
        p.pm["nodes"]["A1"]=profile
        self.assertAlmostEqual(p.process(self.packet)["particulate"]["value"],60)
        profile["evaluation_passed"]=True
        calibrated=Processor()
        calibrated.pm["nodes"]["A1"]=profile
        fitted=calibrated.process(self.packet)["particulate"]
        self.assertAlmostEqual(fitted["value"],40)
        self.assertTrue(fitted["spatial_eligible"])

    def test_history_per_node_and_warmup(self):
        p=Processor()
        for i in range(12):
            row=p.process({**self.packet,"seq":i,"ts":self.packet["ts"]+60*i})
        self.assertIsNotNone(row["gru"]["temperature_c"])
        other=p.process({**self.packet,"node_id":"B2"})
        self.assertIsNone(other["gru"]["temperature_c"])

    def test_live_raw_never_replaced_by_synthetic_gru(self):
        p=Processor()
        for i in range(12):
            row=p.process({**self.packet,"ts":self.packet["ts"]+60*i,"temperature_c":79 if i==11 else 28})
        self.assertEqual(row["selected"]["temperature_c"],79)
        self.assertEqual(row["source"]["temperature_c"],"raw")
        self.assertIn("outside_training_scale",row["flags"])

    def test_duplicate_future_gap_and_invalid_input(self):
        p=Processor()
        p.process(self.packet)
        self.assertIn("future_duplicate_or_out_of_order",p.process(self.packet)["flags"])
        row=p.process({**self.packet,"ts":self.packet["ts"]+90})
        self.assertIn("history_reset_boot_gap_or_cadence",row["flags"])
        future=Processor().process(self.packet,received=self.packet["ts"]-10)
        self.assertIn("future_duplicate_or_out_of_order",future["flags"])
        skewed=Processor().process(self.packet,received=self.packet["ts"]-1)
        self.assertNotIn("future_duplicate_or_out_of_order",skewed["flags"])
        with self.assertRaises(ValueError): Processor().process({**self.packet,"simulation":"false"})
        with self.assertRaises(ValueError): Processor().process({**self.packet,"node_id":True})

    def test_lost_packets_fill_window_instead_of_reset(self):
        p=Processor()
        sent=[i for i in range(14) if i not in (4,9)]
        for i in sent:
            row=p.process({**self.packet,"seq":i,"ts":self.packet["ts"]+60*i})
            self.assertNotIn("history_reset_boot_gap_or_cadence",row["flags"])
            if i in (5,10):
                self.assertIn("packet_gap_filled",row["flags"])
                self.assertEqual(row["missed_packets"],1)
        self.assertIsNotNone(row["gru"]["temperature_c"])
        self.assertLess(abs(row["gru"]["temperature_c"]-28),0.5)
        row=p.process({**self.packet,"seq":30,"ts":self.packet["ts"]+60*(13+5)})
        self.assertIn("history_reset_boot_gap_or_cadence",row["flags"])
        self.assertEqual(row["history_samples"],1)

    def test_disabled_dust_sensor_keeps_gru_for_other_channels(self):
        p=Processor()
        firmware={"n":"A01","b":"9f3a12c4","u":3600,"dv":None,"voc":12,"e":410,"t":29.1,"rh":71.2}
        for i in range(12):
            row=p.process({**firmware,"s":i,"ts":self.packet["ts"]+60*i})
        self.assertEqual(row["node_id"],"A01")
        self.assertEqual(row["gru_placeholder"],["dust_v"])
        self.assertIsNone(row["raw"]["dust_v"])
        self.assertIsNone(row["gru"]["dust_v"])
        self.assertIsNone(row["quality"]["dust_v"]["fault_score"])
        self.assertEqual(row["quality"]["dust_v"]["flag"],"invalid_or_missing")
        self.assertLess(abs(row["gru"]["temperature_c"]-29.1),0.3)
        self.assertNotIn("insufficient_channel_history",row["flags"])
        self.assertIsNone(row["particulate"]["value"])
        seen=[]
        p.gru.predict=lambda x:(seen.append(x.copy()),(np.zeros(5),np.zeros(5)))[1]
        p.meta["preprocessing"]={"placeholder_mask":True}
        p.process({**firmware,"s":12,"ts":self.packet["ts"]+60*12})
        self.assertTrue((seen[-1][:,10]==1).all())
        self.assertFalse(seen[-1][:,13].any())

    def test_startup_missing_and_no_future_interpolation(self):
        p=Processor()
        row=p.process({**self.packet,"uptime_s":30})
        self.assertIsNone(row["selected"]["tvoc_ppb"])
        a=np.tile([.3,50,500,28,70],(12,1)).astype(float)
        a[-1,3]=np.nan
        _,filled,missing=prepare(a,p.meta["scaler"])
        self.assertEqual(filled[3],28)
        self.assertTrue(missing[3])
        a[:,3]=np.nan
        with self.assertRaises(ValueError): prepare(a,p.meta["scaler"])

    def test_diff_features_for_v6_models(self):
        p=Processor()
        a=np.tile([1.0,50,500,28,70],(12,1)).astype(float)
        a[:,3]=28+0.1*np.arange(12)
        a[-4:,3]=a[-5,3]
        diff={"floors":[0.015,10,10,0.15,0.75],"log_div":float(np.log1p(100))}
        x,_,_=prepare(a,p.meta["scaler"],diff)
        self.assertEqual(x.shape,(12,20))
        self.assertTrue((x[-4:,18]==0).all())
        self.assertAlmostEqual(float(x[5,18]),float(np.log1p(0.1/0.15)/np.log1p(100)),places=5)
        self.assertEqual(prepare(a,p.meta["scaler"])[0].shape,(12,15))

    def test_idw_weights_and_guards(self):
        cfg=json.loads((ROOT/"settings.json").read_text())
        targets=json.loads((ROOT/"examples/target_demo.json").read_text())["frames"][0]
        rows=targets["clean"]
        from model import timestamp
        now=timestamp(targets["as_of_utc"])
        result=estimate(cfg["user"],cfg["nodes"],rows,now,cfg["spatial"],"raw")
        item=result["channels"]["temperature_c"]
        self.assertAlmostEqual(sum(v["weight"] for v in item["contributors"]),1)
        self.assertGreaterEqual(item["value"],item["nearby_min"])
        self.assertLessEqual(item["value"],item["nearby_max"])
        self.assertFalse(result["publish_allowed"])
        live=copy.deepcopy(rows)
        for row in live: row["simulation"]=False
        self.assertIsNone(estimate(cfg["user"],cfg["nodes"],live,now,cfg["spatial"],"raw")["channels"]["temperature_c"]["value"])
        self.assertEqual(distance_m({"latitude":0,"longitude":0},{"latitude":0,"longitude":0}),0)
        with self.assertRaises(ValueError): distance_m({"latitude":91,"longitude":0},cfg["user"])
        stale=estimate(cfg["user"],cfg["nodes"],rows,now+1000,cfg["spatial"],"raw")
        self.assertIsNone(stale["channels"]["temperature_c"]["value"])
        altered=copy.deepcopy(cfg)
        for node in altered["nodes"]: node["comparison_groups"]={}
        self.assertIsNone(estimate(altered["user"],altered["nodes"],rows,now,cfg["spatial"],"raw")["channels"]["temperature_c"]["value"])

    def test_logs_preserve_raw_in_separate_file(self):
        with tempfile.TemporaryDirectory() as directory:
            log=Log(directory)
            log.append("raw",self.packet)
            log.append("processed",Processor().process(self.packet))
            self.assertEqual(json.loads((log.path/"raw.jsonl").read_text()),self.packet)
            self.assertTrue((log.path/"manifest.json").exists())


    def test_any_node_count_and_offline_support(self):
        cfg=json.loads((ROOT/"settings.demo-3.json").read_text())
        frame=json.loads((ROOT/"examples/target_demo.json").read_text())["frames"][0]
        rows=[r for r in frame["clean"] if r["node_id"] in {n["node_id"] for n in cfg["nodes"]}]
        from model import timestamp
        now=timestamp(frame["as_of_utc"])
        for count,status in [(0,"no_data"),(1,"nearest_only"),(2,"limited_two_nodes"),(3,"spatial_estimate")]:
            item=estimate(cfg["user"],cfg["nodes"],rows[:count],now,cfg["spatial"],"raw")["channels"]["temperature_c"]
            self.assertEqual(item["status"],status)
            self.assertEqual(len(item["contributors"]),count)
        p=Processor()
        for i in range(17):
            p.process({**self.packet,"node_id":f"N{i}"})
        self.assertEqual(len(p.states),17)
        stale=copy.deepcopy(rows)
        stale[1]["timestamp_utc"]=now-1000
        item=estimate(cfg["user"],cfg["nodes"],stale,now,cfg["spatial"],"raw")["channels"]["temperature_c"]
        self.assertEqual(item["status"],"limited_two_nodes")
        self.assertIn("stale_or_outside_radius",[v["reason"] for v in item["excluded"]])

    def test_reference_pairs_keep_raw_and_exclude_simulation(self):
        from training.prepare_pairs import pair_rows
        p=Processor()
        row=p.process(self.packet)
        ref={"timestamp_utc":row["timestamp_utc"],"node_id":"A1","reference_id":"LAB-TEST",
             "pm25_ugm3":25,"simulation":False}
        pairs=pair_rows([row,row,{**row,"simulation":True}],[ref],30)
        self.assertEqual(len(pairs),1)
        self.assertEqual(pairs[0]["dust_v"],self.packet["dust_v"])
        self.assertEqual(pairs[0]["ref_pm25_ugm3"],25)
        self.assertEqual(pair_rows([row],[{**ref,"timestamp_utc":self.packet["ts"]+31}],30),[])
        self.assertEqual(pair_rows([row],[{**ref,"simulation":True}],30),[])

    def test_manifest_records_actual_registry(self):
        cfg=json.loads((ROOT/"settings.demo-3.json").read_text())
        with tempfile.TemporaryDirectory() as directory:
            log=Log(directory,cfg)
            manifest=json.loads((log.path/"manifest.json").read_text())
            self.assertEqual(len(manifest["configuration"]["settings.json"]["nodes"]),3)
            self.assertEqual(manifest["schema_version"],2)



    def test_log_rolls_over_daily_and_serial_reconnects(self):
        with tempfile.TemporaryDirectory() as directory:
            log=Log(directory,daily=True)
            first=log.path
            log.day=log.day.replace(year=log.day.year-1)
            log.append("raw",self.packet)
            self.assertNotEqual(log.path,first)
            self.assertTrue((log.path/"manifest.json").exists())
            self.assertTrue((log.path/"raw.jsonl").exists())
            class Port:
                def __enter__(self): return self
                def __exit__(self,*exc): return False
                def reset_input_buffer(self): pass
                def readline(self): return b'{"node_id":"A1"}\n'
            attempts=iter([OSError("no device"),OSError("no device"),Port()])
            def open_port():
                item=next(attempts)
                if isinstance(item,Exception): raise item
                return item
            waits=[]
            lines=serial_lines(open_port,log,sleep=waits.append)
            self.assertEqual(next(lines),b'{"node_id":"A1"}\n')
            lines.close()
            self.assertEqual(waits,[1,2])
            events=[json.loads(v)["event"] for v in (log.path/"events.jsonl").read_text().splitlines()]
            self.assertEqual(events,["serial_unavailable","serial_unavailable","serial_reconnected"])

    def test_uart_junk_before_packet_is_dropped(self):
        packet='{"n":"A01","b":"02ff847c","s":49,"u":2950,"dv":null,"t":26.8}'
        self.assertEqual(clean_line("\x00"*300+"{"*34+packet+"\n"),(packet+"\n",334))
        self.assertEqual(clean_line(packet),(packet,0))
        self.assertEqual(clean_line("\x00\x00\r\n")[0].strip(),"")
        self.assertEqual(json.loads(clean_line("\x00{{"+packet)[0])["s"],49)

    def test_e220_rssi_byte_is_not_a_packet(self):
        from run import is_rssi_byte
        self.assertTrue(is_rssi_byte(b"\xa5"))
        self.assertFalse(is_rssi_byte(b'{"n":"node-01"}\r\n'))
        self.assertFalse(is_rssi_byte("x"))

    def test_upload_payload_matches_supabase_schema(self):
        from uploader import gru_summary, to_ingest, to_event
        p=Processor()
        firmware={"n":"node-01","b":"02ff847c","u":3600,"dv":None,"voc":58,"e":400,"t":26.8,"rh":74.1}
        for i in range(12):
            packet={**firmware,"s":i,"ts":self.packet["ts"]+60*i}
            row=p.process(packet)
        thresholds={c:p.policy[c]["threshold"] for c in p.policy}
        gru=gru_summary(row,p.meta,thresholds,"abc")
        payload=to_ingest(row,packet,json.dumps(packet),"gateway-01",gru)
        self.assertEqual(payload["metrics"],{"tvoc_ppb":58,"eco2_ppm":400,"temperature_c":26.8,"humidity_pct":74.1})
        self.assertEqual((payload["node_id"],payload["boot_id"],payload["sequence"]),("node-01","02ff847c",11))
        self.assertEqual(payload["raw_payload"],packet)
        self.assertIsNone(payload["raw_metrics"]["dust_v"])
        self.assertFalse(payload["quality"]["invalid"])
        self.assertEqual(payload["quality"]["channels"]["humidity_pct"]["flag"],"unflagged")
        self.assertEqual((gru["horizon_seconds"],gru["model_version"],gru["task"]),(0,p.meta["model_id"],"fault_detection"))
        self.assertNotIn("dust_v",gru["estimates"])
        self.assertEqual(set(gru["fault_scores"]),{"tvoc_ppb","eco2_ppm","temperature_c","humidity_pct"})
        self.assertEqual(payload["processing"]["gateway_id"],"gateway-01")
        json.dumps(payload,allow_nan=False)
        self.assertIsNone(gru_summary(Processor().process(packet),p.meta,thresholds,"abc"))

        # With valid dust_v, dust_v is included in gru_summary for Supabase
        p_dust=Processor()
        for i in range(12):
            row_dust=p_dust.process({**self.packet,"s":i,"ts":self.packet["ts"]+60*i})
        gru_dust=gru_summary(row_dust,{**p_dust.meta},{c:p_dust.policy[c]["threshold"] for c in p_dust.policy},"abc")
        self.assertIn("dust_v",gru_dust["estimates"])
        self.assertIn("dust_v",gru_dust["fault_scores"])

        # During SGP30 startup (<1200s), tvoc_ppb/eco2_ppm must have null score & estimate and stay out of gru_summary
        p_warm=Processor()
        for i in range(12):
            row_warm=p_warm.process({**self.packet,"uptime_s":300+60*i,"s":i,"ts":self.packet["ts"]+60*i})
        self.assertEqual(row_warm["quality"]["tvoc_ppb"]["flag"],"startup")
        self.assertIsNone(row_warm["quality"]["tvoc_ppb"]["fault_score"])
        self.assertIsNone(row_warm["quality"]["eco2_ppm"]["fault_score"])
        gru_warm=gru_summary(row_warm,p_warm.meta,{c:p_warm.policy[c]["threshold"] for c in p_warm.policy},"abc")
        self.assertNotIn("tvoc_ppb",gru_warm["fault_scores"])
        self.assertNotIn("eco2_ppm",gru_warm["fault_scores"])
        event={"event":"drift_suspected","node_id":"node-01","channel":"humidity_rh","timestamp_utc":"2026-10-28T00:00:00+00:00","deviation":5.1}
        mapped=to_event(event)
        self.assertEqual((mapped["channel"],mapped["detail"]),("humidity_pct",{"deviation":5.1}))
        self.assertEqual(mapped["dedupe_key"],to_event(dict(reversed(event.items())))["dedupe_key"])

    def test_pm25_estimate_mode_uploads_marked_estimate(self):
        from uploader import to_ingest
        packet={"n":"node-01","b":"b1","s":0,"ts":self.packet["ts"],"u":3600,"dv":0.469,"voc":8,"e":405,"t":23.5,"rh":55}
        p=Processor()
        p.pm["mode"]="estimate"
        p.pm["nominal_nodes"]={"node-01":{"zero_dust_v":0.45}}
        row=p.process(packet)
        self.assertAlmostEqual(row["particulate"]["value"],3.8)
        payload=to_ingest(row,packet,json.dumps(packet),"gateway-01",None)
        self.assertAlmostEqual(payload["metrics"]["pm25_ug_m3"],3.8)
        self.assertEqual(payload["quality"]["pm25"]["calibrated"],False)
        self.assertEqual(payload["quality"]["pm25"]["source"],"sharp_nominal_proxy")
        self.assertEqual(payload["raw_metrics"]["dust_v"],0.469)
        other=p.process({**self.packet,"node_id":"A9"})          # tanpa nominal_nodes: zero datasheet 0,9 V
        self.assertAlmostEqual(other["particulate"]["value"],60)
        p.pm["mode"]="calibrated"
        payload=to_ingest(p.process({**packet,"s":1,"ts":packet["ts"]+60}),packet,"{}","gateway-01",None)
        self.assertNotIn("pm25_ug_m3",payload["metrics"])
        self.assertFalse(payload["quality"]["pm25"]["sent"])
        p.pm["nodes"]["node-01"]={"simulation":False,"evaluation_passed":True,"slope":100,"intercept":-20,
                                  "input_min_v":0.3,"input_max_v":1.5,"reference_id":"REF"}
        payload=to_ingest(p.process({**packet,"s":2,"ts":packet["ts"]+120}),packet,"{}","gateway-01",None)
        self.assertAlmostEqual(payload["metrics"]["pm25_ug_m3"],26.9)
        self.assertTrue(payload["quality"]["pm25"]["calibrated"])
        null=to_ingest(p.process({**packet,"s":3,"ts":packet["ts"]+180,"dv":None}),packet,"{}","gateway-01",None)
        self.assertNotIn("pm25_ug_m3",null["metrics"])

    def test_outbox_retries_and_dead_letters(self):
        import urllib.error
        from uploader import Outbox, send_batch
        with tempfile.TemporaryDirectory() as directory:
            with Outbox(Path(directory)/"outbox.sqlite") as outbox:
                for i in range(3): outbox.put("reading",{"node_id":"node-01","sequence":i})
                outbox.put("event",{"event":"drift_suspected"})
                def offline(url,token,body): raise urllib.error.URLError("Temporary failure in name resolution")
                with self.assertRaises(urllib.error.URLError): send_batch(outbox,"u","t","gateway-01",offline)
                self.assertEqual(outbox.stats()["pending"],4)
                self.assertEqual(outbox.pending(),[])
                seen=[]
                def server(url,token,body):
                    seen.append(body)
                    return {"readings":[{"ok":True,"reading_id":"r0"},{"ok":False,"permanent":True,"error":"P0002"},
                                        {"ok":False,"error":"timeout"}],"events":[{"ok":True}]}
                self.assertEqual(send_batch(outbox,"u","t","gateway-01",server,),0)
                outbox.db.execute("update outbox set next_try = 0")
                self.assertEqual(send_batch(outbox,"u","t","gateway-01",server),4)
                self.assertEqual([r["sequence"] for r in seen[0]["readings"]],[0,1,2])
                self.assertEqual(seen[0]["gateway_id"],"gateway-01")
                stats=outbox.stats()
                self.assertEqual((stats["pending"],stats["dead"],stats["sent_7d"]),(1,1,2))
                self.assertEqual(outbox.pending(),[])

    def test_monitor_tails_growing_log_and_counts_loss(self):
        from monitor import Tail, lost_pct
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/"received.jsonl"
            tail=Tail(path)
            self.assertEqual(tail.lines(),[])
            path.write_text('{"payload":"\x00{","junk_chars_dropped":3}\n{"payload":"partial')
            self.assertEqual([r["junk_chars_dropped"] for r in tail.lines()],[3])
            with path.open("a") as stream: stream.write('"}\n')
            self.assertEqual(tail.lines(),[{"payload":"partial"}])
        self.assertAlmostEqual(lost_pct([("b",0),("b",1),("b",3),("c",0),("c",1)]),100/6)
        self.assertEqual(lost_pct([("b",None)]),0.0)

    def test_drift_detects_offset_node_and_spatial_excludes_it(self):
        from datetime import datetime, timezone
        nodes=[{"node_id":n,"site_group":"g","enabled":True,"latitude":-7.28,"longitude":112.79+0.003*k,
                "comparison_groups":{"temperature_c":"t","humidity_rh":"h"}} for k,n in enumerate(["A","B","C"])]
        cfg={"baseline_per_hour":30,"ewma_samples":30,"persist_samples":10}
        rng=np.random.default_rng(0)
        with tempfile.TemporaryDirectory() as directory:
            monitor=DriftMonitor(nodes,cfg,Path(directory)/"drift.json")
            latest={}; alarms=set(); events=[]
            for k in range(3*1440):
                daily=np.sin(2*np.pi*k/1440)
                for i,n in enumerate(["A","B","C"]):
                    T=29+3*(1+0.3*i)*daily+0.5*i+0.1*rng.standard_normal()
                    if n=="B" and k>=2*1440: T+=2
                    row={"node_id":n,"timestamp_utc":datetime.fromtimestamp(1.7e9+60*k+i,timezone.utc).isoformat(),
                         "simulation":True,"raw":{"temperature_c":T,"humidity_rh":70.0},"quality":{}}
                    latest[n]=row
                    row["drift"],new=monitor.update(row,latest)
                    events+=new
                    if 0<k<23*60: self.assertEqual(row["drift"]["temperature_c"]["status"],"learning_baseline")
                    if row["drift"]["temperature_c"]["status"]=="drift_suspected": alarms.add((n,k>=2*1440))
            self.assertEqual(alarms,{("B",True)})
            self.assertEqual([(e["event"],e["node_id"]) for e in events],[("drift_suspected","B")])
            self.assertAlmostEqual(latest["B"]["drift"]["temperature_c"]["suggested_offset"],2,delta=0.3)
            stale={**latest["B"],"timestamp_utc":datetime.fromtimestamp(1.7e9+60*3*1440+1,timezone.utc).isoformat()}
            held,_=monitor.update(stale,{"B":stale})
            self.assertEqual(held["temperature_c"]["status"],"drift_suspected")
            self.assertFalse(held["temperature_c"]["evaluated"])
            user={"latitude":-7.28,"longitude":112.793,"site_group":"g","comparison_groups":{"temperature_c":"t"}}
            item=estimate(user,nodes,latest.values(),1.7e9+60*3*1440,{"max_nodes":3},"raw")["channels"]["temperature_c"]
            self.assertEqual({v["node_id"] for v in item["contributors"]},{"A","C"})
            self.assertIn({"node_id":"B","reason":"drift_suspected"},item["excluded"])
            monitor.save()
            restored=DriftMonitor(nodes,cfg,Path(directory)/"drift.json")
            self.assertEqual(restored.alarms(),["B|temperature_c|t|sim"])
            restored.reset("B")
            self.assertEqual(restored.alarms(),[])
            self.assertFalse(any("B" in k.split("|")[:2] for k in restored.state["pairs"]))
            self.assertTrue(restored.state["pairs"])
        with self.assertRaises(ValueError): DriftMonitor(nodes,{"min_nodes":2})

    def test_pm_fitting_is_chronological_and_rejects_simulation(self):
        from training.fit_pm25 import fit_profile
        nominal=json.loads((ROOT/"models/pm25.json").read_text())["nominal"]
        rows=[{"node_id":"T1","timestamp_utc":1700000000+60*i,"ref_timestamp_utc":1700000000+60*i,
               "dust_v":1+(i%24)*.01,"ref_pm25_ugm3":20+100*(i%24)*.01,
               "reference_id":"SOFTWARE_FIXTURE","simulation":False} for i in range(120)]
        profile=fit_profile(rows,"T1",nominal)
        self.assertAlmostEqual(profile["slope"],100)
        self.assertAlmostEqual(profile["intercept"],-80)
        self.assertEqual(profile["split_counts"],{"train":72,"validation":24,"test":24})
        self.assertTrue(profile["evaluation_passed"])
        with self.assertRaises(ValueError):fit_profile([{**r,"simulation":True} for r in rows],"T1",nominal)

    def test_eco2_floor_guard_and_empty_pm_rows_and_drift_state_recovery(self):
        from training.prepare_pairs import pair_rows
        # Flat eCO2 == 400 clean-air floor must not be flagged suspect; a real spike still is
        p=Processor()
        for i in range(12):
            row=p.process({**self.packet,"eco2_ppm":400,"s":i,"ts":self.packet["ts"]+60*i})
        self.assertEqual(row["quality"]["eco2_ppm"]["flag"],"unflagged")
        spike=p.process({**self.packet,"eco2_ppm":5000,"s":12,"ts":self.packet["ts"]+60*12})
        self.assertEqual(spike["quality"]["eco2_ppm"]["flag"],"suspect")

        # pair_rows skips temp-only rows with empty pm25_ugm3
        row_p=Processor().process(self.packet)
        refs=[{"timestamp_utc":row_p["timestamp_utc"],"node_id":"A1","reference_id":"HT","pm25_ugm3":"","simulation":"false"},
              {"timestamp_utc":row_p["timestamp_utc"],"node_id":"A1","reference_id":"HT","pm25_ugm3":"15","simulation":"false"}]
        self.assertEqual(len(pair_rows([row_p],refs,30)),1)

        # DriftMonitor recovers from corrupted state file and resets under/over counters properly
        nodes=[{"node_id":n,"site_group":"g","enabled":True,"comparison_groups":{"temperature_c":"t"}} for n in ("A","B","C")]
        with tempfile.TemporaryDirectory() as directory:
            bad_state=Path(directory)/"drift.json"
            bad_state.write_text("{corrupt json")
            mon=DriftMonitor(nodes,{"baseline_per_hour":1,"ewma_samples":1,"persist_samples":2},bad_state)
            self.assertEqual(mon.state,{"pairs":{},"nodes":{}})
            # Drive baseline (24 hours * 1 sample for all pairs) then flip direction / neutral
            from datetime import datetime, timezone
            latest={}
            for h in range(24):
                ts_val=datetime.fromtimestamp(1.7e9+3600*h,timezone.utc).isoformat()
                for n in ("A","B","C"):
                    latest[n]={"node_id":n,"timestamp_utc":ts_val,"simulation":True,"raw":{"temperature_c":25.0},"quality":{}}
                for n in ("A","B","C"):
                    mon.update(latest[n],latest)
            # Step 1: B goes +2 (above) -> over=1, dir=1; Step 2: B goes -2 (below) -> dir flips to -1, over resets to 1
            for step, val in enumerate((27.0, 23.0)):
                ts_val=datetime.fromtimestamp(1.7e9+3600*24+60*step,timezone.utc).isoformat()
                for n, t in (("A",25.0),("C",25.0),("B",val)):
                    latest[n]={"node_id":n,"timestamp_utc":ts_val,"simulation":True,"raw":{"temperature_c":t},"quality":{}}
                mon.update(latest["B"],latest)
            tk="B|temperature_c|t|sim"
            self.assertEqual((mon.state["nodes"][tk]["over"],mon.state["nodes"][tk]["dir"]),(1,-1))
            self.assertFalse(mon.state["nodes"][tk]["alarm"])
            # Calm step -> under=1, then neutral step (between 0.5*tol and 1.0*tol, i.e. 0.4 C) -> under resets to 0
            for step, val in enumerate((25.0, 25.4), start=2):
                ts_val=datetime.fromtimestamp(1.7e9+3600*24+60*step,timezone.utc).isoformat()
                for n, t in (("A",25.0),("C",25.0),("B",val)):
                    latest[n]={"node_id":n,"timestamp_utc":ts_val,"simulation":True,"raw":{"temperature_c":t},"quality":{}}
                mon.update(latest["B"],latest)
            self.assertEqual((mon.state["nodes"][tk]["over"],mon.state["nodes"][tk]["under"]),(0,0))


if __name__=="__main__":
    unittest.main(verbosity=2)
