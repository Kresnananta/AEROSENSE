#include <cassert>
#include <cmath>
#include <cstdio>
#include "arm_motion.h"

int main() {
  using namespace aerobotArm;

  // 1. Uji pemetaan sudut & cermin (invert)
  assert(angleToPulseUs(0.0f, false, 500, 2500) == 500);
  assert(angleToPulseUs(180.0f, false, 500, 2500) == 2500);
  assert(angleToPulseUs(0.0f, true, 500, 2500) == 2500);
  assert(angleToPulseUs(180.0f, true, 500, 2500) == 500);
  assert(angleToPulseUs(90.0f, false, 500, 2500) == 1500);
  // Uji offset/trim kalibrasi
  assert(angleToPulseUs(90.0f, false, 500, 2500, 9.0f) == angleToPulseUs(99.0f, false, 500, 2500));
  assert(angleToPulseUs(0.0f, false, 500, 2500, -10.0f) == 500);
  assert(angleToPulseUs(180.0f, false, 500, 2500, 20.0f) == 2500);

  // 2. Uji parser teks & JSON (aerobot/display & aerobot/vision)
  assert(parseCommand("GREET").kind == Command::Kind::Greet);
  assert(parseCommand("speak\r\n").kind == Command::Kind::Speak);
  assert(parseCommand("sleep").kind == Command::Kind::Sleep);
  assert(parseCommand("stop").kind == Command::Kind::Idle);
  assert(parseCommand("{\"action\":\"wake\"}").kind == Command::Kind::Greet);
  assert(parseCommand("{\"action\":\"speak\"}").kind == Command::Kind::Speak);
  assert(parseCommand("{\"action\":\"sleep\"}").kind == Command::Kind::Sleep);
  assert(parseCommand("{\"type\":\"person_greet\",\"track_id\":1}").kind == Command::Kind::Greet);
  assert(parseCommand("{\"type\":\"person_engaged\"}").kind == Command::Kind::Idle);

  auto setCmd = parseCommand("SET 45 120");
  assert(setCmd.kind == Command::Kind::SetAngles);
  assert(std::fabs(setCmd.leftDeg - 45.0f) < 0.01f);
  assert(std::fabs(setCmd.rightDeg - 120.0f) < 0.01f);

  assert(parseCommand("CENTER").kind == Command::Kind::Center);
  assert(parseCommand("SAVE").kind == Command::Kind::SaveCal);
  assert(parseCommand("RESET_CAL").kind == Command::Kind::ResetCal);
  auto offBoth = parseCommand("OFFSET -5.5 8");
  assert(offBoth.kind == Command::Kind::SetOffset);
  assert(std::fabs(offBoth.leftDeg - (-5.5f)) < 0.01f);
  assert(std::fabs(offBoth.rightDeg - 8.0f) < 0.01f);
  auto offL = parseCommand("OFFSET L -12");
  assert(offL.kind == Command::Kind::SetOffsetLeft);
  assert(std::fabs(offL.leftDeg - (-12.0f)) < 0.01f);
  auto offR = parseCommand("offset r 60");
  assert(offR.kind == Command::Kind::SetOffsetRight);
  assert(std::fabs(offR.rightDeg - 45.0f) < 0.01f);  // ter-clamp ke +45

  // 3. Uji state machine Greet -> Idle setelah selesai siklus
  Config cfg;
  cfg.greetCycles = 2;
  cfg.greetPeriodMs = 1000;
  cfg.maxSpeedDps = 200.0f;
  ArmController arm(cfg);
  arm.setMode(ArmMode::Greet, 0);
  for (uint32_t t = 20; t <= 2200; t += 20) {
    arm.update(t, 20);
  }
  assert(arm.mode() == ArmMode::Idle);

  // 4. Uji Speak menghasilkan gerakan bergantian lalu kembali ke Idle saat Stop
  arm.setMode(ArmMode::Speak, 3000);
  arm.update(3400, 400);
  assert(arm.mode() == ArmMode::Speak);
  assert(std::fabs(arm.leftTarget() - arm.rightTarget()) > 1.0f);
  arm.setMode(ArmMode::Sleep, 4000);
  for (uint32_t t = 4020; t <= 6000; t += 20) {
    arm.update(t, 20);
  }
  assert(arm.shouldRelax());

  std::printf("arm_motion_test: ALL PASSED\n");
  return 0;
}
