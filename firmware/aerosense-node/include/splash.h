// Boot splash for the AEROSENSE node: the logo exactly as aerosense.me shows it (mark + AEROSENSE wordmark + tagline,
// see tools/make_splash.py) with the sensor self-check underneath. Written against the small subset of the TFT_eSPI API
// listed below so it can also be rendered on a computer (test/splash_preview.cpp).
//   used: fillScreen, pushImage, setSwapBytes, setTextDatum, setTextPadding, setTextColor(fg,bg), drawString,
//         textWidth, color565
#pragma once
#include <stdint.h>
#include <stdio.h>
#include "splash_logo.h"      // SPLASH_W x SPLASH_H RGB565, background 0xF7DF (the site's #f3f8ff)

namespace splash {

constexpr uint16_t LOGO_BG = 0xF7DF;  // the site's background colour: the picture blends into the screen
constexpr int16_t ROW0_Y = 118;       // status block: 3 rows x 11 px under the picture (screen is 128x160)
constexpr int16_t ROW_STEP = 11;
constexpr int16_t COL0_X = 6, COL1_X = 68;

enum class State { Ok, Warn, Bad, Off };

// Colours that stay readable on the light logo background (the same family as the web dashboard).
template <class T> uint16_t colour(T& tft, State s) {
  switch (s) {
    case State::Ok:   return tft.color565(19, 122, 79);    // green
    case State::Warn: return tft.color565(196, 120, 0);    // amber
    case State::Bad:  return tft.color565(176, 36, 56);    // red
    default:          return tft.color565(74, 101, 132);   // muted blue-grey
  }
}

// Whole-screen splash: logo only. Sensors start up while it is shown.
template <class T> void begin(T& tft) {
  tft.fillScreen(LOGO_BG);
  tft.setSwapBytes(true);                       // logo data is native-endian RGB565
  tft.pushImage(0, 0, SPLASH_W, SPLASH_H, AEROSENSE_SPLASH);
  tft.setSwapBytes(false);
}

// One self-check result. index 0..4 -> two columns, then the last item alone on the third row.
//   0 SGP30   1 DHT22   2 LoRa   3 Sharp   4 ESP-NOW
template <class T> void status(T& tft, int index, const char* name, const char* state, State s) {
  const int16_t x = (index % 2 == 0) ? COL0_X : COL1_X;
  const int16_t y = ROW0_Y + (index / 2) * ROW_STEP;
  tft.setTextDatum(0);  // TL_DATUM
  tft.setTextPadding(0);
  tft.setTextColor(tft.color565(16, 38, 63), LOGO_BG);
  const int16_t w = tft.textWidth(name, 1);
  tft.drawString(name, x, y, 1);
  tft.setTextColor(colour(tft, s), LOGO_BG);
  tft.drawString(state, x + w + 4, y, 1);
}

}  // namespace splash
