#pragma once
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

namespace aerobotArm {

enum class MotorDir : int8_t {
  Down = -1,
  Stop = 0,
  Up = 1,
};

enum class ArmMode : uint8_t {
  Sleep,
  Idle,
  Greet,
  Speak,
  Manual,
  DemoBoth,
  DemoAlt,
};

struct Config {
  uint8_t pwmDuty = 60;
  uint16_t targetDeg = 180;
  uint32_t upMs = 700;
  uint32_t downMs = 450;
  uint32_t greetHoldMs = 2000;
  uint8_t speakCycles = 2;
  float speakLiftRatio = 0.75f;
  uint32_t speakHoldMs = 450;
  uint32_t speakGapMs = 250;
  uint32_t deadtimeMs = 30;
  uint32_t jogMs = 60;
  bool leftInvert = false;
  bool rightInvert = false;
};

struct ArmState {
  float pos = 0.0f;           // 0.0 = idle tegak, 1.0 = depan penuh (terkalibrasi upMs/downMs)
  float target = 0.0f;
  MotorDir outputDir = MotorDir::Stop;
  MotorDir lastActiveDir = MotorDir::Stop;
  uint32_t deadtimeUntilMs = 0;
  bool inDeadtime = false;
  bool jogging = false;
  MotorDir jogDir = MotorDir::Stop;
  uint32_t jogUntilMs = 0;
};

struct Command {
  enum class Kind : uint8_t {
    None,
    Sleep,
    Idle,
    Greet,
    Speak,
    Stop,
    BothUp,
    BothDown,
    LeftUp,
    LeftDown,
    RightUp,
    RightDown,
    DemoBoth,
    DemoAlt,
    JogLeftUp,
    JogLeftDown,
    JogRightUp,
    JogRightDown,
    SetZeroLeft,
    SetZeroRight,
    SetPwm,
    SetTargetDeg,
    SetUpMs,
    SetDownMs,
    SetHoldMs,
    SetInvertLeft,
    SetInvertRight,
    SaveCal,
    ResetCal,
    Status,
    Help,
  };
  Kind kind = Kind::None;
  float value = 0.0f;
};

inline float clampf(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

inline uint32_t clampU32(uint32_t v, uint32_t lo, uint32_t hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

inline bool timeReached(uint32_t nowMs, uint32_t targetMs) {
  return static_cast<int32_t>(nowMs - targetMs) >= 0;
}

inline Config sanitizeConfig(Config c) {
  c.pwmDuty = static_cast<uint8_t>(clampU32(c.pwmDuty, 40, 220));
  c.targetDeg = static_cast<uint16_t>(clampU32(c.targetDeg, 15, 180));
  c.upMs = clampU32(c.upMs, 200, 5000);
  c.downMs = clampU32(c.downMs, 200, 5000);
  c.greetHoldMs = clampU32(c.greetHoldMs, 0, 10000);
  c.speakCycles = static_cast<uint8_t>(clampU32(c.speakCycles, 1, 6));
  c.speakLiftRatio = clampf(c.speakLiftRatio, 0.2f, 1.0f);
  c.speakHoldMs = clampU32(c.speakHoldMs, 100, 3000);
  c.speakGapMs = clampU32(c.speakGapMs, 50, 2000);
  c.deadtimeMs = clampU32(c.deadtimeMs, 10, 200);
  c.jogMs = clampU32(c.jogMs, 20, 400);
  return c;
}

inline const char* modeName(ArmMode mode) {
  switch (mode) {
    case ArmMode::Sleep: return "SLEEP";
    case ArmMode::Idle: return "IDLE";
    case ArmMode::Greet: return "GREET";
    case ArmMode::Speak: return "SPEAK";
    case ArmMode::Manual: return "MANUAL";
    case ArmMode::DemoBoth: return "DEMO_BOTH";
    case ArmMode::DemoAlt: return "DEMO_ALT";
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

inline bool parseNumberAfterPrefix(const char* buf, const char* prefix, float& outVal) {
  size_t plen = strlen(prefix);
  if (!startsWithIgnoreCase(buf, prefix)) return false;
  if (buf[plen] != ' ' && buf[plen] != '\t') return false;
  const char* p = buf + plen + 1;
  while (*p == ' ' || *p == '\t') ++p;
  char* end = nullptr;
  float v = strtof(p, &end);
  if (!end || end == p) return false;
  outVal = v;
  return true;
}

inline Command parseCommand(const char* rawLine) {
  Command cmd;
  if (!rawLine) return cmd;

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
      if (equalsIgnoreCase(val, "sleep") || equalsIgnoreCase(val, "sleeping")) {
        cmd.kind = Command::Kind::Sleep;
      } else if (equalsIgnoreCase(val, "wake") || equalsIgnoreCase(val, "waking")) {
        cmd.kind = Command::Kind::Greet;
      } else if (equalsIgnoreCase(val, "listening") || equalsIgnoreCase(val, "thinking")) {
        cmd.kind = Command::Kind::Idle;
      } else if (equalsIgnoreCase(val, "speak") || equalsIgnoreCase(val, "speaking")) {
        cmd.kind = Command::Kind::Speak;
      } else if (equalsIgnoreCase(val, "stop")) {
        cmd.kind = Command::Kind::Stop;
      }
      return cmd;
    }
    if (extractJsonString(buf, "type", val, sizeof(val))) {
      if (equalsIgnoreCase(val, "person_greet")) cmd.kind = Command::Kind::Greet;
      else if (equalsIgnoreCase(val, "person_engaged")) cmd.kind = Command::Kind::Idle;
      return cmd;
    }
    return cmd;
  }

  // Perintah teks otomasi & uji manual
  if (equalsIgnoreCase(buf, "SLEEP")) cmd.kind = Command::Kind::Sleep;
  else if (equalsIgnoreCase(buf, "IDLE")) cmd.kind = Command::Kind::Idle;
  else if (equalsIgnoreCase(buf, "GREET") || equalsIgnoreCase(buf, "WAKE")) cmd.kind = Command::Kind::Greet;
  else if (equalsIgnoreCase(buf, "SPEAK")) cmd.kind = Command::Kind::Speak;
  else if (equalsIgnoreCase(buf, "STOP") || equalsIgnoreCase(buf, "s")) cmd.kind = Command::Kind::Stop;
  else if (equalsIgnoreCase(buf, "STATUS") || equalsIgnoreCase(buf, "t")) cmd.kind = Command::Kind::Status;
  else if (equalsIgnoreCase(buf, "HELP") || equalsIgnoreCase(buf, "?")) cmd.kind = Command::Kind::Help;
  // Gerakan manual & demo (kompatibel dengan Web Serial tester)
  else if (equalsIgnoreCase(buf, "bu")) cmd.kind = Command::Kind::BothUp;
  else if (equalsIgnoreCase(buf, "bd")) cmd.kind = Command::Kind::BothDown;
  else if (equalsIgnoreCase(buf, "lu")) cmd.kind = Command::Kind::LeftUp;
  else if (equalsIgnoreCase(buf, "ld")) cmd.kind = Command::Kind::LeftDown;
  else if (equalsIgnoreCase(buf, "ru")) cmd.kind = Command::Kind::RightUp;
  else if (equalsIgnoreCase(buf, "rd")) cmd.kind = Command::Kind::RightDown;
  else if (equalsIgnoreCase(buf, "demo_b")) cmd.kind = Command::Kind::DemoBoth;
  else if (equalsIgnoreCase(buf, "demo_g")) cmd.kind = Command::Kind::DemoAlt;
  // Jog & zero kalibrasi
  else if (equalsIgnoreCase(buf, "lj+")) cmd.kind = Command::Kind::JogLeftUp;
  else if (equalsIgnoreCase(buf, "lj-")) cmd.kind = Command::Kind::JogLeftDown;
  else if (equalsIgnoreCase(buf, "rj+")) cmd.kind = Command::Kind::JogRightUp;
  else if (equalsIgnoreCase(buf, "rj-")) cmd.kind = Command::Kind::JogRightDown;
  else if (equalsIgnoreCase(buf, "set0_l")) cmd.kind = Command::Kind::SetZeroLeft;
  else if (equalsIgnoreCase(buf, "set0_r")) cmd.kind = Command::Kind::SetZeroRight;
  // Penyimpanan NVS
  else if (equalsIgnoreCase(buf, "SAVE")) cmd.kind = Command::Kind::SaveCal;
  else if (equalsIgnoreCase(buf, "RESET_CAL")) cmd.kind = Command::Kind::ResetCal;
  // Parameter kalibrasi numerik
  else if (parseNumberAfterPrefix(buf, "pwm", cmd.value)) cmd.kind = Command::Kind::SetPwm;
  else if (parseNumberAfterPrefix(buf, "tdeg", cmd.value)) cmd.kind = Command::Kind::SetTargetDeg;
  else if (parseNumberAfterPrefix(buf, "up", cmd.value)) cmd.kind = Command::Kind::SetUpMs;
  else if (parseNumberAfterPrefix(buf, "trv", cmd.value)) cmd.kind = Command::Kind::SetUpMs;
  else if (parseNumberAfterPrefix(buf, "down", cmd.value)) cmd.kind = Command::Kind::SetDownMs;
  else if (parseNumberAfterPrefix(buf, "hold", cmd.value)) cmd.kind = Command::Kind::SetHoldMs;
  else if (parseNumberAfterPrefix(buf, "inv_l", cmd.value)) cmd.kind = Command::Kind::SetInvertLeft;
  else if (parseNumberAfterPrefix(buf, "inv_r", cmd.value)) cmd.kind = Command::Kind::SetInvertRight;

  return cmd;
}

class ArmController {
 public:
  explicit ArmController(const Config& cfg) : cfg_(sanitizeConfig(cfg)) {}

  void setConfig(const Config& cfg) { cfg_ = sanitizeConfig(cfg); }
  const Config& config() const { return cfg_; }

  float maxRatio() const { return clampf(static_cast<float>(cfg_.targetDeg) / 180.0f, 0.08f, 1.0f); }

  // Mengembalikan false bila diabaikan karena GREET sedang aktif (proteksi pasca-wake).
  bool requestGreet(uint32_t nowMs) {
    cancelJogs();
    mode_ = ArmMode::Greet;
    stage_ = Stage::GreetRaise;
    stageStartMs_ = nowMs;
    left_.target = maxRatio();
    right_.target = maxRatio();
    return true;
  }

  bool requestSpeak(uint32_t nowMs) {
    if (mode_ == ArmMode::Greet) return false;
    cancelJogs();
    mode_ = ArmMode::Speak;
    speakCycle_ = 0;
    stage_ = Stage::SpeakLeftRaise;
    stageStartMs_ = nowMs;
    left_.target = clampf(maxRatio() * cfg_.speakLiftRatio, 0.1f, maxRatio());
    right_.target = 0.0f;
    return true;
  }

  bool requestIdle() {
    if (mode_ == ArmMode::Greet) return false;
    cancelJogs();
    mode_ = ArmMode::Idle;
    stage_ = Stage::None;
    left_.target = 0.0f;
    right_.target = 0.0f;
    return true;
  }

  void requestSleep() {
    cancelJogs();
    mode_ = ArmMode::Sleep;
    stage_ = Stage::None;
    left_.target = 0.0f;
    right_.target = 0.0f;
  }

  void emergencyStop() {
    cancelJogs();
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    left_.target = left_.pos;
    right_.target = right_.pos;
    left_.outputDir = MotorDir::Stop;
    right_.outputDir = MotorDir::Stop;
  }

  void setManualTargets(float leftTarget, float rightTarget) {
    cancelJogs();
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    left_.target = clampf(leftTarget, 0.0f, maxRatio());
    right_.target = clampf(rightTarget, 0.0f, maxRatio());
  }

  void setLeftTarget(float leftTarget) {
    left_.jogging = false;
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    left_.target = clampf(leftTarget, 0.0f, maxRatio());
  }

  void setRightTarget(float rightTarget) {
    right_.jogging = false;
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    right_.target = clampf(rightTarget, 0.0f, maxRatio());
  }

  void requestDemoBoth(uint32_t nowMs) {
    cancelJogs();
    mode_ = ArmMode::DemoBoth;
    stage_ = Stage::DemoBothRaise;
    stageStartMs_ = nowMs;
    left_.target = maxRatio();
    right_.target = maxRatio();
  }

  void requestDemoAlt(uint32_t nowMs) {
    cancelJogs();
    mode_ = ArmMode::DemoAlt;
    stage_ = Stage::DemoAltLeftRaise;
    stageStartMs_ = nowMs;
    left_.target = maxRatio();
    right_.target = 0.0f;
  }

  void jogLeft(MotorDir dir, uint32_t nowMs) {
    if (dir == MotorDir::Stop) return;
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    left_.jogging = true;
    left_.jogDir = dir;
    left_.jogUntilMs = nowMs + cfg_.jogMs;
  }

  void jogRight(MotorDir dir, uint32_t nowMs) {
    if (dir == MotorDir::Stop) return;
    mode_ = ArmMode::Manual;
    stage_ = Stage::None;
    right_.jogging = true;
    right_.jogDir = dir;
    right_.jogUntilMs = nowMs + cfg_.jogMs;
  }

  void setZeroLeft() {
    left_.jogging = false;
    left_.pos = 0.0f;
    left_.target = 0.0f;
    left_.outputDir = MotorDir::Stop;
  }

  void setZeroRight() {
    right_.jogging = false;
    right_.pos = 0.0f;
    right_.target = 0.0f;
    right_.outputDir = MotorDir::Stop;
  }

  void update(uint32_t nowMs, uint32_t dtMs) {
    updateChoreography(nowMs);
    updateArm(left_, nowMs, dtMs);
    updateArm(right_, nowMs, dtMs);
    updateChoreography(nowMs);
  }

  ArmMode mode() const { return mode_; }
  MotorDir leftDir() const { return left_.outputDir; }
  MotorDir rightDir() const { return right_.outputDir; }
  float leftPos() const { return left_.pos; }
  float rightPos() const { return right_.pos; }
  float leftDeg() const { return left_.pos * 180.0f; }
  float rightDeg() const { return right_.pos * 180.0f; }
  float leftTarget() const { return left_.target; }
  float rightTarget() const { return right_.target; }
  bool isBusy() const {
    return left_.outputDir != MotorDir::Stop || right_.outputDir != MotorDir::Stop ||
           mode_ == ArmMode::Greet || mode_ == ArmMode::Speak ||
           mode_ == ArmMode::DemoBoth || mode_ == ArmMode::DemoAlt;
  }

 private:
  static constexpr float kEpsilon = 0.005f;
  static constexpr uint32_t kDemoBothHoldMs = 800;
  static constexpr uint32_t kDemoAltHoldMs = 400;

  enum class Stage : uint8_t {
    None,
    GreetRaise,
    GreetHold,
    GreetReturn,
    SpeakLeftRaise,
    SpeakLeftHold,
    SpeakLeftReturn,
    SpeakGap1,
    SpeakRightRaise,
    SpeakRightHold,
    SpeakRightReturn,
    SpeakGap2,
    DemoBothRaise,
    DemoBothHold,
    DemoBothReturn,
    DemoAltLeftRaise,
    DemoAltLeftHold,
    DemoAltLeftReturn,
    DemoAltRightRaise,
    DemoAltRightHold,
    DemoAltRightReturn,
  };

  void cancelJogs() {
    left_.jogging = false;
    right_.jogging = false;
  }

  bool atTarget(const ArmState& a) const {
    return fabsf(a.pos - a.target) <= kEpsilon;
  }

  void updateChoreography(uint32_t nowMs) {
    const uint32_t elapsed = nowMs - stageStartMs_;
    const float speakTarget = clampf(maxRatio() * cfg_.speakLiftRatio, 0.1f, maxRatio());

    switch (stage_) {
      case Stage::None:
        break;

      case Stage::GreetRaise:
        if (atTarget(left_) && atTarget(right_)) {
          stage_ = Stage::GreetHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::GreetHold:
        if (elapsed >= cfg_.greetHoldMs) {
          stage_ = Stage::GreetReturn;
          stageStartMs_ = nowMs;
          left_.target = 0.0f;
          right_.target = 0.0f;
        }
        break;
      case Stage::GreetReturn:
        if (atTarget(left_) && atTarget(right_)) {
          mode_ = ArmMode::Idle;
          stage_ = Stage::None;
        }
        break;

      case Stage::SpeakLeftRaise:
        if (atTarget(left_)) {
          stage_ = Stage::SpeakLeftHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::SpeakLeftHold:
        if (elapsed >= cfg_.speakHoldMs) {
          stage_ = Stage::SpeakLeftReturn;
          stageStartMs_ = nowMs;
          left_.target = 0.0f;
        }
        break;
      case Stage::SpeakLeftReturn:
        if (atTarget(left_)) {
          stage_ = Stage::SpeakGap1;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::SpeakGap1:
        if (elapsed >= cfg_.speakGapMs) {
          stage_ = Stage::SpeakRightRaise;
          stageStartMs_ = nowMs;
          right_.target = speakTarget;
        }
        break;
      case Stage::SpeakRightRaise:
        if (atTarget(right_)) {
          stage_ = Stage::SpeakRightHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::SpeakRightHold:
        if (elapsed >= cfg_.speakHoldMs) {
          stage_ = Stage::SpeakRightReturn;
          stageStartMs_ = nowMs;
          right_.target = 0.0f;
        }
        break;
      case Stage::SpeakRightReturn:
        if (atTarget(right_)) {
          ++speakCycle_;
          if (speakCycle_ >= cfg_.speakCycles) {
            mode_ = ArmMode::Idle;
            stage_ = Stage::None;
          } else {
            stage_ = Stage::SpeakGap2;
            stageStartMs_ = nowMs;
          }
        }
        break;
      case Stage::SpeakGap2:
        if (elapsed >= cfg_.speakGapMs) {
          stage_ = Stage::SpeakLeftRaise;
          stageStartMs_ = nowMs;
          left_.target = speakTarget;
        }
        break;

      case Stage::DemoBothRaise:
        if (atTarget(left_) && atTarget(right_)) {
          stage_ = Stage::DemoBothHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::DemoBothHold:
        if (elapsed >= kDemoBothHoldMs) {
          stage_ = Stage::DemoBothReturn;
          stageStartMs_ = nowMs;
          left_.target = 0.0f;
          right_.target = 0.0f;
        }
        break;
      case Stage::DemoBothReturn:
        if (atTarget(left_) && atTarget(right_)) {
          mode_ = ArmMode::Idle;
          stage_ = Stage::None;
        }
        break;

      case Stage::DemoAltLeftRaise:
        if (atTarget(left_)) {
          stage_ = Stage::DemoAltLeftHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::DemoAltLeftHold:
        if (elapsed >= kDemoAltHoldMs) {
          stage_ = Stage::DemoAltLeftReturn;
          stageStartMs_ = nowMs;
          left_.target = 0.0f;
        }
        break;
      case Stage::DemoAltLeftReturn:
        if (atTarget(left_)) {
          stage_ = Stage::DemoAltRightRaise;
          stageStartMs_ = nowMs;
          right_.target = maxRatio();
        }
        break;
      case Stage::DemoAltRightRaise:
        if (atTarget(right_)) {
          stage_ = Stage::DemoAltRightHold;
          stageStartMs_ = nowMs;
        }
        break;
      case Stage::DemoAltRightHold:
        if (elapsed >= kDemoAltHoldMs) {
          stage_ = Stage::DemoAltRightReturn;
          stageStartMs_ = nowMs;
          right_.target = 0.0f;
        }
        break;
      case Stage::DemoAltRightReturn:
        if (atTarget(right_)) {
          mode_ = ArmMode::Idle;
          stage_ = Stage::None;
        }
        break;
    }
  }

  void updateArm(ArmState& a, uint32_t nowMs, uint32_t dtMs) {
    MotorDir desired = MotorDir::Stop;
    bool isJog = false;

    if (a.jogging) {
      if (timeReached(nowMs, a.jogUntilMs)) {
        a.jogging = false;
        desired = MotorDir::Stop;
      } else {
        desired = a.jogDir;
        isJog = true;
      }
    } else {
      float diff = a.target - a.pos;
      if (diff > kEpsilon) desired = MotorDir::Up;
      else if (diff < -kEpsilon) desired = MotorDir::Down;
    }

    // Proteksi deadtime wajib saat membalik arah Up <-> Down
    if (desired != MotorDir::Stop && a.lastActiveDir != MotorDir::Stop && desired != a.lastActiveDir) {
      if (!a.inDeadtime) {
        a.inDeadtime = true;
        a.deadtimeUntilMs = nowMs + cfg_.deadtimeMs;
        a.outputDir = MotorDir::Stop;
        return;
      }
      if (!timeReached(nowMs, a.deadtimeUntilMs)) {
        a.outputDir = MotorDir::Stop;
        return;
      }
      a.inDeadtime = false;
    } else if (desired == MotorDir::Stop) {
      a.inDeadtime = false;
    }

    a.outputDir = desired;
    if (desired == MotorDir::Stop) return;

    a.lastActiveDir = desired;
    if (isJog) return;  // Jog tidak mengubah/clamp posisi logis; gunakan set0_l / set0_r setelah lurus

    if (desired == MotorDir::Up) {
      float step = static_cast<float>(dtMs) / static_cast<float>(cfg_.upMs);
      a.pos = clampf(a.pos + step, 0.0f, 1.0f);
      if (a.pos >= a.target) a.pos = a.target;
    } else {
      float step = static_cast<float>(dtMs) / static_cast<float>(cfg_.downMs);
      a.pos = clampf(a.pos - step, 0.0f, 1.0f);
      if (a.pos <= a.target) a.pos = a.target;
    }

    if (atTarget(a)) {
      a.pos = a.target;
      a.outputDir = MotorDir::Stop;
    }
  }

  Config cfg_;
  ArmMode mode_ = ArmMode::Idle;
  Stage stage_ = Stage::None;
  uint32_t stageStartMs_ = 0;
  uint8_t speakCycle_ = 0;
  ArmState left_;
  ArmState right_;
};

}  // namespace aerobotArm
