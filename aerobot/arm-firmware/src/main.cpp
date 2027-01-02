#include <Arduino.h>
#include <Preferences.h>
#include "arm_motion.h"

#if __has_include("config.h")
#include "config.h"
#endif

// ================= PINOUT ESP32 38-PIN -> 2x BTS7960 =================
// VCC + R_EN + L_EN kedua BTS7960 -> 3V3 ESP32, GND -> GND bersama.
#ifndef MOTOR_LEFT_RPWM_PIN
#define MOTOR_LEFT_RPWM_PIN 25
#endif
#ifndef MOTOR_LEFT_LPWM_PIN
#define MOTOR_LEFT_LPWM_PIN 26
#endif
#ifndef MOTOR_RIGHT_RPWM_PIN
#define MOTOR_RIGHT_RPWM_PIN 18
#endif
#ifndef MOTOR_RIGHT_LPWM_PIN
#define MOTOR_RIGHT_LPWM_PIN 19
#endif

// ================= PWM & KALIBRASI DEFAULT (HASIL UJI VIDEO) =================
#ifndef ARM_PWM_FREQ_HZ
#define ARM_PWM_FREQ_HZ 1000
#endif
#ifndef ARM_PWM_RES_BITS
#define ARM_PWM_RES_BITS 8
#endif
#ifndef ARM_PWM_DUTY
#define ARM_PWM_DUTY 60
#endif
#ifndef ARM_UP_MS
#define ARM_UP_MS 700UL
#endif
#ifndef ARM_DOWN_MS
#define ARM_DOWN_MS 450UL
#endif
#ifndef ARM_LEFT_UP_PCT
#define ARM_LEFT_UP_PCT 112
#endif
#ifndef ARM_TARGET_DEG
#define ARM_TARGET_DEG 180
#endif
#ifndef ARM_LEFT_INVERT
#define ARM_LEFT_INVERT false
#endif
#ifndef ARM_RIGHT_INVERT
#define ARM_RIGHT_INVERT false
#endif
#ifndef ARM_GREET_HOLD_MS
#define ARM_GREET_HOLD_MS 2000UL
#endif
#ifndef ARM_SPEAK_LIFT_PCT
#define ARM_SPEAK_LIFT_PCT 80
#endif
#ifndef ARM_SPEAK_MAX_HOLD_MS
#define ARM_SPEAK_MAX_HOLD_MS 15000UL
#endif
#ifndef ARM_DEADTIME_MS
#define ARM_DEADTIME_MS 30UL
#endif
#ifndef ARM_JOG_MS
#define ARM_JOG_MS 60UL
#endif

// Kanal LEDC ESP32 (espressif32@6.9.0 / Arduino-ESP32 2.0.x)
static constexpr uint8_t kChLeftRpwm = 0;
static constexpr uint8_t kChLeftLpwm = 1;
static constexpr uint8_t kChRightRpwm = 2;
static constexpr uint8_t kChRightLpwm = 3;
static constexpr uint32_t kUpdateIntervalMs = 10;  // 100 Hz
static constexpr size_t kLineBufSize = 160;

static aerobotArm::Config makeDefaultConfig() {
  aerobotArm::Config c;
  c.pwmDuty = ARM_PWM_DUTY;
  c.targetDeg = ARM_TARGET_DEG;
  c.upMs = ARM_UP_MS;
  c.downMs = ARM_DOWN_MS;
  c.leftUpPct = ARM_LEFT_UP_PCT;
  c.greetHoldMs = ARM_GREET_HOLD_MS;
  c.speakLiftPct = ARM_SPEAK_LIFT_PCT;
  c.speakMaxHoldMs = ARM_SPEAK_MAX_HOLD_MS;
  c.deadtimeMs = ARM_DEADTIME_MS;
  c.jogMs = ARM_JOG_MS;
  c.leftInvert = ARM_LEFT_INVERT;
  c.rightInvert = ARM_RIGHT_INVERT;
  return aerobotArm::sanitizeConfig(c);
}

static Preferences prefs;
static aerobotArm::Config armCfg = makeDefaultConfig();
static aerobotArm::ArmController arm(armCfg);
static uint32_t lastUpdateMs = 0;
static char lineBuf[kLineBufSize];
static size_t lineLen = 0;
static bool lineOverflow = false;

static void applyMotor(uint8_t chRpwm, uint8_t chLpwm,
                       aerobotArm::MotorDir dir, bool invert, uint8_t duty) {
  if (dir == aerobotArm::MotorDir::Stop) {
    ledcWrite(chRpwm, 0);
    ledcWrite(chLpwm, 0);
    return;
  }
  bool forward = (dir == aerobotArm::MotorDir::Up);
  if (invert) forward = !forward;

  // Mutual exclusion: selalu nolkan kanal lawan lebih dulu sebelum memberi PWM.
  if (forward) {
    ledcWrite(chLpwm, 0);
    ledcWrite(chRpwm, duty);
  } else {
    ledcWrite(chRpwm, 0);
    ledcWrite(chLpwm, duty);
  }
}

static void stopAllMotors() {
  applyMotor(kChLeftRpwm, kChLeftLpwm, aerobotArm::MotorDir::Stop, false, 0);
  applyMotor(kChRightRpwm, kChRightLpwm, aerobotArm::MotorDir::Stop, false, 0);
}

static void loadCalibration() {
  if (!prefs.begin("aerobot-arm", true)) return;
  if (prefs.isKey("pwm")) armCfg.pwmDuty = prefs.getUChar("pwm", armCfg.pwmDuty);
  if (prefs.isKey("tdeg")) armCfg.targetDeg = prefs.getUShort("tdeg", armCfg.targetDeg);
  if (prefs.isKey("upMs")) armCfg.upMs = prefs.getUInt("upMs", armCfg.upMs);
  if (prefs.isKey("downMs")) armCfg.downMs = prefs.getUInt("downMs", armCfg.downMs);
  if (prefs.isKey("lBoost")) armCfg.leftUpPct = prefs.getUChar("lBoost", armCfg.leftUpPct);
  if (prefs.isKey("spkPct")) armCfg.speakLiftPct = prefs.getUChar("spkPct", armCfg.speakLiftPct);
  if (prefs.isKey("holdMs")) armCfg.greetHoldMs = prefs.getUInt("holdMs", armCfg.greetHoldMs);
  if (prefs.isKey("invL")) armCfg.leftInvert = prefs.getBool("invL", armCfg.leftInvert);
  if (prefs.isKey("invR")) armCfg.rightInvert = prefs.getBool("invR", armCfg.rightInvert);
  prefs.end();
  armCfg = aerobotArm::sanitizeConfig(armCfg);
  arm.setConfig(armCfg);
}

static bool saveCalibration() {
  if (!prefs.begin("aerobot-arm", false)) return false;
  prefs.putUChar("pwm", armCfg.pwmDuty);
  prefs.putUShort("tdeg", armCfg.targetDeg);
  prefs.putUInt("upMs", armCfg.upMs);
  prefs.putUInt("downMs", armCfg.downMs);
  prefs.putUChar("lBoost", armCfg.leftUpPct);
  prefs.putUChar("spkPct", armCfg.speakLiftPct);
  prefs.putUInt("holdMs", armCfg.greetHoldMs);
  prefs.putBool("invL", armCfg.leftInvert);
  prefs.putBool("invR", armCfg.rightInvert);
  prefs.end();
  return true;
}

static bool resetCalibration() {
  if (!prefs.begin("aerobot-arm", false)) return false;
  prefs.clear();
  prefs.end();
  armCfg = makeDefaultConfig();
  arm.setConfig(armCfg);
  return true;
}

static void printHelp() {
  Serial.println(F("Perintah AERO-BOT Arm (BTS7960 + Motor DC Wiper):"));
  Serial.println(F("  GREET [1|2|3] - 3 variasi sapaan manusiawi (tanpa angka = rotasi otomatis)"));
  Serial.println(F("  WAKE          - Alias GREET otomatis"));
  Serial.println(F("  SPEAK         - 1 pose gestur tenang (tahan senyap PWM=0 saat bicara)"));
  Serial.println(F("  IDLE / SLEEP  - Kembalikan kedua lengan ke posisi tegak (0 deg)"));
  Serial.println(F("  STOP / s      - Berhenti darurat seketika (PWM=0)"));
  Serial.println(F("  bu / bd       - Naik / turun kedua tangan"));
  Serial.println(F("  lu / ld       - Naik / turun tangan kiri"));
  Serial.println(F("  ru / rd       - Naik / turun tangan kanan"));
  Serial.println(F("  demo_b/demo_g - Demo barengan / bergantian"));
  Serial.println(F("  lj+/lj-/rj+/rj-  - Jog geser sedikit untuk meluruskan 0 deg"));
  Serial.println(F("  set0_l/set0_r - Set posisi saat ini = 0 deg (idle)"));
  Serial.println(F("  pwm <40..220> | tdeg <15..180> | up <ms> | down <ms> | l_boost <80..140> | speak_pct <20..100> | hold <ms>"));
  Serial.println(F("  inv_l <0|1>   | inv_r <0|1>    | save    | reset_cal | status (t)"));
  Serial.println(F("  JSON opsional: {\"action\":\"wake|speak|listening|thinking|sleep|stop\"}"));
  Serial.println(F("                 {\"type\":\"person_greet|person_engaged\"}"));
}

static void printStatus() {
  const auto& c = arm.config();
  Serial.printf("KIRI: pos=%d/180deg mode=%s pwm=%u tdeg=%u up=%lu down=%lu lboost=%u spkpct=%u hold=%lu inv=%d\n",
                static_cast<int>(lroundf(arm.leftDeg())),
                aerobotArm::modeName(arm.mode()),
                c.pwmDuty,
                c.targetDeg,
                static_cast<unsigned long>(c.upMs),
                static_cast<unsigned long>(c.downMs),
                c.leftUpPct,
                c.speakLiftPct,
                static_cast<unsigned long>(c.greetHoldMs),
                c.leftInvert ? 1 : 0);
  Serial.printf("KANAN: pos=%d/180deg mode=%s inv=%d\n",
                static_cast<int>(lroundf(arm.rightDeg())),
                aerobotArm::modeName(arm.mode()),
                c.rightInvert ? 1 : 0);
}

static void updateConfigField() {
  armCfg = aerobotArm::sanitizeConfig(armCfg);
  arm.setConfig(armCfg);
}

static void handleLine(const char* line, uint32_t nowMs) {
  const auto cmd = aerobotArm::parseCommand(line);
  switch (cmd.kind) {
    case aerobotArm::Command::Kind::Greet: {
      uint8_t variant = static_cast<uint8_t>(lroundf(aerobotArm::clampf(cmd.value, 0.0f, 3.0f)));
      arm.requestGreet(nowMs, variant);
      Serial.printf("OK mode=GREET v=%u\n", arm.activeVariant());
      break;
    }
    case aerobotArm::Command::Kind::Speak:
      if (arm.requestSpeak(nowMs)) Serial.printf("OK mode=SPEAK p=%u\n", arm.activeVariant());
      else Serial.println(F("SKIP SPEAK (GREET aktif)"));
      break;
    case aerobotArm::Command::Kind::Idle:
      if (arm.requestIdle()) Serial.println(F("OK mode=IDLE"));
      else Serial.println(F("SKIP IDLE (GREET aktif)"));
      break;
    case aerobotArm::Command::Kind::Sleep:
      arm.requestSleep();
      Serial.println(F("OK mode=SLEEP"));
      break;
    case aerobotArm::Command::Kind::Stop:
      arm.emergencyStop();
      stopAllMotors();
      Serial.println(F("OK mode=STOP"));
      break;
    case aerobotArm::Command::Kind::BothUp:
      arm.setManualTargets(arm.maxRatio(), arm.maxRatio());
      Serial.println(F("OK both=UP"));
      break;
    case aerobotArm::Command::Kind::BothDown:
      arm.setManualTargets(0.0f, 0.0f);
      Serial.println(F("OK both=DOWN"));
      break;
    case aerobotArm::Command::Kind::LeftUp:
      arm.setLeftTarget(arm.maxRatio());
      Serial.println(F("OK left=UP"));
      break;
    case aerobotArm::Command::Kind::LeftDown:
      arm.setLeftTarget(0.0f);
      Serial.println(F("OK left=DOWN"));
      break;
    case aerobotArm::Command::Kind::RightUp:
      arm.setRightTarget(arm.maxRatio());
      Serial.println(F("OK right=UP"));
      break;
    case aerobotArm::Command::Kind::RightDown:
      arm.setRightTarget(0.0f);
      Serial.println(F("OK right=DOWN"));
      break;
    case aerobotArm::Command::Kind::DemoBoth:
      arm.requestDemoBoth(nowMs);
      Serial.println(F("OK mode=DEMO_BOTH"));
      break;
    case aerobotArm::Command::Kind::DemoAlt:
      arm.requestDemoAlt(nowMs);
      Serial.println(F("OK mode=DEMO_ALT"));
      break;
    case aerobotArm::Command::Kind::JogLeftUp:
      arm.jogLeft(aerobotArm::MotorDir::Up, nowMs);
      Serial.println(F("OK jog=L+"));
      break;
    case aerobotArm::Command::Kind::JogLeftDown:
      arm.jogLeft(aerobotArm::MotorDir::Down, nowMs);
      Serial.println(F("OK jog=L-"));
      break;
    case aerobotArm::Command::Kind::JogRightUp:
      arm.jogRight(aerobotArm::MotorDir::Up, nowMs);
      Serial.println(F("OK jog=R+"));
      break;
    case aerobotArm::Command::Kind::JogRightDown:
      arm.jogRight(aerobotArm::MotorDir::Down, nowMs);
      Serial.println(F("OK jog=R-"));
      break;
    case aerobotArm::Command::Kind::SetZeroLeft:
      arm.setZeroLeft();
      Serial.println(F("OK set0_l=0deg"));
      break;
    case aerobotArm::Command::Kind::SetZeroRight:
      arm.setZeroRight();
      Serial.println(F("OK set0_r=0deg"));
      break;
    case aerobotArm::Command::Kind::SetPwm:
      armCfg.pwmDuty = static_cast<uint8_t>(lroundf(aerobotArm::clampf(cmd.value, 40.0f, 220.0f)));
      updateConfigField();
      Serial.printf("OK pwm=%u\n", armCfg.pwmDuty);
      break;
    case aerobotArm::Command::Kind::SetTargetDeg:
      armCfg.targetDeg = static_cast<uint16_t>(lroundf(aerobotArm::clampf(cmd.value, 15.0f, 180.0f)));
      updateConfigField();
      Serial.printf("OK tdeg=%u\n", armCfg.targetDeg);
      break;
    case aerobotArm::Command::Kind::SetUpMs:
      armCfg.upMs = static_cast<uint32_t>(lroundf(aerobotArm::clampf(cmd.value, 200.0f, 5000.0f)));
      updateConfigField();
      Serial.printf("OK up=%lu\n", static_cast<unsigned long>(armCfg.upMs));
      break;
    case aerobotArm::Command::Kind::SetDownMs:
      armCfg.downMs = static_cast<uint32_t>(lroundf(aerobotArm::clampf(cmd.value, 200.0f, 5000.0f)));
      updateConfigField();
      Serial.printf("OK down=%lu\n", static_cast<unsigned long>(armCfg.downMs));
      break;
    case aerobotArm::Command::Kind::SetLeftBoost:
      armCfg.leftUpPct = static_cast<uint8_t>(lroundf(aerobotArm::clampf(cmd.value, 80.0f, 140.0f)));
      updateConfigField();
      Serial.printf("OK l_boost=%u%%\n", armCfg.leftUpPct);
      break;
    case aerobotArm::Command::Kind::SetSpeakPct:
      armCfg.speakLiftPct = static_cast<uint8_t>(lroundf(aerobotArm::clampf(cmd.value, 20.0f, 100.0f)));
      updateConfigField();
      Serial.printf("OK speak_pct=%u%%\n", armCfg.speakLiftPct);
      break;
    case aerobotArm::Command::Kind::SetHoldMs:
      armCfg.greetHoldMs = static_cast<uint32_t>(lroundf(aerobotArm::clampf(cmd.value, 0.0f, 10000.0f)));
      updateConfigField();
      Serial.printf("OK hold=%lu\n", static_cast<unsigned long>(armCfg.greetHoldMs));
      break;
    case aerobotArm::Command::Kind::SetInvertLeft:
      armCfg.leftInvert = (cmd.value != 0.0f);
      updateConfigField();
      Serial.printf("OK inv_l=%d\n", armCfg.leftInvert ? 1 : 0);
      break;
    case aerobotArm::Command::Kind::SetInvertRight:
      armCfg.rightInvert = (cmd.value != 0.0f);
      updateConfigField();
      Serial.printf("OK inv_r=%d\n", armCfg.rightInvert ? 1 : 0);
      break;
    case aerobotArm::Command::Kind::SaveCal:
      if (saveCalibration()) Serial.println(F("OK kalibrasi tersimpan ke NVS"));
      else Serial.println(F("ERR gagal menyimpan ke NVS"));
      break;
    case aerobotArm::Command::Kind::ResetCal:
      if (resetCalibration()) Serial.println(F("OK kalibrasi di-reset ke default"));
      else Serial.println(F("ERR gagal mereset NVS"));
      break;
    case aerobotArm::Command::Kind::Status:
      printStatus();
      break;
    case aerobotArm::Command::Kind::Help:
      printHelp();
      break;
    case aerobotArm::Command::Kind::None:
      Serial.println(F("ERR perintah tidak dikenal (ketik HELP)"));
      break;
  }
}

static void pollSerial(uint32_t nowMs) {
  while (Serial.available() > 0) {
    char c = static_cast<char>(Serial.read());
    if (c == '\r') continue;
    if (c == '\n') {
      if (lineOverflow) {
        Serial.println(F("ERR baris terlalu panjang"));
      } else if (lineLen > 0) {
        lineBuf[lineLen] = '\0';
        handleLine(lineBuf, nowMs);
      }
      lineLen = 0;
      lineOverflow = false;
      continue;
    }
    if (lineLen + 1 < kLineBufSize) {
      lineBuf[lineLen++] = c;
    } else {
      lineOverflow = true;
    }
  }
}

void setup() {
  // Pastikan semua output motor nol sedini mungkin saat boot.
  ledcSetup(kChLeftRpwm, ARM_PWM_FREQ_HZ, ARM_PWM_RES_BITS);
  ledcSetup(kChLeftLpwm, ARM_PWM_FREQ_HZ, ARM_PWM_RES_BITS);
  ledcSetup(kChRightRpwm, ARM_PWM_FREQ_HZ, ARM_PWM_RES_BITS);
  ledcSetup(kChRightLpwm, ARM_PWM_FREQ_HZ, ARM_PWM_RES_BITS);
  ledcAttachPin(MOTOR_LEFT_RPWM_PIN, kChLeftRpwm);
  ledcAttachPin(MOTOR_LEFT_LPWM_PIN, kChLeftLpwm);
  ledcAttachPin(MOTOR_RIGHT_RPWM_PIN, kChRightRpwm);
  ledcAttachPin(MOTOR_RIGHT_LPWM_PIN, kChRightLpwm);
  stopAllMotors();

  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println(F("=== AERO-BOT Arm Firmware (ESP32 + 2x BTS7960 + Motor DC Wiper) ==="));
  loadCalibration();
  Serial.printf("Pin: L=(%d/%d) R=(%d/%d) | PWM=%u @ %dHz | up=%lums down=%lums hold=%lums inv=(%d,%d)\n",
                MOTOR_LEFT_RPWM_PIN, MOTOR_LEFT_LPWM_PIN,
                MOTOR_RIGHT_RPWM_PIN, MOTOR_RIGHT_LPWM_PIN,
                armCfg.pwmDuty, ARM_PWM_FREQ_HZ,
                static_cast<unsigned long>(armCfg.upMs),
                static_cast<unsigned long>(armCfg.downMs),
                static_cast<unsigned long>(armCfg.greetHoldMs),
                armCfg.leftInvert ? 1 : 0, armCfg.rightInvert ? 1 : 0);
  printHelp();
  lastUpdateMs = millis();
}

void loop() {
  const uint32_t nowMs = millis();
  pollSerial(nowMs);

  const uint32_t dtMs = nowMs - lastUpdateMs;
  if (dtMs < kUpdateIntervalMs) return;
  lastUpdateMs = nowMs;

  arm.update(nowMs, dtMs);
  applyMotor(kChLeftRpwm, kChLeftLpwm, arm.leftDir(), armCfg.leftInvert, armCfg.pwmDuty);
  applyMotor(kChRightRpwm, kChRightLpwm, arm.rightDir(), armCfg.rightInvert, armCfg.pwmDuty);
}
