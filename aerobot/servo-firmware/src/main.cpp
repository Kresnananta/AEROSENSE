#include <Arduino.h>
#include <Wire.h>
#include <Preferences.h>
#include <Adafruit_PWMServoDriver.h>
#include "arm_motion.h"

#if __has_include("config.h")
#include "config.h"
#endif

// ================= WIRING DEFAULT (ESP32 38-PIN -> PCA9685) =================
#ifndef I2C_SDA_PIN
#define I2C_SDA_PIN 21
#endif
#ifndef I2C_SCL_PIN
#define I2C_SCL_PIN 22
#endif
#ifndef PCA9685_I2C_ADDR
#define PCA9685_I2C_ADDR 0x40
#endif
#ifndef PCA9685_OSC_HZ
#define PCA9685_OSC_HZ 25000000UL
#endif
#ifndef SERVO_PWM_HZ
#define SERVO_PWM_HZ 50
#endif
#ifndef SERVO_LEFT_CH
#define SERVO_LEFT_CH 0
#endif
#ifndef SERVO_RIGHT_CH
#define SERVO_RIGHT_CH 1
#endif
#ifndef SERVO_LEFT_INVERT
#define SERVO_LEFT_INVERT false
#endif
#ifndef SERVO_RIGHT_INVERT
#define SERVO_RIGHT_INVERT true
#endif
#ifndef SERVO_LEFT_OFFSET_DEG
#define SERVO_LEFT_OFFSET_DEG 0.0f
#endif
#ifndef SERVO_RIGHT_OFFSET_DEG
#define SERVO_RIGHT_OFFSET_DEG 0.0f
#endif
#ifndef SERVO_MIN_US
#define SERVO_MIN_US 500
#endif
#ifndef SERVO_MAX_US
#define SERVO_MAX_US 2500
#endif
#ifndef ARM_REST_DEG
#define ARM_REST_DEG 10.0f
#endif
#ifndef ARM_IDLE_DEG
#define ARM_IDLE_DEG 20.0f
#endif
#ifndef ARM_GREET_MIN_DEG
#define ARM_GREET_MIN_DEG 55.0f
#endif
#ifndef ARM_GREET_MAX_DEG
#define ARM_GREET_MAX_DEG 115.0f
#endif
#ifndef ARM_SPEAK_MIN_DEG
#define ARM_SPEAK_MIN_DEG 30.0f
#endif
#ifndef ARM_SPEAK_MAX_DEG
#define ARM_SPEAK_MAX_DEG 70.0f
#endif
#ifndef ARM_MAX_SPEED_DPS
#define ARM_MAX_SPEED_DPS 120.0f
#endif
#ifndef ARM_GREET_CYCLES
#define ARM_GREET_CYCLES 3
#endif
#ifndef ARM_GREET_PERIOD_MS
#define ARM_GREET_PERIOD_MS 900UL
#endif
#ifndef ARM_SPEAK_PERIOD_MS
#define ARM_SPEAK_PERIOD_MS 1400UL
#endif
#ifndef ARM_SPEAK_TIMEOUT_MS
#define ARM_SPEAK_TIMEOUT_MS 150000UL
#endif
#ifndef ARM_RELAX_ON_SLEEP
#define ARM_RELAX_ON_SLEEP 1
#endif

static constexpr uint32_t kUpdateIntervalMs = 20;  // 50 Hz
static constexpr size_t kLineBufSize = 160;

static aerobotArm::Config makeConfig() {
  aerobotArm::Config c;
  c.restDeg = ARM_REST_DEG;
  c.idleDeg = ARM_IDLE_DEG;
  c.greetMinDeg = ARM_GREET_MIN_DEG;
  c.greetMaxDeg = ARM_GREET_MAX_DEG;
  c.speakMinDeg = ARM_SPEAK_MIN_DEG;
  c.speakMaxDeg = ARM_SPEAK_MAX_DEG;
  c.maxSpeedDps = ARM_MAX_SPEED_DPS;
  c.greetCycles = ARM_GREET_CYCLES;
  c.greetPeriodMs = ARM_GREET_PERIOD_MS;
  c.speakPeriodMs = ARM_SPEAK_PERIOD_MS;
  c.speakTimeoutMs = ARM_SPEAK_TIMEOUT_MS;
  c.leftInvert = SERVO_LEFT_INVERT;
  c.rightInvert = SERVO_RIGHT_INVERT;
  c.leftOffsetDeg = SERVO_LEFT_OFFSET_DEG;
  c.rightOffsetDeg = SERVO_RIGHT_OFFSET_DEG;
  c.relaxOnSleep = (ARM_RELAX_ON_SLEEP != 0);
  c.minUs = SERVO_MIN_US;
  c.maxUs = SERVO_MAX_US;
  return c;
}

static Adafruit_PWMServoDriver pwm(PCA9685_I2C_ADDR);
static Preferences prefs;
static aerobotArm::Config armCfg = makeConfig();
static aerobotArm::ArmController arm(armCfg);
static bool pcaReady = false;
static uint32_t lastUpdateMs = 0;
static char lineBuf[kLineBufSize];
static size_t lineLen = 0;
static bool lineOverflow = false;

static void loadCalibration() {
  if (!prefs.begin("aerobot-arm", true)) return;
  if (prefs.isKey("offL")) armCfg.leftOffsetDeg = aerobotArm::clampf(prefs.getFloat("offL", armCfg.leftOffsetDeg), -45.0f, 45.0f);
  if (prefs.isKey("offR")) armCfg.rightOffsetDeg = aerobotArm::clampf(prefs.getFloat("offR", armCfg.rightOffsetDeg), -45.0f, 45.0f);
  prefs.end();
}

static bool saveCalibration() {
  if (!prefs.begin("aerobot-arm", false)) return false;
  prefs.putFloat("offL", armCfg.leftOffsetDeg);
  prefs.putFloat("offR", armCfg.rightOffsetDeg);
  prefs.end();
  return true;
}

static bool resetCalibration() {
  if (!prefs.begin("aerobot-arm", false)) return false;
  prefs.clear();
  prefs.end();
  armCfg.leftOffsetDeg = SERVO_LEFT_OFFSET_DEG;
  armCfg.rightOffsetDeg = SERVO_RIGHT_OFFSET_DEG;
  return true;
}

static bool probePca9685() {
  Wire.beginTransmission(PCA9685_I2C_ADDR);
  return Wire.endTransmission() == 0;
}

static void relaxChannel(uint8_t ch) {
  pwm.setPWM(ch, 0, 0);
}

static void writeServoUs(uint8_t ch, uint16_t us) {
  pwm.writeMicroseconds(ch, us);
}

static void printHelp() {
  Serial.println(F("Perintah AERO-BOT Servo:"));
  Serial.println(F("  SLEEP        - Turunkan tangan ke posisi istirahat & matikan PWM"));
  Serial.println(F("  IDLE / STOP  - Posisi standby netral"));
  Serial.println(F("  GREET / WAKE - Gerakan menyapa (naik-turun depan, lalu kembali IDLE)"));
  Serial.println(F("  SPEAK        - Gestur berbicara (naik-turun bergantian sampai STOP/IDLE)"));
  Serial.println(F("  SET <L> <R>    - Set sudut langsung 0-180 (uji posisi manual)"));
  Serial.println(F("  CENTER         - Posisikan kedua tangan ke tengah (90 deg) untuk kalibrasi"));
  Serial.println(F("  OFFSET <L> <R> - Atur trim/offset posisi awal (-45..+45 deg)"));
  Serial.println(F("  OFFSET L <deg> - Atur offset tangan kiri saja (-45..+45 deg)"));
  Serial.println(F("  OFFSET R <deg> - Atur offset tangan kanan saja (-45..+45 deg)"));
  Serial.println(F("  SAVE           - Simpan offset ke NVS ESP32 (permanen)"));
  Serial.println(F("  RESET_CAL      - Hapus kalibrasi NVS & kembali ke default"));
  Serial.println(F("  STATUS         - Tampilkan mode, sudut, offset, dan status PCA9685"));
  Serial.println(F("  JSON opsional: {\"action\":\"wake|speak|listening|thinking|sleep|stop\"}"));
  Serial.println(F("                 {\"type\":\"person_greet|person_engaged\"}"));
}

static void printStatus() {
  Serial.printf("STATUS mode=%s pca=%s left=%.1f(t=%.1f off=%+.1f) right=%.1f(t=%.1f off=%+.1f)\n",
                aerobotArm::modeName(arm.mode()),
                pcaReady ? "OK" : "MISSING",
                arm.leftAngle(), arm.leftTarget(), armCfg.leftOffsetDeg,
                arm.rightAngle(), arm.rightTarget(), armCfg.rightOffsetDeg);
}

static void handleLine(const char* line, uint32_t nowMs) {
  const auto cmd = aerobotArm::parseCommand(line);
  switch (cmd.kind) {
    case aerobotArm::Command::Kind::Sleep:
      arm.setMode(aerobotArm::ArmMode::Sleep, nowMs);
      Serial.println(F("OK mode=SLEEP"));
      break;
    case aerobotArm::Command::Kind::Idle:
    case aerobotArm::Command::Kind::Stop:
      arm.setMode(aerobotArm::ArmMode::Idle, nowMs);
      Serial.println(F("OK mode=IDLE"));
      break;
    case aerobotArm::Command::Kind::Greet:
      arm.setMode(aerobotArm::ArmMode::Greet, nowMs);
      Serial.println(F("OK mode=GREET"));
      break;
    case aerobotArm::Command::Kind::Speak:
      arm.setMode(aerobotArm::ArmMode::Speak, nowMs);
      Serial.println(F("OK mode=SPEAK"));
      break;
    case aerobotArm::Command::Kind::SetAngles:
      arm.setManual(cmd.leftDeg, cmd.rightDeg, nowMs);
      Serial.printf("OK mode=MANUAL left=%.1f right=%.1f\n", cmd.leftDeg, cmd.rightDeg);
      break;
    case aerobotArm::Command::Kind::Center:
      arm.setManual(90.0f, 90.0f, nowMs);
      Serial.printf("OK mode=MANUAL left=90.0 right=90.0 (offL=%+.1f offR=%+.1f)\n",
                    armCfg.leftOffsetDeg, armCfg.rightOffsetDeg);
      break;
    case aerobotArm::Command::Kind::SetOffset:
      armCfg.leftOffsetDeg = cmd.leftDeg;
      armCfg.rightOffsetDeg = cmd.rightDeg;
      Serial.printf("OK offsetL=%+.1f offsetR=%+.1f (ketik SAVE untuk simpan permanen)\n",
                    armCfg.leftOffsetDeg, armCfg.rightOffsetDeg);
      break;
    case aerobotArm::Command::Kind::SetOffsetLeft:
      armCfg.leftOffsetDeg = cmd.leftDeg;
      Serial.printf("OK offsetL=%+.1f (ketik SAVE untuk simpan permanen)\n", armCfg.leftOffsetDeg);
      break;
    case aerobotArm::Command::Kind::SetOffsetRight:
      armCfg.rightOffsetDeg = cmd.rightDeg;
      Serial.printf("OK offsetR=%+.1f (ketik SAVE untuk simpan permanen)\n", armCfg.rightOffsetDeg);
      break;
    case aerobotArm::Command::Kind::SaveCal:
      if (saveCalibration()) {
        Serial.printf("OK kalibrasi tersimpan ke NVS (offsetL=%+.1f offsetR=%+.1f)\n",
                      armCfg.leftOffsetDeg, armCfg.rightOffsetDeg);
      } else {
        Serial.println(F("ERR gagal menyimpan kalibrasi ke NVS"));
      }
      break;
    case aerobotArm::Command::Kind::ResetCal:
      if (resetCalibration()) {
        Serial.printf("OK kalibrasi di-reset (offsetL=%+.1f offsetR=%+.1f)\n",
                      armCfg.leftOffsetDeg, armCfg.rightOffsetDeg);
      } else {
        Serial.println(F("ERR gagal mereset kalibrasi NVS"));
      }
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
  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println(F("=== AERO-BOT Servo Firmware (ESP32 + PCA9685 + 2x MG996R) ==="));

  loadCalibration();
  Serial.printf("Kalibrasi awal: offsetL=%+.1f deg, offsetR=%+.1f deg\n",
                armCfg.leftOffsetDeg, armCfg.rightOffsetDeg);

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  pcaReady = probePca9685();
  if (pcaReady) {
    pwm.begin();
    pwm.setOscillatorFrequency(PCA9685_OSC_HZ);
    pwm.setPWMFreq(SERVO_PWM_HZ);
    relaxChannel(SERVO_LEFT_CH);
    relaxChannel(SERVO_RIGHT_CH);
    Serial.printf("PCA9685 OK di 0x%02X (SDA=%d SCL=%d, CH_L=%d CH_R=%d)\n",
                  PCA9685_I2C_ADDR, I2C_SDA_PIN, I2C_SCL_PIN, SERVO_LEFT_CH, SERVO_RIGHT_CH);
  } else {
    Serial.printf("WARN: PCA9685 tidak terdeteksi di 0x%02X (cek kabel SDA=%d SCL=%d & VCC 3.3V)\n",
                  PCA9685_I2C_ADDR, I2C_SDA_PIN, I2C_SCL_PIN);
  }

  lastUpdateMs = millis();
  arm.setMode(aerobotArm::ArmMode::Sleep, lastUpdateMs);
  printHelp();
}

void loop() {
  const uint32_t nowMs = millis();
  pollSerial(nowMs);

  const uint32_t dtMs = nowMs - lastUpdateMs;
  if (dtMs < kUpdateIntervalMs) return;
  lastUpdateMs = nowMs;

  arm.update(nowMs, dtMs);

  if (!pcaReady) return;
  if (arm.shouldRelax()) {
    relaxChannel(SERVO_LEFT_CH);
    relaxChannel(SERVO_RIGHT_CH);
    return;
  }

  const uint16_t leftUs = aerobotArm::angleToPulseUs(
      arm.leftAngle(), armCfg.leftInvert, armCfg.minUs, armCfg.maxUs, armCfg.leftOffsetDeg);
  const uint16_t rightUs = aerobotArm::angleToPulseUs(
      arm.rightAngle(), armCfg.rightInvert, armCfg.minUs, armCfg.maxUs, armCfg.rightOffsetDeg);
  writeServoUs(SERVO_LEFT_CH, leftUs);
  writeServoUs(SERVO_RIGHT_CH, rightUs);
}
