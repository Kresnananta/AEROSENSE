import hashlib
import hmac
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lora_receiver import parse_frame


class TestLoraReceiver(unittest.TestCase):
    def test_legacy_frame_without_key(self):
        body = "NODE_01,42,28.5,410,12,33.0,62.0\n"
        result = parse_frame(body.encode("ascii"), "NODE_01")
        self.assertIsNotNone(result)
        seq, metrics = result
        self.assertEqual(seq, 42)
        self.assertAlmostEqual(metrics["dust_ug_m3"], 33.0)

    def test_hmac_required_when_key_set(self):
        body = "NODE_01,7,27.0,400,5,20.0,55.0"
        self.assertIsNone(parse_frame((body + "\n").encode("ascii"), "NODE_01", lora_key="s3cr3t"))
        tag = hmac.new(b"s3cr3t", body.encode("ascii"), hashlib.sha256).hexdigest()[:16]
        ok = parse_frame((body + "#" + tag + "\n").encode("ascii"), "NODE_01", lora_key="s3cr3t")
        self.assertIsNotNone(ok)
        self.assertEqual(ok[0], 7)
        self.assertIsNone(
            parse_frame((body + "#0000000000000000\n").encode("ascii"), "NODE_01", lora_key="s3cr3t")
        )

    def test_rejects_wrong_node_and_out_of_bounds(self):
        self.assertIsNone(parse_frame(b"NODE_99,1,28,400,5,20,55\n", "NODE_01"))
        self.assertIsNone(parse_frame(b"NODE_01,1,999,99999,99999,99999,999\n", "NODE_01"))


if __name__ == "__main__":
    unittest.main()
