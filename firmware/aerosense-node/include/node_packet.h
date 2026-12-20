// Pure logic for the AEROSENSE node (no Arduino calls), so it is unit tested on a computer.
//  - LoRa packet: the SAME one-line JSON the Raspberry Pi gateway (run.py) already parses.
//  - 1-minute averaging accumulator for LoRa telemetry (reads per second -> 1 average packet per minute).
//  - Optical dust: Sharp Vo (volts) -> ug/m3, and the rules for when dust may be reported to WATERSENSE.
//  - Wi-Fi channel hopping helper for ESP-NOW delivery to WATERSENSE.
#pragma once
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

namespace node {

// A Sharp GP2Y1010AU0F Vo outside this window is a wiring/sensor fault.
// Such a value is never sent as dust over LoRa or ESP-NOW.
constexpr float VO_MIN_VALID = 0.10f;
constexpr float VO_MAX_VALID = 4.20f;   // dengan pembagi 10k+20k (x1.5), ADC 11dB (~3.1 V) setara hingga ~4.6 V
constexpr float DUST_MAX = 1000000.0f;  // WATERSENSE rejects anything above this
constexpr uint8_t MIN_SAMPLES = 3;      // moving average must hold this many good samples before ESP-NOW
constexpr uint32_t DUST_MAX_AGE_MS = 3000;
constexpr uint8_t MAX_WIFI_CHANNEL = 13;

inline bool voPlausible(float vo) { return isfinite(vo) && vo >= VO_MIN_VALID && vo <= VO_MAX_VALID; }

// Typical sensitivity 0.5 V per 0.1 mg/m3 (200 ug/m3 per volt) above the clean-air voltage.
inline float sharpDust(float vo, float zeroVolts, float ugPerVolt = 200.0f) {
  if (!voPlausible(vo)) return NAN;
  const float ug = (vo - zeroVolts) * ugPerVolt;
  return ug < 0 ? 0 : ug;
}

// May the dust value go to WATERSENSE? Only a real, fresh, plausible Sharp reading.
// Silence is the safe state: WATERSENSE stops a local session 12 s after the last reading.
inline bool dustMayBeSent(float dust, uint8_t samples, uint32_t ageMs) {
  return isfinite(dust) && dust >= 0 && dust <= DUST_MAX && samples >= MIN_SAMPLES &&
         ageMs <= DUST_MAX_AGE_MS;
}

// Wi-Fi channel choice for ESP-NOW to WATERSENSE (whose channel follows its Wi-Fi router).
// Unlocked: try channels 1..13 in turn. A delivered (ACKed) unicast locks the channel;
// after maxFails undelivered sends in a row it unlocks and searches again.
struct ChannelHop {
  uint8_t maxFails = 8;
  uint8_t channel = 1;
  uint8_t probe = 0;
  bool locked = false;
  uint8_t fails = 0;

  void startAt(uint8_t ch) {
    probe = (ch >= 1 && ch <= MAX_WIFI_CHANNEL) ? static_cast<uint8_t>(ch - 1) : 0;
    channel = (ch >= 1 && ch <= MAX_WIFI_CHANNEL) ? ch : 1;
  }

  uint8_t next() {
    if (locked) return channel;
    probe = probe >= MAX_WIFI_CHANNEL ? 1 : probe + 1;
    return channel = probe;
  }

  void result(bool delivered) {
    if (delivered) {
      locked = true;
      fails = 0;
    } else if (locked && ++fails >= maxFails) {
      locked = false;
      fails = 0;
    }
  }
};

// ,"key":value or ,"key":null, exactly as the gateway expects.
inline void appendField(char* buf, size_t size, size_t& len, const char* key, float value, int decimals, bool valid) {
  int n = valid ? snprintf(buf + len, size - len, ",\"%s\":%.*f", key, decimals, value)
                : snprintf(buf + len, size - len, ",\"%s\":null", key);
  if (n > 0 && len + n < size) len += n;
}

struct Fields {
  const char* node;
  const char* boot;
  uint32_t seq;
  uint64_t uptimeS;
  float dv;        bool dvOk;     // Sharp Vo in volts; null unless plausible
  float tvoc;      bool sgpOk;
  float eco2;
  float temp;      bool thOk;
  float humidity;
};

// Accumulates valid sensor readings across the 1-minute LoRa interval and produces their mean.
// Sensors with zero valid samples during the window are reported as null (never 0).
struct MinuteAccumulator {
  double dustVoSum = 0.0;
  uint16_t dustCount = 0;

  double tvocSum = 0.0;
  double eco2Sum = 0.0;
  uint16_t sgpCount = 0;

  double tempSum = 0.0;
  double humSum = 0.0;
  uint16_t dhtCount = 0;

  void addDustVo(float vo) {
    if (!voPlausible(vo)) return;
    dustVoSum += static_cast<double>(vo);
    ++dustCount;
  }

  void addSgp(uint16_t tvoc, uint16_t eco2) {
    tvocSum += static_cast<double>(tvoc);
    eco2Sum += static_cast<double>(eco2);
    ++sgpCount;
  }

  void addDht(float temp, float hum) {
    if (!isfinite(temp) || !isfinite(hum)) return;
    tempSum += static_cast<double>(temp);
    humSum += static_cast<double>(hum);
    ++dhtCount;
  }

  Fields toFields(const char* node, const char* boot, uint32_t seq, uint64_t uptimeS) const {
    const bool dvOk = dustCount > 0;
    const bool sgpOk = sgpCount > 0;
    const bool thOk = dhtCount > 0;
    return Fields{
      node,
      boot,
      seq,
      uptimeS,
      dvOk ? static_cast<float>(dustVoSum / dustCount) : NAN,
      dvOk,
      sgpOk ? static_cast<float>(tvocSum / sgpCount) : NAN,
      sgpOk,
      sgpOk ? static_cast<float>(eco2Sum / sgpCount) : NAN,
      thOk ? static_cast<float>(tempSum / dhtCount) : NAN,
      thOk,
      thOk ? static_cast<float>(humSum / dhtCount) : NAN,
    };
  }

  void reset() {
    dustVoSum = 0.0;
    dustCount = 0;
    tvocSum = 0.0;
    eco2Sum = 0.0;
    sgpCount = 0;
    tempSum = 0.0;
    humSum = 0.0;
    dhtCount = 0;
  }
};

// {"n":"node-01","b":"9f3a12c4","s":12,"u":3600,"dv":0.412,"voc":12,"e":415,"t":29.10,"rh":71.30}
inline size_t buildPacket(char* out, size_t size, const Fields& f) {
  size_t len = snprintf(out, size, "{\"n\":\"%s\",\"b\":\"%s\",\"s\":%lu,\"u\":%llu", f.node, f.boot,
                        static_cast<unsigned long>(f.seq), static_cast<unsigned long long>(f.uptimeS));
  if (len >= size) { out[0] = '\0'; return 0; }
  appendField(out, size, len, "dv", f.dv, 3, f.dvOk && voPlausible(f.dv));
  appendField(out, size, len, "voc", f.tvoc, 0, f.sgpOk);
  appendField(out, size, len, "e", f.eco2, 0, f.sgpOk);
  appendField(out, size, len, "t", f.temp, 2, f.thOk);
  appendField(out, size, len, "rh", f.humidity, 2, f.thOk);
  if (len + 1 < size) out[len++] = '}';
  out[len] = '\0';
  return len;
}

}  // namespace node
