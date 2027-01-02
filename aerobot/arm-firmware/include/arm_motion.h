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
  uint8_t leftUpPct = 112;   // kompensasi durasi naik lengan kiri (80..140%)
  uint32_t greetHoldMs = 2000;
  uint8_t speakLiftPct = 80; // tinggi angkat pose SPEAK (20..100% dari targetDeg)
  uint32_t speakMaxHoldMs = 15000;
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
    SetLeftBoost,
    SetSpeakPct,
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
  c.leftUpPct = static_cast<uint8_t>(clampU32(c.leftUpPct, 80, 140));
  c.greetHoldMs = clampU32(c.greetHoldMs, 0, 10000);
  c.speakLiftPct = static_cast<uint8_t>(clampU32(c.speakLiftPct, 20, 100));
  c.speakMaxHoldMs = clampU32(c.speakMaxHoldMs, 2000, 60000);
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
  else if (parseNumberAfterPrefix(buf, "greet", cmd.value)) cmd.kind = Command::Kind::Greet;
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
  else if (parseNumberAfterPrefix(buf, "l_boost", cmd.value)) cmd.kind = Command::Kind::SetLeftBoost;
  else if (parseNumberAfterPrefix(buf, "speak_pct", cmd.value)) cmd.kind = Command::Kind::SetSpeakPct;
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

  // 3 variasi GREET manusiawi yang berotasi otomatis (variant=0) atau dipilih manual (1..3).
  bool requestGreet(uint32_t nowMs, uint8_t variant = 0) {
    cancelJogs();
    uint8_t chosen = variant;
    if (chosen < 1 || chosen > 3) {
      chosen = nextGreetVariant_;
      nextGreetVariant_ = static_cast<uint8_t>((nextGreetVariant_ % 3) + 1);
    }
    activeVariant_ = chosen;
    mode_ = ArmMode::Greet;

    const uint32_t smileHold = clampU32(cfg_.greetHoldMs / 2, 300, 5000);
    clearSequence();

    if (chosen == 1) {
      // Variasi 1: Lambaian tangan kanan di atas + tangan kiri menyambut lebih tinggi
      pushFrame(0.72f, 1.00f, 140);
      pushFrame(0.72f, 0.65f, 110);
      pushFrame(0.72f, 1.00f, 110);
      pushFrame(0.72f, 0.65f, 110);
      pushFrame(0.72f, 1.00f, smileHold);
      pushFrame(0.00f, 0.00f, 0);
    } else if (chosen == 2) {
      // Variasi 2: Sambutan asimetris bergantian (kiri dulu -> kanan -> angguk ramah -> turun bergantian)
      pushFrame(0.95f, 0.00f, 140);
      pushFrame(0.95f, 1.00f, 180);
      pushFrame(0.95f, 0.70f, 140);
      pushFrame(0.95f, 1.00f, smileHold);
      pushFrame(0.00f, 1.00f, 100);
      pushFrame(0.00f, 0.00f, 0);
    } else {
      // Variasi 3: Lambaian ganda ceria (naik -> tukar kiri/kanan -> seimbang -> turun)
      pushFrame(0.85f, 0.85f, 140);
      pushFrame(1.00f, 0.55f, 150);
      pushFrame(0.55f, 1.00f, 150);
      pushFrame(0.85f, 0.85f, smileHold);
      pushFrame(0.00f, 0.00f, 0);
    }

    startSequence(nowMs);
    return true;
  }

  // SPEAK senyap: 1 gestur angkat singkat lalu tahan diam (PWM=0) selama bicara agar suara motor tidak mengganggu.
  // Mengembalikan false bila diabaikan karena GREET sedang aktif (proteksi pasca-wake).
  bool requestSpeak(uint32_t nowMs) {
    if (mode_ == ArmMode::Greet) return false;
    cancelJogs();

    const uint8_t chosen = nextSpeakPose_;
    nextSpeakPose_ = static_cast<uint8_t>((nextSpeakPose_ % 3) + 1);
    activeVariant_ = chosen;
    mode_ = ArmMode::Speak;

    const float lift = static_cast<float>(cfg_.speakLiftPct) / 100.0f;
    float poseL = 0.0f;
    float poseR = 0.0f;
    if (chosen == 1) {
      poseR = lift;                     // Pose 1: tangan kanan menjelaskan
    } else if (chosen == 2) {
      poseL = lift;                     // Pose 2: tangan kiri menjelaskan
    } else {
      poseL = lift * 0.85f;             // Pose 3: kedua tangan terbuka ramah
      poseR = lift * 0.90f;
    }

    clearSequence();
    pushFrame(poseL, poseR, cfg_.speakMaxHoldMs);
    pushFrame(0.00f, 0.00f, 0);
    startSequence(nowMs);
    return true;
  }

  bool requestIdle() {
    if (mode_ == ArmMode::Greet) return false;
    cancelJogs();
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Idle;
    left_.target = 0.0f;
    right_.target = 0.0f;
    return true;
  }

  void requestSleep() {
    cancelJogs();
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Sleep;
    left_.target = 0.0f;
    right_.target = 0.0f;
  }

  void emergencyStop() {
    cancelJogs();
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
    left_.target = left_.pos;
    right_.target = right_.pos;
    left_.outputDir = MotorDir::Stop;
    right_.outputDir = MotorDir::Stop;
  }

  void setManualTargets(float leftTarget, float rightTarget) {
    cancelJogs();
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
    left_.target = clampf(leftTarget, 0.0f, maxRatio());
    right_.target = clampf(rightTarget, 0.0f, maxRatio());
  }

  void setLeftTarget(float leftTarget) {
    left_.jogging = false;
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
    left_.target = clampf(leftTarget, 0.0f, maxRatio());
  }

  void setRightTarget(float rightTarget) {
    right_.jogging = false;
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
    right_.target = clampf(rightTarget, 0.0f, maxRatio());
  }

  void requestDemoBoth(uint32_t nowMs) {
    cancelJogs();
    activeVariant_ = 0;
    mode_ = ArmMode::DemoBoth;
    clearSequence();
    pushFrame(1.00f, 1.00f, 800);
    pushFrame(0.00f, 0.00f, 0);
    startSequence(nowMs);
  }

  void requestDemoAlt(uint32_t nowMs) {
    cancelJogs();
    activeVariant_ = 0;
    mode_ = ArmMode::DemoAlt;
    clearSequence();
    pushFrame(1.00f, 0.00f, 400);
    pushFrame(0.00f, 0.00f, 100);
    pushFrame(0.00f, 1.00f, 400);
    pushFrame(0.00f, 0.00f, 0);
    startSequence(nowMs);
  }

  void jogLeft(MotorDir dir, uint32_t nowMs) {
    if (dir == MotorDir::Stop) return;
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
    left_.jogging = true;
    left_.jogDir = dir;
    left_.jogUntilMs = nowMs + cfg_.jogMs;
  }

  void jogRight(MotorDir dir, uint32_t nowMs) {
    if (dir == MotorDir::Stop) return;
    clearSequence();
    activeVariant_ = 0;
    mode_ = ArmMode::Manual;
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
    updateSequence(nowMs);
    updateArm(left_, true, nowMs, dtMs);
    updateArm(right_, false, nowMs, dtMs);
    updateSequence(nowMs);
  }

  ArmMode mode() const { return mode_; }
  uint8_t activeVariant() const { return activeVariant_; }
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
           frameCount_ > 0 ||
           mode_ == ArmMode::Greet || mode_ == ArmMode::Speak ||
           mode_ == ArmMode::DemoBoth || mode_ == ArmMode::DemoAlt;
  }

 private:
  static constexpr float kEpsilon = 0.005f;
  static constexpr uint8_t kMaxFrames = 8;

  struct Keyframe {
    float leftRatio = 0.0f;
    float rightRatio = 0.0f;
    uint32_t holdMs = 0;
  };

  void clearSequence() {
    frameCount_ = 0;
    frameIdx_ = 0;
    frameHolding_ = false;
  }

  void pushFrame(float leftRatio, float rightRatio, uint32_t holdMs) {
    if (frameCount_ >= kMaxFrames) return;
    Keyframe& kf = frames_[frameCount_++];
    kf.leftRatio = clampf(leftRatio, 0.0f, 1.0f);
    kf.rightRatio = clampf(rightRatio, 0.0f, 1.0f);
    kf.holdMs = holdMs;
  }

  void applyFrameTargets(uint8_t idx) {
    const float mr = maxRatio();
    left_.target = clampf(frames_[idx].leftRatio * mr, 0.0f, mr);
    right_.target = clampf(frames_[idx].rightRatio * mr, 0.0f, mr);
  }

  void startSequence(uint32_t nowMs) {
    if (frameCount_ == 0) return;
    frameIdx_ = 0;
    frameHolding_ = false;
    holdStartMs_ = nowMs;
    applyFrameTargets(0);
  }

  void cancelJogs() {
    left_.jogging = false;
    right_.jogging = false;
  }

  bool atTarget(const ArmState& a) const {
    return fabsf(a.pos - a.target) <= kEpsilon;
  }

  void updateSequence(uint32_t nowMs) {
    if (frameCount_ == 0) return;
    if (!atTarget(left_) || !atTarget(right_)) return;

    const Keyframe& kf = frames_[frameIdx_];
    if (kf.holdMs > 0) {
      if (!frameHolding_) {
        frameHolding_ = true;
        holdStartMs_ = nowMs;
        return;
      }
      if ((nowMs - holdStartMs_) < kf.holdMs) return;
    }

    frameHolding_ = false;
    if (static_cast<uint8_t>(frameIdx_ + 1) < frameCount_) {
      ++frameIdx_;
      applyFrameTargets(frameIdx_);
    } else {
      clearSequence();
      activeVariant_ = 0;
      mode_ = ArmMode::Idle;
    }
  }

  void updateArm(ArmState& a, bool isLeft, uint32_t nowMs, uint32_t dtMs) {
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
      float upDuration = isLeft
                             ? (static_cast<float>(cfg_.upMs) * static_cast<float>(cfg_.leftUpPct)) / 100.0f
                             : static_cast<float>(cfg_.upMs);
      float step = static_cast<float>(dtMs) / upDuration;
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
  uint8_t nextGreetVariant_ = 1;
  uint8_t nextSpeakPose_ = 1;
  uint8_t activeVariant_ = 0;
  Keyframe frames_[kMaxFrames]{};
  uint8_t frameCount_ = 0;
  uint8_t frameIdx_ = 0;
  bool frameHolding_ = false;
  uint32_t holdStartMs_ = 0;
  ArmState left_;
  ArmState right_;
};

}  // namespace aerobotArm
