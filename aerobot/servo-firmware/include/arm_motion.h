#pragma once
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

namespace aerobotArm {

constexpr float kPi = 3.14159265358979323846f;

enum class ArmMode : uint8_t {
  Sleep,
  Idle,
  Greet,
  Speak,
  Manual,
};

struct Config {
  float restDeg = 10.0f;
  float idleDeg = 20.0f;
  float greetMinDeg = 55.0f;
  float greetMaxDeg = 115.0f;
  float speakMinDeg = 30.0f;
  float speakMaxDeg = 70.0f;
  float maxSpeedDps = 120.0f;
  uint8_t greetCycles = 3;
  uint32_t greetPeriodMs = 900;
  uint32_t speakPeriodMs = 1400;
  uint32_t speakTimeoutMs = 150000;
  bool leftInvert = false;
  bool rightInvert = true;
  float leftOffsetDeg = 0.0f;
  float rightOffsetDeg = 0.0f;
  bool relaxOnSleep = true;
  uint16_t minUs = 500;
  uint16_t maxUs = 2500;
};

struct Command {
  enum class Kind : uint8_t {
    None,
    Sleep,
    Idle,
    Greet,
    Speak,
    Stop,
    SetAngles,
    Center,
    SetOffset,
    SetOffsetLeft,
    SetOffsetRight,
    SaveCal,
    ResetCal,
    Status,
    Help,
  };
  Kind kind = Kind::None;
  float leftDeg = 0.0f;
  float rightDeg = 0.0f;
};

inline float clampf(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

inline uint16_t angleToPulseUs(float deg, bool invert, uint16_t minUs, uint16_t maxUs,
                               float offsetDeg = 0.0f) {
  float clamped = clampf(deg + offsetDeg, 0.0f, 180.0f);
  if (invert) clamped = 180.0f - clamped;
  float ratio = clamped / 180.0f;
  return static_cast<uint16_t>(minUs + ratio * static_cast<float>(maxUs - minUs) + 0.5f);
}

inline const char* modeName(ArmMode mode) {
  switch (mode) {
    case ArmMode::Sleep: return "SLEEP";
    case ArmMode::Idle: return "IDLE";
    case ArmMode::Greet: return "GREET";
    case ArmMode::Speak: return "SPEAK";
    case ArmMode::Manual: return "MANUAL";
  }
  return "UNKNOWN";
}

inline bool equalsIgnoreCase(const char* a, const char* b) {
  while (*a && *b) {
    char ca = (*a >= 'a' && *a <= 'z') ? static_cast<char>(*a - 32) : *a;
    char cb = (*b >= 'a' && *b <= 'z') ? static_cast<char>(*b - 32) : *b;
    if (ca != cb) return false;
    ++a;
    ++b;
  }
  return *a == '\0' && *b == '\0';
}

inline bool startsWithIgnoreCase(const char* s, const char* prefix) {
  while (*prefix) {
    if (!*s) return false;
    char cs = (*s >= 'a' && *s <= 'z') ? static_cast<char>(*s - 32) : *s;
    char cp = (*prefix >= 'a' && *prefix <= 'z') ? static_cast<char>(*prefix - 32) : *prefix;
    if (cs != cp) return false;
    ++s;
    ++prefix;
  }
  return true;
}

inline bool extractJsonString(const char* json, const char* key, char* out, size_t outSize) {
  if (!json || !key || !out || outSize < 2) return false;
  char pattern[32];
  size_t keyLen = strlen(key);
  if (keyLen + 4 >= sizeof(pattern)) return false;
  pattern[0] = '"';
  memcpy(pattern + 1, key, keyLen);
  pattern[1 + keyLen] = '"';
  pattern[2 + keyLen] = '\0';

  const char* p = strstr(json, pattern);
  if (!p) return false;
  p += keyLen + 2;
  while (*p == ' ' || *p == '\t') ++p;
  if (*p != ':') return false;
  ++p;
  while (*p == ' ' || *p == '\t') ++p;
  if (*p != '"') return false;
  ++p;

  size_t i = 0;
  while (*p && *p != '"' && i + 1 < outSize) {
    out[i++] = *p++;
  }
  out[i] = '\0';
  return *p == '"';
}

inline Command parseCommand(const char* rawLine) {
  Command cmd;
  if (!rawLine) return cmd;

  // Salin & trim spasi awal/akhir
  char buf[160];
  while (*rawLine == ' ' || *rawLine == '\t' || *rawLine == '\r' || *rawLine == '\n') ++rawLine;
  size_t len = strlen(rawLine);
  while (len > 0 && (rawLine[len - 1] == ' ' || rawLine[len - 1] == '\t' ||
                     rawLine[len - 1] == '\r' || rawLine[len - 1] == '\n')) {
    --len;
  }
  if (len == 0 || len >= sizeof(buf)) return cmd;
  memcpy(buf, rawLine, len);
  buf[len] = '\0';

  // Dukungan JSON satu baris dari aerobot/display (`action`) atau aerobot/vision (`type`)
  if (buf[0] == '{') {
    char val[48];
    if (extractJsonString(buf, "action", val, sizeof(val))) {
      if (equalsIgnoreCase(val, "sleep")) cmd.kind = Command::Kind::Sleep;
      else if (equalsIgnoreCase(val, "wake")) cmd.kind = Command::Kind::Greet;
      else if (equalsIgnoreCase(val, "listening") || equalsIgnoreCase(val, "thinking")) cmd.kind = Command::Kind::Idle;
      else if (equalsIgnoreCase(val, "speak") || equalsIgnoreCase(val, "speaking")) cmd.kind = Command::Kind::Speak;
      else if (equalsIgnoreCase(val, "stop")) cmd.kind = Command::Kind::Stop;
      return cmd;
    }
    if (extractJsonString(buf, "type", val, sizeof(val))) {
      if (equalsIgnoreCase(val, "person_greet")) cmd.kind = Command::Kind::Greet;
      else if (equalsIgnoreCase(val, "person_engaged")) cmd.kind = Command::Kind::Idle;
      return cmd;
    }
    return cmd;
  }

  // Perintah teks sederhana untuk uji manual & kontrol langsung
  if (equalsIgnoreCase(buf, "SLEEP")) cmd.kind = Command::Kind::Sleep;
  else if (equalsIgnoreCase(buf, "IDLE") || equalsIgnoreCase(buf, "STOP")) cmd.kind = Command::Kind::Idle;
  else if (equalsIgnoreCase(buf, "GREET") || equalsIgnoreCase(buf, "WAKE")) cmd.kind = Command::Kind::Greet;
  else if (equalsIgnoreCase(buf, "SPEAK")) cmd.kind = Command::Kind::Speak;
  else if (equalsIgnoreCase(buf, "CENTER")) cmd.kind = Command::Kind::Center;
  else if (equalsIgnoreCase(buf, "SAVE")) cmd.kind = Command::Kind::SaveCal;
  else if (equalsIgnoreCase(buf, "RESET_CAL")) cmd.kind = Command::Kind::ResetCal;
  else if (equalsIgnoreCase(buf, "STATUS")) cmd.kind = Command::Kind::Status;
  else if (equalsIgnoreCase(buf, "HELP") || equalsIgnoreCase(buf, "?")) cmd.kind = Command::Kind::Help;
  else if (startsWithIgnoreCase(buf, "OFFSET") && (buf[6] == ' ' || buf[6] == '\t')) {
    const char* p = buf + 7;
    while (*p == ' ' || *p == '\t') ++p;
    if ((*p == 'L' || *p == 'l' || *p == 'R' || *p == 'r') &&
        (p[1] == ' ' || p[1] == '\t')) {
      bool isLeft = (*p == 'L' || *p == 'l');
      char* end = nullptr;
      float val = strtof(p + 2, &end);
      if (end && end != p + 2) {
        val = clampf(val, -45.0f, 45.0f);
        if (isLeft) {
          cmd.kind = Command::Kind::SetOffsetLeft;
          cmd.leftDeg = val;
        } else {
          cmd.kind = Command::Kind::SetOffsetRight;
          cmd.rightDeg = val;
        }
      }
    } else {
      char* end1 = nullptr;
      char* end2 = nullptr;
      float l = strtof(p, &end1);
      if (end1 && end1 != p) {
        float r = strtof(end1, &end2);
        if (end2 && end2 != end1) {
          cmd.kind = Command::Kind::SetOffset;
          cmd.leftDeg = clampf(l, -45.0f, 45.0f);
          cmd.rightDeg = clampf(r, -45.0f, 45.0f);
        }
      }
    }
  }
  else if ((buf[0] == 'S' || buf[0] == 's') && (buf[1] == 'E' || buf[1] == 'e') &&
           (buf[2] == 'T' || buf[2] == 't') && (buf[3] == ' ' || buf[3] == '\t')) {
    char* end1 = nullptr;
    char* end2 = nullptr;
    float l = strtof(buf + 4, &end1);
    if (end1 && end1 != buf + 4) {
      float r = strtof(end1, &end2);
      if (end2 && end2 != end1) {
        cmd.kind = Command::Kind::SetAngles;
        cmd.leftDeg = clampf(l, 0.0f, 180.0f);
        cmd.rightDeg = clampf(r, 0.0f, 180.0f);
      }
    }
  }
  return cmd;
}

class ArmController {
 public:
  explicit ArmController(const Config& cfg)
      : cfg_(cfg),
        leftCurrent_(cfg.restDeg),
        rightCurrent_(cfg.restDeg),
        leftTarget_(cfg.restDeg),
        rightTarget_(cfg.restDeg) {}

  void setMode(ArmMode mode, uint32_t nowMs) {
    mode_ = mode;
    modeStartedMs_ = nowMs;
    if (mode == ArmMode::Sleep) {
      leftTarget_ = cfg_.restDeg;
      rightTarget_ = cfg_.restDeg;
    } else if (mode == ArmMode::Idle) {
      leftTarget_ = cfg_.idleDeg;
      rightTarget_ = cfg_.idleDeg;
    }
  }

  void setManual(float leftDeg, float rightDeg, uint32_t nowMs) {
    mode_ = ArmMode::Manual;
    modeStartedMs_ = nowMs;
    leftTarget_ = clampf(leftDeg, 0.0f, 180.0f);
    rightTarget_ = clampf(rightDeg, 0.0f, 180.0f);
  }

  void update(uint32_t nowMs, uint32_t dtMs) {
    const uint32_t elapsed = nowMs - modeStartedMs_;

    if (mode_ == ArmMode::Greet) {
      const uint32_t totalMs = static_cast<uint32_t>(cfg_.greetCycles) * cfg_.greetPeriodMs;
      if (elapsed >= totalMs) {
        setMode(ArmMode::Idle, nowMs);
      } else {
        // Gelombang sinus halus 0..1 agar ayunan naik-turun terasa natural
        float phase = (static_cast<float>(elapsed % cfg_.greetPeriodMs) /
                       static_cast<float>(cfg_.greetPeriodMs)) * 2.0f * kPi;
        float wave = 0.5f - 0.5f * cosf(phase);
        float angle = cfg_.greetMinDeg + wave * (cfg_.greetMaxDeg - cfg_.greetMinDeg);
        leftTarget_ = angle;
        rightTarget_ = angle;
      }
    } else if (mode_ == ArmMode::Speak) {
      if (elapsed >= cfg_.speakTimeoutMs) {
        setMode(ArmMode::Idle, nowMs);
      } else {
        // Gerakan bergantian kiri & kanan saat berbicara
        float phase = (static_cast<float>(elapsed % cfg_.speakPeriodMs) /
                       static_cast<float>(cfg_.speakPeriodMs)) * 2.0f * kPi;
        float waveL = 0.5f - 0.5f * cosf(phase);
        float waveR = 0.5f - 0.5f * cosf(phase + kPi * 0.85f);
        leftTarget_ = cfg_.speakMinDeg + waveL * (cfg_.speakMaxDeg - cfg_.speakMinDeg);
        rightTarget_ = cfg_.speakMinDeg + waveR * (cfg_.speakMaxDeg - cfg_.speakMinDeg);
      }
    }

    const float maxStep = cfg_.maxSpeedDps * (static_cast<float>(dtMs) / 1000.0f);
    leftCurrent_ = stepToward(leftCurrent_, leftTarget_, maxStep);
    rightCurrent_ = stepToward(rightCurrent_, rightTarget_, maxStep);
  }

  bool shouldRelax() const {
    return cfg_.relaxOnSleep && mode_ == ArmMode::Sleep &&
           fabsf(leftCurrent_ - leftTarget_) < 0.5f &&
           fabsf(rightCurrent_ - rightTarget_) < 0.5f;
  }

  ArmMode mode() const { return mode_; }
  float leftAngle() const { return leftCurrent_; }
  float rightAngle() const { return rightCurrent_; }
  float leftTarget() const { return leftTarget_; }
  float rightTarget() const { return rightTarget_; }

 private:
  static float stepToward(float cur, float target, float maxStep) {
    float diff = target - cur;
    if (fabsf(diff) <= maxStep) return target;
    return cur + (diff > 0.0f ? maxStep : -maxStep);
  }

  Config cfg_;
  ArmMode mode_ = ArmMode::Sleep;
  uint32_t modeStartedMs_ = 0;
  float leftCurrent_;
  float rightCurrent_;
  float leftTarget_;
  float rightTarget_;
};

}  // namespace aerobotArm
