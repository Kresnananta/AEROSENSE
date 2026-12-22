#pragma once
// Salin file ini menjadi include/config.h untuk override lokal (tidak di-commit ke Git).
// Nilai yang tidak didefinisikan akan memakai default di src/main.cpp.

// ===== Wiring I2C ESP32 -> PCA9685 =====
// #define I2C_SDA_PIN        21
// #define I2C_SCL_PIN        22
// #define PCA9685_I2C_ADDR   0x40
// #define PCA9685_OSC_HZ     25000000UL
// #define SERVO_PWM_HZ       50

// ===== Kanal PCA9685 =====
// #define SERVO_LEFT_CH      0
// #define SERVO_RIGHT_CH     1

// ===== Arah & Batas Pulsa MG996R (180 derajat) =====
// Karena kedua tangan dipasang berlawanan (cermin), biasanya salah satu perlu di-invert.
// #define SERVO_LEFT_INVERT  false
// #define SERVO_RIGHT_INVERT true

// Offset kalibrasi awal (derajat, rentang -45..+45) jika salah satu lengan kurang sejajar.
// Nilai ini bisa diubah langsung lewat Serial (OFFSET / SAVE) dan disimpan di NVS ESP32.
// #define SERVO_LEFT_OFFSET_DEG  0.0f
// #define SERVO_RIGHT_OFFSET_DEG 0.0f

// Rentang pulsa mikrodetik MG996R (standar 500–2500 us; persempit jika servo mentok)
// #define SERVO_MIN_US       500
// #define SERVO_MAX_US       2500

// ===== Sudut Gerakan (0–180 derajat logis: 0 = turun, 180 = naik penuh) =====
// #define ARM_REST_DEG       10.0f   // posisi tidur / turun
// #define ARM_IDLE_DEG       20.0f   // posisi standby netral
// #define ARM_GREET_MIN_DEG  55.0f   // batas bawah ayunan sapa
// #define ARM_GREET_MAX_DEG  115.0f  // batas atas ayunan sapa
// #define ARM_SPEAK_MIN_DEG  30.0f   // batas bawah gestur bicara
// #define ARM_SPEAK_MAX_DEG  70.0f   // batas atas gestur bicara

// ===== Kecepatan & Durasi =====
// #define ARM_MAX_SPEED_DPS  120.0f  // kecepatan maksimal (derajat/detik)
// #define ARM_GREET_CYCLES   3       // jumlah ayunan saat menyapa sebelum kembali ke IDLE
// #define ARM_GREET_PERIOD_MS 900UL  // durasi 1 siklus naik-turun saat menyapa
// #define ARM_SPEAK_PERIOD_MS 1400UL // durasi 1 siklus ayunan saat berbicara
// #define ARM_SPEAK_TIMEOUT_MS 150000UL // pengaman otomatis kembali ke IDLE (2,5 menit)
// #define ARM_RELAX_ON_SLEEP 1       // 1 = matikan sinyal PWM saat SLEEP agar servo tidak berdengung
