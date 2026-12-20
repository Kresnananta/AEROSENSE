// Host unit test for include/node_packet.h (no ESP32 needed):
//   g++ -std=c++17 -Wall -Wextra -I include tools/node_packet_test.cpp -o npt && ./npt
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include "node_packet.h"

static void testDustRules() {
  assert(!node::voPlausible(0.05f));
  assert(node::voPlausible(0.10f));
  assert(node::voPlausible(2.50f));
  assert(node::voPlausible(4.20f));
  assert(!node::voPlausible(4.25f));
  assert(!node::voPlausible(NAN));

  assert(std::isnan(node::sharpDust(0.05f, 0.28f)));
  assert(node::sharpDust(0.20f, 0.28f) == 0.0f);
  assert(std::fabs(node::sharpDust(0.58f, 0.28f) - 60.0f) < 0.01f);

  assert(node::dustMayBeSent(25.0f, 3, 1000));
  assert(!node::dustMayBeSent(25.0f, 2, 1000));
  assert(!node::dustMayBeSent(25.0f, 5, 3001));
  assert(!node::dustMayBeSent(NAN, 5, 1000));
}

static void testChannelHop() {
  node::ChannelHop h;
  for (int i = 1; i <= 13; ++i) assert(h.next() == i);
  assert(h.next() == 1);
  h.result(true);
  for (int i = 0; i < 20; ++i) assert(h.next() == 1);  // locked
  for (int i = 0; i < h.maxFails - 1; ++i) h.result(false);
  assert(h.locked);
  h.result(false);
  assert(!h.locked);
  assert(h.next() == 2);

  node::ChannelHop p;
  p.startAt(6);
  assert(p.next() == 6);
  assert(p.next() == 7);
}

static void testMinuteAccumulatorAndPacket() {
  node::MinuteAccumulator acc;

  // Empty accumulator -> all sensor fields null
  char buf[160];
  auto emptyFields = acc.toFields("node-01", "abcd1234", 0, 5);
  node::buildPacket(buf, sizeof(buf), emptyFields);
  assert(std::strcmp(buf, "{\"n\":\"node-01\",\"b\":\"abcd1234\",\"s\":0,\"u\":5,\"dv\":null,\"voc\":null,\"e\":null,\"t\":null,\"rh\":null}") == 0);

  // Add 60 valid readings + invalid readings that must be ignored
  acc.addDustVo(0.02f);  // ignored (below VO_MIN_VALID)
  acc.addDustVo(5.00f);  // ignored (above VO_MAX_VALID)
  acc.addDustVo(NAN);    // ignored
  for (int i = 0; i < 60; ++i) {
    acc.addDustVo(0.30f + (i % 2 == 0 ? 0.10f : 0.30f));  // mean = 0.500
    acc.addSgp(10 + (i % 2) * 10, 400 + (i % 2) * 20);    // mean voc = 15, eco2 = 410
  }
  acc.addDht(NAN, 70.0f);  // ignored
  for (int i = 0; i < 24; ++i) {
    acc.addDht(28.0f + (i % 2) * 2.0f, 60.0f + (i % 2) * 10.0f);  // mean t = 29.0, rh = 65.0
  }

  assert(acc.dustCount == 60);
  assert(acc.sgpCount == 60);
  assert(acc.dhtCount == 24);

  auto fields = acc.toFields("node-01", "abcd1234", 12, 3600);
  node::buildPacket(buf, sizeof(buf), fields);
  assert(std::strcmp(buf, "{\"n\":\"node-01\",\"b\":\"abcd1234\",\"s\":12,\"u\":3600,\"dv\":0.500,\"voc\":15,\"e\":410,\"t\":29.00,\"rh\":65.00}") == 0);

  // After reset -> back to empty
  acc.reset();
  assert(acc.dustCount == 0 && acc.sgpCount == 0 && acc.dhtCount == 0);
  auto afterReset = acc.toFields("node-01", "abcd1234", 13, 3660);
  node::buildPacket(buf, sizeof(buf), afterReset);
  assert(std::strcmp(buf, "{\"n\":\"node-01\",\"b\":\"abcd1234\",\"s\":13,\"u\":3660,\"dv\":null,\"voc\":null,\"e\":null,\"t\":null,\"rh\":null}") == 0);
}

int main() {
  testDustRules();
  testChannelHop();
  testMinuteAccumulatorAndPacket();
  std::puts("node_packet: all tests passed");
  return 0;
}
