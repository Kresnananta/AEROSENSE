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
  assert(parseCommand("GREET").kind == Command::Kind::Greet);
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
  auto cHold = parseCommand("hold 2000");
  assert(cHold.kind == Command::Kind::SetHoldMs && std::fabs(cHold.value - 2000.0f) < 0.01f);
  auto cInv = parseCommand("inv_r 1");
  assert(cInv.kind == Command::Kind::SetInvertRight && std::fabs(cInv.value - 1.0f) < 0.01f);

  // 2. Uji timing asimetris (naik 700ms, turun 450ms) dan tidak pernah melewati [0, 1]
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    arm.setManualTargets(1.0f, 1.0f);
    stepUntil(arm, now, 700);
    assert(arm.leftPos() == 1.0f && arm.rightPos() == 1.0f);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);

    // Balik arah -> deadtime 30ms wajib Stop terlebih dahulu
    arm.setManualTargets(0.0f, 0.0f);
    now += 10;
    arm.update(now, 10);
    assert(arm.leftDir() == MotorDir::Stop && arm.rightDir() == MotorDir::Stop);
    stepUntil(arm, now, 740);
    assert(arm.leftDir() == MotorDir::Down);
    stepUntil(arm, now, 1200);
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

  // 4. Uji GREET: naik -> tahan (PWM=0) -> turun -> IDLE + kebal interupsi pasif
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.greetHoldMs = 2000;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    assert(arm.requestGreet(now));
    stepUntil(arm, now, 200);
    // Simulasi event listening/speak sesaat setelah wake: harus diabaikan
    assert(!arm.requestIdle());
    assert(!arm.requestSpeak(now));
    assert(arm.mode() == ArmMode::Greet);

    // Saat tahan sapa, motor harus Stop (PWM=0) di atas
    stepUntil(arm, now, 1500);
    assert(arm.mode() == ArmMode::Greet);
    assert(arm.leftPos() == 1.0f && arm.leftDir() == MotorDir::Stop);

    // Setelah tahan + deadtime + turun -> kembali IDLE di 0.0
    stepUntil(arm, now, 3500);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);
    assert(!arm.isBusy());

    // Sleep & STOP selalu boleh menginterupsi GREET
    assert(arm.requestGreet(now));
    stepUntil(arm, now, now + 200);
    arm.emergencyStop();
    assert(arm.mode() == ArmMode::Manual);
    assert(arm.leftDir() == MotorDir::Stop);
    arm.requestSleep();
    stepUntil(arm, now, now + 600);
    assert(arm.leftPos() == 0.0f);
  }

  // 5. Uji SPEAK bergantian terbatas (2 siklus) kembali rapi ke IDLE 0.0
  {
    Config cfg;
    cfg.upMs = 700;
    cfg.downMs = 450;
    cfg.speakCycles = 2;
    cfg.speakHoldMs = 450;
    cfg.speakGapMs = 250;
    cfg.deadtimeMs = 30;
    ArmController arm(cfg);
    uint32_t now = 0;

    assert(arm.requestSpeak(now));
    stepUntil(arm, now, 10000);
    assert(arm.mode() == ArmMode::Idle);
    assert(arm.leftPos() == 0.0f && arm.rightPos() == 0.0f);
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
