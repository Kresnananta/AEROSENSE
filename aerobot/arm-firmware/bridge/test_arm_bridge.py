import unittest

from arm_bridge import map_event_to_command, parse_sse_data_line


class TestArmBridge(unittest.TestCase):
    def test_map_display_actions(self):
        self.assertEqual(map_event_to_command({"action": "wake"}), "GREET")
        self.assertEqual(map_event_to_command({"action": "waking"}), "GREET")
        self.assertEqual(map_event_to_command({"action": "speak", "text": "Halo sangat panjang..."}), "SPEAK")
        self.assertEqual(map_event_to_command({"action": "speaking"}), "SPEAK")
        self.assertEqual(map_event_to_command({"action": "listening"}), "IDLE")
        self.assertEqual(map_event_to_command({"action": "thinking"}), "IDLE")
        self.assertEqual(map_event_to_command({"action": "stop"}), "IDLE")
        self.assertEqual(map_event_to_command({"action": "sleep"}), "SLEEP")
        self.assertEqual(map_event_to_command({"action": "sleeping"}), "SLEEP")
        self.assertIsNone(map_event_to_command({"action": "expression"}))

    def test_map_vision_events(self):
        self.assertEqual(map_event_to_command({"type": "person_greet", "track_id": 2}), "GREET")
        self.assertEqual(map_event_to_command({"type": "person_engaged"}), "IDLE")
        self.assertIsNone(map_event_to_command({"type": "unknown"}))

    def test_parse_sse_data_line(self):
        self.assertEqual(parse_sse_data_line('data: {"action":"speaking"}\n'), {"action": "speaking"})
        self.assertIsNone(parse_sse_data_line(": keepalive\n"))
        self.assertIsNone(parse_sse_data_line("data: not-json\n"))
        self.assertIsNone(parse_sse_data_line("event: ping\n"))


if __name__ == "__main__":
    unittest.main()
