#include <Arduino.h>
#include <Wire.h>
#include <SPI.h>
#include <Preferences.h>
#include <TFT_eSPI.h>
#include <Adafruit_SGP30.h>
#include <DHT.h>
#include <esp_timer.h>
#include <esp_task_wdt.h>
#include <math.h>
#include <WiFi.h>
#include "espnow_link.h"   // same file as firmware/watersense: pairing, HMAC, encrypted ESP-NOW
#include "node_packet.h"   // LoRa JSON packet + 1-minute averaging + dust & channel-hop rules
#include "splash.h"        // boot screen: the web logo + sensor self-check
#include <esp_idf_version.h>
// Optional local settings (include/config.h, not committed).
// Any value defined there replaces the default below; without the file the defaults apply.
#if __has_include("config.h")
#include "config.h"
#endif

// AEROSENSE node:
//   * Sensor dibaca berkala (SGP30 & Sharp 1 Hz, DHT22 0.4 Hz) dan ditampilkan real-time di TFT (1 Hz).
//   * LoRa JSON tiap 60 s ke gateway Raspberry Pi berisi RATA-RATA bacaan valid selama interval 1 menit
//     (format JSON tetap sama, lihat node_packet.h).
//   * ESP-NOW terenkripsi mengirim debu optik (rata-rata bergerak ~10 s) ke SATU WATERSENSE ter-pair.
// ESP-NOW tidak pernah memblokir, menunda, atau mengubah paket LoRa.

// ================= IDENTITAS NODE =================
// Harus sama dengan node_id di settings.live.json gateway dan ae_nodes.id di Supabase (node-01, node-02, ...).
#ifndef NODE_ID
#define NODE_ID "node-01"
#endif

// ================= KONFIGURASI PIN (SESUAI SKEMATIK KiCad) =================
// 1. Bus I2C -> SGP30 (J4)
#define SDA_PIN 8
#define SCL_PIN 9

// 2. Sensor Suhu & Kelembaban AM2302 / DHT22 (J2)
#define DHTPIN 5
#define DHTTYPE DHT22

// 3. Sensor Debu Sharp GP2Y1010 (J3)
#define SHARP_VO_PIN  1  // ADC1_CH0 (Vo lewat pembagi 10k+20k)
#define SHARP_LED_PIN 4  // Pulsa LED via transistor NPN BC547 (active HIGH)
// Setiap bacaan 1 Hz mengambil rata-rata 10 pulsa LED (volt). Konversi PM untuk LoRa tetap di gateway.
// Vo di luar 0,10-4,20 V dianggap kabel/sensor rusak: tidak dimasukkan ke rata-rata dan ESP-NOW diam.
#define SHARP_PULSES  10
#ifndef SHARP_DIVIDER
#define SHARP_DIVIDER 1.5f   // Vo/ADC: pembagi tegangan 10k (R6) + 20k (R7) -> rasio 2/3 -> x1.5
#endif
#ifndef SHARP_ZERO_V
#define SHARP_ZERO_V  0.90f  // Vo udara bersih. Samakan dengan "zero_dust_v" di Pi (models/pm25.json = 0.9). UKUR di lokasi:
#endif
                             // nilai salah = debu salah = pompa salah. Beda 0,3 V = beda 60 ug/m3
#ifndef SHARP_UG_PER_V
#define SHARP_UG_PER_V 200.0f
#endif
// Ambang tampilan BAIK/WASPADA/BAHAYA. Samakan dengan aturan node (high, danger_high) di dashboard.
#ifndef DUST_WARNING
#define DUST_WARNING 35.0f
#endif
#ifndef DUST_DANGER
#define DUST_DANGER  55.0f
#endif

// ================= ESP-NOW ke WATERSENSE =================
// Satu pasangan (peer) per node. Pairing lewat USB Serial 115200:  MAC  lalu  PAIR <MAC12> <KEY32> <KANAL>
#define ESPNOW_SEND_MS 220   // satu bacaan per 220 ms, berpindah kanal Wi-Fi 1..13 sampai WATERSENSE menangkapnya

// 4. Modul LoRa EByte E220 (J6) - UART1, mode transparan
#define LORA_RX_PIN  18  // <- TXD EByte
#define LORA_TX_PIN  17  // -> RXD EByte
#define LORA_AUX_PIN 16  // AUX (HIGH = idle, LOW = sibuk)
// M0 & M1 di skematik di-ground -> mode normal

// 5. TFT SPI (J7) -> pin didefinisikan di platformio.ini (build_flags):
//    CS=10, MOSI/SDA=12, SCK/SCL=13, DC=14, RST=11, BL=21

// ================= TIMING =================
const uint32_t SEND_INTERVAL_MS = 60000;   // gateway mengharapkan satu paket per 60 s (toleransi 5 s)
const uint32_t SEND_JITTER_MS   = 3000;    // geser acak 0-3 s agar node tidak terus bertabrakan di udara
const uint32_t SGP_INTERVAL_MS  = 1000;    // SGP30 wajib diukur tiap 1 s agar baseline internalnya benar
const uint32_t DHT_INTERVAL_MS  = 2500;    // DHT22 maksimal sekali per 2 s
const uint32_t DHT_MAX_AGE_MS   = 10000;   // bacaan DHT lebih tua dari ini dianggap tidak segar di layar/SGP30
const uint32_t DUST_INTERVAL_MS = 1000;    // Sharp GP2Y1010 dibaca tiap 1 s
const uint32_t SGP_RETRY_MS     = 30000;   // coba init ulang SGP30 bila gagal
const uint8_t  SGP_MAX_FAILS    = 10;      // gagal berturut-turut sebelum SGP30 dianggap hilang
const uint64_t BASELINE_FIRST_S = 12ULL * 3600;  // baseline SGP30 baru layak disimpan setelah 12 jam
const uint32_t BASELINE_SAVE_MS = 3600000;       // lalu disimpan tiap jam

// ================= OBJEK & VARIABEL =================
TFT_eSPI tft = TFT_eSPI();
Adafruit_SGP30 sgp;
DHT dht(DHTPIN, DHTTYPE);
Preferences prefs;
HardwareSerial LoRaSerial(1);

char bootId[9];         // acak per boot; gateway mereset history bila berubah
uint32_t seq = 0;       // nomor paket sejak boot; gateway mendeteksi paket hilang dari sini

float lastTemp = NAN, lastHum = NAN;
uint32_t lastDhtOkMs = 0;
bool dhtEverOk = false;

bool sgpReady = false;
bool sgpValid = false;  // pengukuran terakhir berhasil
uint16_t lastTvoc = 0, lastEco2 = 0;
uint8_t sgpFails = 0;

uint32_t baseSendMs, sendAtMs, lastSgpMs, lastDhtMs, lastSgpInitMs, lastBaselineSaveMs;
float lastDust = NAN;   // tegangan Vo terakhir (volt)

// Debu optik ug/m3 untuk layar & ESP-NOW: rata-rata bergerak ~10 detik dari bacaan Vo 1 Hz yang valid.
float dustRing[10];
uint8_t dustCount = 0, dustNext = 0;
float dustAvg = NAN;
uint32_t lastDustMs = 0, lastDustOkMs = 0;

// Akumulator rata-rata 1 menit untuk paket LoRa (direset setiap kali paket dikirim).
node::MinuteAccumulator minuteAvg;

// ESP-NOW ke WATERSENSE
Preferences linkPrefs;
localLink::Pair peer{};
localLink::Reading outReading{};
bool linkReady = false;
uint32_t lastLinkMs = 0;
node::ChannelHop linkHop;               // kanal WATERSENSE: dikunci setelah ACK
volatile int8_t linkSendResult = -1;    // diisi callback kirim ESP-NOW: 1 terkirim, 0 gagal

// ================= FUNGSI BANTU =================
uint64_t uptimeSeconds() {
  return esp_timer_get_time() / 1000000ULL;  // 64-bit, tidak wrap seperti millis()
}

bool due(uint32_t now, uint32_t at) {
  return (int32_t)(now - at) >= 0;  // aman saat millis() wrap
}

// Kelembapan absolut (mg/m3) untuk kompensasi SGP30, rumus dari datasheet Sensirion.
uint32_t absoluteHumidity(float temperature, float humidity) {
  const float gm3 = 216.7f * ((humidity / 100.0f) * 6.112f * expf((17.62f * temperature) / (243.12f + temperature))
                              / (273.15f + temperature));
  return (uint32_t)(1000.0f * gm3);
}

bool dhtFresh() {
  return dhtEverOk && millis() - lastDhtOkMs <= DHT_MAX_AGE_MS;
}

// ================= TAMPILAN TFT (portrait 128x160) =================
// Rotasi 0 = portrait. Bila gambar terbalik di casing, ganti ke 2.
#define SCREEN_ROTATION 0
// Angka besar memakai font 4 (26 px). Bila build_flags tidak memuat LOAD_FONT4, otomatis font 2.
#ifdef LOAD_FONT4
#define BIG_FONT 4
#else
#define BIG_FONT 2
#endif
const uint32_t UI_INTERVAL_MS = 1000;
const uint32_t TX_FLASH_MS    = 1500;
const uint64_t SGP_WARMUP_S   = 1200;  // sama dengan gateway: TVOC/eCO2 baru dipakai setelah 20 menit

const int W = 128;
const int CARD_X = 3, CARD_W = 122;
const int T_Y = 19, T_H = 45;   // kartu suhu
const int H_Y = 66, H_H = 45;   // kartu kelembapan
const int A_Y = 114, A_H = 35;  // kartu kualitas udara
const int F_Y = 152;            // footer
const int AIR_COLS = 3;         // eCO2, TVOC, DEBU

uint16_t cBg, cCard, cTrack, cLabel, cAccent, cAccentDim, cGood, cWarn, cBad, cCool, cOff;
uint32_t lastUiMs = 0, lastTxMs = 0;

void initPalette() {
  cBg        = tft.color565(6, 10, 22);
  cCard      = tft.color565(20, 28, 48);
  cTrack     = tft.color565(42, 52, 78);
  cLabel     = tft.color565(135, 150, 175);
  cAccent    = tft.color565(0, 190, 215);
  cAccentDim = tft.color565(0, 95, 110);
  cGood      = tft.color565(40, 210, 110);
  cWarn      = tft.color565(255, 185, 40);
  cBad       = tft.color565(255, 75, 75);
  cCool      = tft.color565(80, 160, 255);
  cOff       = tft.color565(85, 92, 110);
}

// Warna status. Ambang hanya untuk tampilan, bukan klasifikasi kesehatan resmi.
uint16_t tempColor(float t) { return t < 24 ? cCool : t <= 30 ? cGood : t <= 34 ? cWarn : cBad; }
uint16_t humColor(float h) { return (h >= 40 && h <= 70) ? cGood : (h >= 30 && h <= 80) ? cWarn : cBad; }
uint16_t eco2Color(uint16_t v) { return v < 800 ? cGood : v < 1500 ? cWarn : cBad; }
uint16_t tvocColor(uint16_t v) { return v < 220 ? cGood : v < 660 ? cWarn : cBad; }
uint16_t dustColor(float ugm3) { return ugm3 < DUST_WARNING ? cGood : ugm3 < DUST_DANGER ? cWarn : cBad; }

int airColX(int col) {
  return CARD_X + 6 + col * ((CARD_W - 12) / AIR_COLS);
}

void card(int y, int h, const char* label) {
  tft.fillRoundRect(CARD_X, y, CARD_W, h, 6, cCard);
  tft.setTextDatum(TL_DATUM);
  tft.setTextPadding(0);
  tft.setTextColor(cLabel, cCard);
  tft.drawString(label, CARD_X + 6, y + 4, 1);
}

void gauge(int y, float value, float lo, float hi, uint16_t color) {
  const int x = CARD_X + 6, w = CARD_W - 12;
  int fill = isnan(value) ? 0 : constrain((int)((value - lo) / (hi - lo) * w), 0, w);
  tft.fillRoundRect(x, y, w, 4, 2, cTrack);
  if (fill > 0) tft.fillRoundRect(x, y, max(fill, 4), 4, 2, color);
}

void thermometer(int x, int y, uint16_t color) {
  tft.fillRoundRect(x, y, 9, 20, 4, cTrack);
  tft.fillCircle(x + 4, y + 21, 6, cTrack);
  tft.fillRect(x + 3, y + 6, 3, 14, color);
  tft.fillCircle(x + 4, y + 21, 4, color);
}

void droplet(int x, int y, uint16_t color) {
  tft.fillCircle(x, y + 12, 7, color);
  tft.fillTriangle(x - 7, y + 11, x + 7, y + 11, x, y - 2, color);
  tft.fillCircle(x - 3, y + 12, 2, cCard);  // kilau
}

// Angka besar rata kiri + satuan kecil. Padding menghapus sisa angka lama tanpa fillScreen (anti-kedip).
void bigValue(int x, int y, const char* text, const char* unit, uint16_t color, bool degree) {
  tft.setTextDatum(TL_DATUM);
  tft.setTextColor(color, cCard);
  tft.setTextPadding(88);
  int w = tft.drawString(text, x, y, BIG_FONT);
  tft.setTextPadding(0);
  int ux = x + w + 3;
  if (degree) {
    tft.drawCircle(ux + 2, y + 4, 2, color);
    ux += 7;
  }
  tft.setTextColor(cLabel, cCard);
  tft.drawString(unit, ux, y + 2, 2);
}

void airValue(int col, const char* text, const char* unit, uint16_t color) {
  const int x = airColX(col), y = A_Y + 15;
  tft.setTextDatum(TL_DATUM);
  tft.setTextColor(color, cCard);
  tft.setTextPadding((CARD_W - 12) / AIR_COLS - 3);
  int w = tft.drawString(text, x, y, 2);
  tft.setTextPadding(0);
  // Tiga kolom terlalu sempit untuk "1680 ppm": satuan gas disembunyikan, satuan debu tetap.
  if (col == 2) {
    tft.setTextColor(cLabel, cCard);
    tft.drawString(unit, x + w + 3, y + 6, 1);
  }
}

void drawFrame() {
  tft.fillScreen(cBg);
  tft.fillRect(0, 0, W, 16, cAccent);
  tft.setTextDatum(ML_DATUM);
  tft.setTextPadding(0);
  tft.setTextColor(cBg, cAccent);
  tft.drawString("AEROSENSE", 4, 8, 2);
  tft.setTextDatum(MR_DATUM);
  tft.drawString(NODE_ID, W - 4, 8, 1);

  card(T_Y, T_H, "SUHU");
  card(H_Y, H_H, "KELEMBAPAN");
  card(A_Y, A_H, "");
  const char* labels[] = {"eCO2", "TVOC", "DEBU"};
  for (int col = 0; col < AIR_COLS; col++) {
    tft.setTextDatum(TL_DATUM);
    tft.setTextColor(cLabel, cCard);
    tft.drawString(labels[col], airColX(col), A_Y + 4, 1);
    if (col) tft.drawFastVLine(airColX(col) - 5, A_Y + 5, A_H - 10, cTrack);
  }
}

void drawFooter(uint32_t now) {
  char text[16];
  const uint64_t up = uptimeSeconds();
  // Lampu TX: hijau sesaat setelah paket dipancarkan.
  tft.fillCircle(6, F_Y + 3, 3, (lastTxMs && now - lastTxMs < TX_FLASH_MS) ? cGood : cAccentDim);
  tft.setTextDatum(TL_DATUM);
  tft.setTextPadding(40);
  if (up < SGP_WARMUP_S) {
    snprintf(text, sizeof(text), "SGP %um", (unsigned)((SGP_WARMUP_S - up + 59) / 60));
    tft.setTextColor(cWarn, cBg);
  } else {
    snprintf(text, sizeof(text), "TX #%lu", (unsigned long)(seq % 100000));
    tft.setTextColor(cLabel, cBg);
  }
  tft.drawString(text, 13, F_Y, 1);

  // Bar menuju paket berikutnya.
  int32_t remaining = max((int32_t)(sendAtMs - now), (int32_t)0);
  const int bx = 58, bw = 44;
  int fill = constrain(bw - (int)((int64_t)remaining * bw / (SEND_INTERVAL_MS + SEND_JITTER_MS)), 0, bw);
  tft.fillRoundRect(bx, F_Y + 2, bw, 4, 2, cTrack);
  if (fill > 3) tft.fillRoundRect(bx, F_Y + 2, fill, 4, 2, cAccent);

  snprintf(text, sizeof(text), "%lus", (unsigned long)((remaining + 999) / 1000));
  tft.setTextDatum(TR_DATUM);
  tft.setTextPadding(22);
  tft.setTextColor(cLabel, cBg);
  tft.drawString(text, W - 3, F_Y, 1);
}

void drawDashboard(uint32_t now) {
  char text[12];
  const bool th = dhtFresh();

  uint16_t color = th ? tempColor(lastTemp) : cBad;
  if (th) snprintf(text, sizeof(text), "%.1f", lastTemp);
  else snprintf(text, sizeof(text), "--");
  bigValue(CARD_X + 6, T_Y + 13, text, "C", color, true);
  thermometer(CARD_X + CARD_W - 17, T_Y + 6, th ? color : cOff);
  gauge(T_Y + T_H - 8, th ? lastTemp : NAN, 15, 45, color);

  color = th ? humColor(lastHum) : cBad;
  if (th) snprintf(text, sizeof(text), "%.0f", lastHum);
  else snprintf(text, sizeof(text), "--");
  bigValue(CARD_X + 6, H_Y + 13, text, "%", color, false);
  droplet(CARD_X + CARD_W - 13, H_Y + 9, th ? color : cOff);
  gauge(H_Y + H_H - 8, th ? lastHum : NAN, 0, 100, color);

  // Selama pemanasan SGP30 nilai ditampilkan abu-abu: gateway belum memakainya.
  const bool warm = uptimeSeconds() < SGP_WARMUP_S;
  if (sgpValid) snprintf(text, sizeof(text), "%u", lastEco2);
  else snprintf(text, sizeof(text), "--");
  airValue(0, text, "ppm", !sgpValid ? cBad : warm ? cLabel : eco2Color(lastEco2));
  if (sgpValid) snprintf(text, sizeof(text), "%u", lastTvoc);
  else snprintf(text, sizeof(text), "--");
  airValue(1, text, "ppb", !sgpValid ? cBad : warm ? cLabel : tvocColor(lastTvoc));

  // Debu optik ug/m3 (rata-rata ~10 s). "--" bila Sharp rusak/tidak masuk akal: layar tidak mengarang angka.
  const bool dustOk = dustCount > 0 && isfinite(dustAvg);
  snprintf(text, sizeof(text), "%.0f", dustAvg);
  airValue(2, dustOk ? text : "--", "ug", dustOk ? dustColor(dustAvg) : cOff);

  drawFooter(now);
}

// ================= SENSOR =================
float readDustVoltage() {
  uint32_t sum = 0;
  for (int i = 0; i < SHARP_PULSES; i++) {
    digitalWrite(SHARP_LED_PIN, HIGH);  // LED IR ON (active HIGH via NPN BC547)
    delayMicroseconds(280);
    sum += analogReadMilliVolts(SHARP_VO_PIN);
    delayMicroseconds(40);
    digitalWrite(SHARP_LED_PIN, LOW);   // LED IR OFF
    delayMicroseconds(9680);
  }
  return sum / (1000.0f * SHARP_PULSES) * SHARP_DIVIDER;
}

// Satu bacaan debu per detik. Bacaan di luar rentang masuk akal mengosongkan rata-rata 10 s, sehingga layar
// kembali "--" dan ESP-NOW berhenti (WATERSENSE menghentikan sesi lokal setelah 12 detik tanpa data).
void readDust() {
  lastDust = readDustVoltage();
  const float ug = node::sharpDust(lastDust, SHARP_ZERO_V, SHARP_UG_PER_V);
  if (!isfinite(ug)) {
    dustCount = dustNext = 0;
    dustAvg = NAN;
    return;
  }
  dustRing[dustNext] = ug;
  dustNext = (dustNext + 1) % 10;
  if (dustCount < 10) dustCount++;
  float sum = 0;
  for (uint8_t i = 0; i < dustCount; i++) sum += dustRing[i];
  dustAvg = sum / dustCount;
  lastDustOkMs = millis();
  minuteAvg.addDustVo(lastDust);
}

// ESP-NOW: hanya debu optik nyata dan segar.
void sendToSprinkler(uint32_t now) {
  if (!linkReady || now - lastLinkMs < ESPNOW_SEND_MS) return;
  lastLinkMs = now;
  if (!node::dustMayBeSent(dustAvg, dustCount, lastDustOkMs ? now - lastDustOkMs : UINT32_MAX)) return;
  // WATERSENSE mengikuti kanal router bila online: kanal 1..13 digilir sampai WATERSENSE membalas (ACK),
  // lalu node menetap di kanal itu sampai 8 kiriman berturut-turut gagal.
  if (linkSendResult >= 0) {
    linkHop.result(linkSendResult == 1);
    linkSendResult = -1;
  } else if (outReading.sequence) {
    linkHop.result(false);  // kiriman sebelumnya tidak pernah dilaporkan
  }
  const uint8_t channel = linkHop.next();
  bool queued = false;
  if (esp_wifi_set_channel(channel, WIFI_SECOND_CHAN_NONE) == ESP_OK) {
    outReading.dust = dustAvg;
    ++outReading.sequence;
    queued = localLink::sign(peer, outReading) &&
             esp_now_send(peer.mac, reinterpret_cast<const uint8_t*>(&outReading), sizeof(outReading)) == ESP_OK;
  }
  if (!queued) linkSendResult = 0;
}

// ================= ESP-NOW CALLBACK =================
// Berjalan di task Wi-Fi: singkat, tanpa Serial/LoRa.
void onLinkSent(const uint8_t* mac, esp_now_send_status_t status) {
  if (mac && !memcmp(mac, peer.mac, 6)) linkSendResult = status == ESP_NOW_SEND_SUCCESS ? 1 : 0;
}

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void espNowSent(const esp_now_send_info_t* info, esp_now_send_status_t status) { onLinkSent(info ? info->des_addr : nullptr, status); }
#else
void espNowSent(const uint8_t* mac, esp_now_send_status_t status) { onLinkSent(mac, status); }
#endif

void initSgp() {
  lastSgpInitMs = millis();
  sgpReady = sgp.begin(&Wire);
  sgpFails = 0;
  if (!sgpReady) {
    Serial.println("[ERROR] SGP30 tidak terdeteksi!");
    return;
  }
  // Pulihkan baseline terakhir agar tidak belajar ulang 12 jam setiap reboot.
  // Datasheet: baseline yang tersimpan lebih dari 7 hari (node mati lama) sebaiknya tidak dipakai.
  uint16_t eco2Base = prefs.getUShort("eco2b", 0), tvocBase = prefs.getUShort("tvocb", 0);
  if (eco2Base && tvocBase) {
    sgp.setIAQBaseline(eco2Base, tvocBase);
    Serial.printf("[OK] SGP30 siap, baseline dipulihkan eCO2=0x%04X TVOC=0x%04X\n", eco2Base, tvocBase);
  } else {
    Serial.println("[OK] SGP30 siap, baseline baru (butuh 12 jam).");
  }
}

void measureSgp() {
  if (!sgpReady) {
    sgpValid = false;
    if (millis() - lastSgpInitMs >= SGP_RETRY_MS) initSgp();
    return;
  }
  if (dhtFresh()) sgp.setHumidity(absoluteHumidity(lastTemp, lastHum));
  if (sgp.IAQmeasure()) {
    lastTvoc = sgp.TVOC;
    lastEco2 = sgp.eCO2;
    sgpValid = true;
    sgpFails = 0;
    minuteAvg.addSgp(lastTvoc, lastEco2);
  } else {
    sgpValid = false;
    if (++sgpFails >= SGP_MAX_FAILS) sgpReady = false;
  }
}

void saveSgpBaseline() {
  uint16_t eco2Base, tvocBase;
  if (sgpReady && sgp.getIAQBaseline(&eco2Base, &tvocBase)) {
    prefs.putUShort("eco2b", eco2Base);
    prefs.putUShort("tvocb", tvocBase);
    Serial.printf("[INFO] Baseline SGP30 disimpan eCO2=0x%04X TVOC=0x%04X\n", eco2Base, tvocBase);
  }
}

void readDht() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t) && !isnan(h)) {
    lastTemp = t;
    lastHum = h;
    lastDhtOkMs = millis();
    dhtEverOk = true;
    minuteAvg.addDht(t, h);
  }
}

// ================= TRANSMISI =================
void sendPacket() {
  // JSON satu baris dengan nama pendek yang dikenali gateway (Pi, run.py ALIASES):
  // n=node_id, b=boot_id, s=seq, u=uptime_s, dv=dust_v, voc=tvoc_ppb, e=eco2_ppm, t=temperature_c, rh=humidity_rh.
  // Setiap nilai adalah RATA-RATA dari seluruh bacaan valid selama jendela ~60 detik terakhir.
  // Sensor tanpa bacaan valid selama jendela tersebut dikirim null, bukan 0.
  const uint16_t nDv = minuteAvg.dustCount;
  const uint16_t nSgp = minuteAvg.sgpCount;
  const uint16_t nDht = minuteAvg.dhtCount;
  const node::Fields fields = minuteAvg.toFields(NODE_ID, bootId, seq, uptimeSeconds());
  minuteAvg.reset();

  char payload[192];
  size_t len = node::buildPacket(payload, sizeof(payload), fields);

  // Tunggu modul idle (AUX HIGH), maksimal 500 ms.
  uint32_t t0 = millis();
  while (digitalRead(LORA_AUX_PIN) == LOW && millis() - t0 < 500) {
    delay(1);
  }
  LoRaSerial.println(payload);
  Serial.printf("[PANCAR LoRa #%lu] %u byte (avg n: dv=%u sgp=%u dht=%u) -> %s\n",
                (unsigned long)seq, (unsigned)len, nDv, nSgp, nDht, payload);

  // Diagnosa E220: saat modul menerima data UART lalu memancarkannya, AUX turun LOW sampai selesai.
  // Bila AUX tidak pernah LOW, data dari ESP32 tidak sampai ke modul (RXD, VCC, GND, M0/M1, atau AUX).
  uint32_t t1 = millis(), lowAt = 0;
  bool sawLow = false;
  while (millis() - t1 < 1000) {
    if (digitalRead(LORA_AUX_PIN) == LOW) {
      if (!sawLow) lowAt = millis();
      sawLow = true;
    } else if (sawLow) {
      break;
    }
    delay(1);
  }
  if (sawLow) {
    Serial.printf("[LoRa] E220 memancar (AUX LOW %lu ms)\n", (unsigned long)(millis() - lowAt));
  } else {
    Serial.println("[PERINGATAN] AUX E220 tidak turun: modul tidak menerima data dari ESP32. "
                   "Cek GPIO17->RXD, VCC, GND, M0/M1 ke GND, AUX->GPIO16.");
  }

  lastTxMs = millis();
  seq++;
}

// ================= SETUP =================
void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("\n==============================================");
  Serial.println("   AEROSENSE NODE " NODE_ID " - INISIALISASI SISTEM");
  Serial.println("==============================================");

  snprintf(bootId, sizeof(bootId), "%08lx", (unsigned long)esp_random());
  Serial.printf("[INFO] boot_id=%s\n", bootId);

  // Pin Sharp (driver NPN BC547: LOW = OFF, HIGH = ON)
  pinMode(SHARP_LED_PIN, OUTPUT);
  digitalWrite(SHARP_LED_PIN, LOW);   // LED OFF (idle)
  pinMode(SHARP_VO_PIN, INPUT);
  analogSetPinAttenuation(SHARP_VO_PIN, ADC_11db);  // range ~0-3.1 V

  // UART LoRa (default E220 9600 8N1)
  LoRaSerial.begin(9600, SERIAL_8N1, LORA_RX_PIN, LORA_TX_PIN);
  pinMode(LORA_AUX_PIN, INPUT);

  prefs.begin("aerosense", false);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setTimeOut(50);

  // TFT: splash dengan status tiap sensor, lalu dashboard
  tft.init();
  tft.setRotation(SCREEN_ROTATION);
  initPalette();
  splash::begin(tft);   // logo web; sensor dinyalakan sementara logo tampil

  initSgp();
  splash::status(tft, 0, "SGP30", sgpReady ? "OK" : "ERR", sgpReady ? splash::State::Ok : splash::State::Bad);

  dht.begin();
  delay(2000);  // DHT22 butuh ~2 detik sebelum bacaan pertama
  readDht();
  splash::status(tft, 1, "DHT22", dhtEverOk ? "OK" : "CEK", dhtEverOk ? splash::State::Ok : splash::State::Bad);
  Serial.println(dhtEverOk ? "[OK] AM2302 siap." : "[ERROR] AM2302 belum terbaca.");

  bool loraIdle = digitalRead(LORA_AUX_PIN) == HIGH;
  Serial.println(loraIdle ? "[OK] LoRa E220 siap (AUX HIGH)." : "[PERINGATAN] LoRa E220 AUX LOW: modul sibuk, tanpa daya, atau AUX tidak tersambung.");
  splash::status(tft, 2, "LoRa", loraIdle ? "OK" : "BUSY", loraIdle ? splash::State::Ok : splash::State::Warn);

  readDust();
  const bool sharpOk = dustCount > 0;
  splash::status(tft, 3, "Sharp", sharpOk ? "OK" : "CEK", sharpOk ? splash::State::Ok : splash::State::Bad);
  Serial.printf("[%s] Sharp Vo=%.3f V (SHARP_ZERO_V %.3f V) -> %s\n", sharpOk ? "OK" : "ERROR", lastDust, (double)SHARP_ZERO_V,
                sharpOk ? "debu valid" : "di luar 0,10-4,20 V: dv null, ESP-NOW diam");

  // ESP-NOW: radio Wi-Fi hanya mode STA untuk ESP-NOW. Tidak pernah WiFi.begin(): node tidak butuh internet.
  linkPrefs.begin("aero-local", false);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  const bool espNowUp = esp_now_init() == ESP_OK;
  linkReady = espNowUp && localLink::load(linkPrefs, peer) && localLink::add(peer);
  if (linkReady) linkHop.startAt(peer.channel);
  if (espNowUp) {
    esp_now_register_send_cb(espNowSent);
  }
  outReading.magic = localLink::MAGIC;
  outReading.boot = esp_random();
  strlcpy(outReading.node, NODE_ID, sizeof(outReading.node));
  splash::status(tft, 4, "ESP-NOW", linkReady ? "PAIRED" : "BELUM", linkReady ? splash::State::Ok : splash::State::Warn);
  Serial.printf("[%s] ESP-NOW STA MAC %s | %s\n", linkReady ? "OK" : "INFO", WiFi.macAddress().c_str(),
                linkReady ? "paired" : "unpaired (kirim MAC lalu PAIR <MAC12> <KEY32> <KANAL> lewat Serial)");
  delay(1500);
  drawFrame();

  uint32_t now = millis();
  lastSgpMs = lastDhtMs = lastDustMs = lastBaselineSaveMs = now;
  baseSendMs = now + 5000;  // paket pertama setelah DHT/SGP sempat terbaca
  sendAtMs = baseSendMs + esp_random() % SEND_JITTER_MS;
  drawDashboard(now);
  esp_task_wdt_init(30, true);
  esp_task_wdt_add(NULL);
  Serial.println("[OK] Semua periferal aktif. Paket rata-rata tiap 60 detik.\n");
}

// ================= LOOP UTAMA =================
void loop() {
  esp_task_wdt_reset();
  uint32_t now = millis();

  if (now - lastSgpMs >= SGP_INTERVAL_MS) {
    if (now - lastSgpMs >= 2 * SGP_INTERVAL_MS) lastSgpMs = now;
    else lastSgpMs += SGP_INTERVAL_MS;
    measureSgp();
  }

  if (now - lastDhtMs >= DHT_INTERVAL_MS) {
    lastDhtMs = now;
    readDht();
  }

  if (now - lastDustMs >= DUST_INTERVAL_MS) {
    lastDustMs = now;
    readDust();
  }

  localLink::console(linkPrefs);   // Serial: MAC, PAIR <MAC12> <KEY32> <KANAL>
  sendToSprinkler(now);

  if (uptimeSeconds() >= BASELINE_FIRST_S && now - lastBaselineSaveMs >= BASELINE_SAVE_MS) {
    lastBaselineSaveMs = now;
    saveSgpBaseline();
  }

  if (due(now, sendAtMs)) {
    sendPacket();
    // Jadwal tetap 60 s dari baseSendMs, ditambah jitter baru: jarak antarpaket 57-63 s.
    baseSendMs += SEND_INTERVAL_MS;
    sendAtMs = baseSendMs + esp_random() % SEND_JITTER_MS;
    lastUiMs = 0;  // perbarui layar segera (lampu TX, nomor paket)
  }

  if (lastUiMs == 0 || millis() - lastUiMs >= UI_INTERVAL_MS) {
    lastUiMs = millis();
    drawDashboard(lastUiMs);
  }
}
