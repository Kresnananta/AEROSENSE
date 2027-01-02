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
// #define ARM_LEFT_UP_PCT       112    // kompensasi durasi naik lengan kiri (80..140%) agar setinggi kanan

// ===== Arah Motor (ubah ke true jika tombol Naik menggerakkan lengan ke belakang) =====
// #define ARM_LEFT_INVERT       false
// #define ARM_RIGHT_INVERT      false

// ===== Koreografi & Pengaman =====
// GREET otomatis merotasi 3 variasi manusiawi (1: Lambaian kanan, 2: Sambutan bergantian, 3: Ganda ceria).
// #define ARM_GREET_HOLD_MS     2000UL  // durasi tahan senyum dasar saat GREET (dibagi 2, clamp 300..5000ms)
// SPEAK memakai 1 gestur angkat singkat lalu diam senyap (PWM=0 via worm gear) agar suara motor tidak mengganggu.
// #define ARM_SPEAK_LIFT_PCT    80      // tinggi angkat pose SPEAK (20..100% dari targetDeg)
// #define ARM_SPEAK_MAX_HOLD_MS 15000UL // pengaman auto-turun jika IDLE tidak datang (2000..60000ms)
// #define ARM_DEADTIME_MS       30UL    // jeda PWM=0 wajib saat balik arah (aman BTS7960)
// #define ARM_JOG_MS            60UL    // durasi geser sedikit (lj+/lj-/rj+/rj-)
