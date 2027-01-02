#include <cassert>
#include <cmath>
#include <cstdio>
#include "arm_motion.h"

static void stepUntil(aerobotArm::ArmController& arm, uint32_t& nowMs, uint32_t targetMs, uint32_t dtMs = 10) {
  while (nowMs < targetMs) {
    nowMs += dtMs;
    arm.update(nowMs, dtMs);
  }
}

int main() {
  using namespace aerobotArm;

  // 1. Uji parser otomasi teks, JSON (display & vision), manual, dan kalibrasi
  assert(parseCommand("GREET").kind == Command::Kind::Greet && parseCommand("GREET").value == 0.0f);
  assert(parseCommand("GREET 1").kind == Command::Kind::Greet && std::fabs(parseCommand("GREET 1").value - 1.0f) < 0.01f);
  assert(parseCommand("greet 2").kind == Command::Kind::Greet && std::fabs(parseCommand("greet 2").value - 2.0f) < 0.01f);
  assert(parseCommand("GREET 3").kind == Command::Kind::Greet && std::fabs(parseCommand("GREET 3").value - 3.0f) < 0.01f);
  assert(parseCommand("wake").kind == Command::Kind::Greet);
  assert(parseCommand("SPEAK\r\n").kind == Command::Kind::Speak);
  assert(parseCommand("IDLE").kind == Command::Kind::Idle);
  assert(parseCommand("SLEEP").kind == Command::Kind::Sleep);
  assert(parseCommand("STOP").kind == Command::Kind::Stop);
  assert(parseCommand("s").kind == Command::Kind::Stop);
  assert(parseCommand("t").kind == Command::Kind::Status);
  assert(parseCommand("{\"action\":\"wake\"}").kind == Command::Kind::Greet);
  assert(parseCommand("{\"action\":\"waking\"}").kind == Command::Kind::Greet);
  assert(parseCommand("{\"action\":\"speaking\"}").kind == Command::Kind::Speak);
  assert(parseCommand("{\"action\":\"listening\"}").kind == Command::Kind::Idle);
  assert(parseCommand("{\"action\":\"thinking\"}").kind == Command::Kind::Idle);
  assert(parseCommand("{\"action\":\"sleeping\"}").kind == Command::Kind::Sleep);
  assert(parseCommand("{\"action\":\"stop\"}").kind == Command::Kind::Stop);
  assert(parseCommand("{\"type\":\"person_greet\",\"track_id\":1}").kind == Command::Kind::Greet);
  assert(parseCommand("{\"type\":\"person_engaged\"}").kind == Command::Kind::Idle);
  assert(parseCommand("bu").kind == Command::Kind::BothUp);
  assert(parseCommand("bd").kind == Command::Kind::BothDown);
  assert(parseCommand("lu").kind == Command::Kind::LeftUp);
  assert(parseCommand("rd").kind == Command::Kind::RightDown);
  assert(parseCommand("demo_b").kind == Command::Kind::DemoBoth);
  assert(parseCommand("demo_g").kind == Command::Kind::DemoAlt);
  assert(parseCommand("lj+").kind == Command::Kind::JogLeftUp);
  assert(parseCommand("lj-").kind == Command::Kind::JogLeftDown);
  assert(parseCommand("rj+").kind == Command::Kind::JogRightUp);
  assert(parseCommand("rj-").kind == Command::Kind::JogRightDown);
  assert(parseCommand("set0_l").kind == Command::Kind::SetZeroLeft);
  assert(parseCommand("set0_r").kind == Command::Kind::SetZeroRight);
  assert(parseCommand("save").kind == Command::Kind::SaveCal);
  assert(parseCommand("reset_cal").kind == Command::Kind::ResetCal);

  auto cPwm = parseCommand("pwm 85");
  assert(cPwm.kind == Command::Kind::SetPwm && std::fabs(cPwm.value - 85.0f) < 0.01f);
  auto cUp = parseCommand("up 700");
  assert(cUp.kind == Command::Kind::SetUpMs && std::fabs(cUp.value - 700.0f) < 0.01f);
  auto cTrv = parseCommand("trv 650");
  assert(cTrv.kind == Command::Kind::SetUpMs && std::fabs(cTrv.value - 650.0f) < 0.01f);
  auto cDown = parseCommand("down 450");
  assert(cDown.kind == Command::Kind::SetDownMs && std::fabs(cDown.value - 450.0f) < 0.01f);
  auto cBoost = parseCommand("l_boost 120");
  assert(cBoost.kind == Command::Kind::SetLeftBoost && std::fabs(cBoost.value - 120.0f) < 0.01f);
  auto cSpkPct = parseCommand("speak_pct 90");
  assert(cSpkPct.kind == Command::Kind::SetSpeakPct && std::fabs(cSpkPct.value - 90.0f) < 0.01f);
  auto cHold = parseCommand("hold 2000");
  assert(cHold.kind == Command::Kind::SetHoldMs && std::fabs(cHold.value - 2000.0f) < 0.01f);
  auto cInv = parseCommand("inv_r 1");
  assert(cInv.kind == Command::Kind::SetInvertRight && std::fabs(cInv.value - 1.0f) < 0.01f);

  // 2. Uji timing asimetris (kanan 700ms, kiri 700ms*112%≈784ms, turun 450ms) dan tidak pernah melewati [0, 1]
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.leftUpPct = 112;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    arm.setManualTargets(1.0f, 1.0f);
    stepUntil(arm, now, 700);
    // Kanan sudah sampai 1.0 di 700ms; kiri masih naik karena kompensasi 112% (~784ms)
    assert(arm.rightPos() == 1.0f && arm.rightDir() == MotorDir::Stop);
    assert(arm.leftPos() < 1.0f && arm.leftDir() == MotorDir::Up);
    stepUntil(arm, now, 800);
    assert(arm.leftPos() == 1.0f && arm.leftDir() == MotorDir::Stop);

    // Balik arah -> deadtime 30ms wajib Stop terlebih dahulu
    arm.setManualTargets(0.0f, 0.0f);
    now += 10;
    arm.update(now, 10);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
    stepUntil(arm, now, 840);
    assert(arm.leftDir() == MotorDir::Down);
    stepUntil(arm, now, 1300);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
  }

  // 3. Uji interupsi tengah gerak: naik 350ms (50%) -> turun hanya ~225ms (+ deadtime)
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    arm.setManualTargets(1.0f, 0.0f);
    stepUntil(arm, now, 350);
    assert(arm.leftPos() > 0.45f && arm.leftPos() < 0.55f);
    arm.setManualTargets(0.0f, 0.0f);
    stepUntil(arm, now, 650);
    assert(arm.leftPos() == 0.0f && arm.leftDir() == MotorDir::Stop);
  }

  // 4. Uji rotasi otomatis 3 variasi GREET (1 -> 2 -> 3 -> 1) & kembali rapi ke IDLE 0.0
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.greetHoldMs = 2000;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    // Variasi 1: Lambaian kanan + kiri menyambut lebih tinggi (0.72)
    assert(arm.requestGreet(now));
    assert(arm.activeVariant() == 1);
    stepUntil(arm, now, now + 200);
    // Simulasi event listening/speak sesaat setelah wake: harus diabaikan
    assert(!arm.requestIdle());
    assert(!arm.requestSpeak(now));
    assert(arm.mode() == ArmMode::Greet);
    stepUntil(arm, now, now + 700);
    assert(std::fabs(arm.leftPos() - 0.72f) < 0.02f);
    stepUntil(arm, now, now + 5000);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);
    assert(!arm.isBusy());

    // Variasi 2: Sambutan asimetris bergantian
    assert(arm.requestGreet(now));
    assert(arm.activeVariant() == 2);
    stepUntil(arm, now, now + 6000);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);

    // Variasi 3: Lambaian ganda ceria
    assert(arm.requestGreet(now));
    assert(arm.activeVariant() == 3);
    stepUntil(arm, now, now + 6000);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);

    // Kembali ke variasi 1 setelah siklus ke-3
    assert(arm.requestGreet(now));
    assert(arm.activeVariant() == 1);
    // Sleep & STOP selalu boleh menginterupsi GREET
    stepUntil(arm, now, now + 200);
    arm.emergencyStop();
    assert(arm.mode() == ArmMode::Manual);
    assert(arm.leftDir() == MotorDir::Stop);
    arm.requestSleep();
    stepUntil(arm, now, now + 600);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);

    // Pemilihan variasi manual eksplisit
    assert(arm.requestGreet(now, 3));
    assert(arm.activeVariant() == 3);
  }

  // 5. Uji SPEAK senyap: 1 gestur angkat -> tahan diam PWM=0 -> turun saat IDLE atau timeout
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.speakLiftPct = 80;
    cfg.speakMaxHoldMs = 15000;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    // Pose 1: tangan kanan menjelaskan (0.80), kiri diam (0.0)
    assert(arm.requestSpeak(now));
    assert(arm.activeVariant() == 1);
    stepUntil(arm, now, now + 700);
    assert(arm.mode() == ArmMode::Speak);
    assert(arm.leftPos() == 0.0f);
    assert(std::fabs(arm.rightPos() - 0.80f) < 0.02f);
    // Harus 100% senyap (PWM=0) selama menahan pose bicara
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
    // IDLE menurunkan lengan kembali ke 0.0
    assert(arm.requestIdle());
    stepUntil(arm, now, now + 600);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);

    // Pose 2: tangan kiri menjelaskan (0.80), auto-turun setelah speakMaxHoldMs tanpa IDLE
    assert(arm.requestSpeak(now));
    assert(arm.activeVariant() == 2);
    stepUntil(arm, now, now + 800);
    assert(std::fabs(arm.leftPos() - 0.80f) < 0.02f);
    assert(arm.rightPos() == 0.0f);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
    stepUntil(arm, now, now + 16000);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);

    // Pose 3: kedua tangan terbuka ramah (0.85 / 0.90 dari lift 0.80)
    assert(arm.requestSpeak(now));
    assert(arm.activeVariant() == 3);
    stepUntil(arm, now, now + 800);
    assert(std::fabs(arm.leftPos() - (0.80f * 0.85f)) < 0.02f);
    assert(std::fabs(arm.rightPos() - (0.80f * 0.90f)) < 0.02f);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
  }

  // 6. Uji jog & set0
  {
    Config cfg;
    cfg.jogMs = 60;
    ArmController arm(cfg);
    uint32_t now = 0;

    arm.jogLeft(MotorDir::Down, now);
    stepUntil(arm, now, 30);
    assert(arm.leftDir() == MotorDir::Down);
    stepUntil(arm, now, 100);
    assert(arm.leftDir() == MotorDir::Stop);
    arm.setZeroLeft();
    assert(arm.leftPos() == 0.0f && arm.leftTarget() == 0.0f);
  }

  std::printf("arm_motion_test: ALL PASSED\n");
  return 0;
}
