#pragma once
// Salin file ini menjadi include/config.h untuk override lokal (tidak di-commit ke Git).
// Nilai yang tidak didefinisikan akan memakai default di src/main.cpp.

// ===== Pinout ESP32 38-Pin -> 2x Driver BTS7960 =====
// VCC + R_EN + L_EN kedua BTS7960 dihubungkan ke 3V3 ESP32, GND ke GND bersama.
// #define MOTOR_LEFT_RPWM_PIN   25   // BTS7960 #1 (Kiri)
// #define MOTOR_LEFT_LPWM_PIN   26
// #define MOTOR_RIGHT_RPWM_PIN  18   // BTS7960 #2 (Kanan)
// #define MOTOR_RIGHT_LPWM_PIN  19

// Limit switch tidak dipakai pada mode berbasis waktu (opsional untuk pengembangan lanjutan).
// #define LIMIT_SWITCH_ENABLED  0
// Pin referensi bila limit switch dipasang lagi: Kiri G21/G22, Kanan G32/G33.

// ===== PWM Motor DC Wiper (1000 Hz, 8-bit 0..255) =====
// #define ARM_PWM_FREQ_HZ       1000
// #define ARM_PWM_RES_BITS      8
// #define ARM_PWM_DUTY          60     // 40..220 (hasil uji video: 60)

// ===== Kalibrasi Waktu Asimetris (Hasil Uji Video) =====
// 0.0 = idle tegak lurus ke bawah, 1.0 = posisi depan maksimal (targetDeg)
// #define ARM_UP_MS             700UL  // waktu tempuh idle -> depan (ms)
// #define ARM_DOWN_MS           450UL  // waktu tempuh depan -> idle (ms)
// #define ARM_TARGET_DEG        180    // sudut logis maksimal depan (15..180)

// ===== Arah Motor (ubah ke true jika tombol Naik menggerakkan lengan ke belakang) =====
// #define ARM_LEFT_INVERT       false
// #define ARM_RIGHT_INVERT      false

// ===== Koreografi & Pengaman =====
// #define ARM_GREET_HOLD_MS     2000UL // durasi tahan sapa di atas sebelum turun (PWM=0)
// #define ARM_SPEAK_CYCLES      2      // maksimal siklus gestur kiri-kanan per SPEAK (anti-drift)
// #define ARM_SPEAK_LIFT_RATIO  0.75f  // tinggi angkat gestur SPEAK (0.2..1.0 dari targetDeg)
// #define ARM_SPEAK_HOLD_MS     450UL  // tahan singkat di atas saat SPEAK
// #define ARM_SPEAK_GAP_MS      250UL  // jeda antar tangan saat SPEAK
// #define ARM_DEADTIME_MS       30UL   // jeda PWM=0 wajib saat balik arah (aman BTS7960)
// #define ARM_JOG_MS            60UL   // durasi geser sedikit (lj+/lj-/rj+/rj-)
