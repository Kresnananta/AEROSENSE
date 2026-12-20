# Makefile untuk AEROSENSE Node Firmware (ESP32-S3)
# Menjalankan PlatformIO lewat python.exe -m platformio (menghindari blokir wrapper pio.exe di Windows).
#
# Contoh pemakaian:
#   make build
#   make ports
#   make upload PORT=COM5
#   make monitor PORT=COM5
#   make flash PORT=COM5

ifeq ($(OS),Windows_NT)
  PIO_PY ?= $(subst \,/,$(USERPROFILE))/.platformio/penv/Scripts/python.exe
else
  PIO_PY ?= $(HOME)/.platformio/penv/bin/python
endif

PIO := "$(PIO_PY)" -m platformio
ENV ?= esp32-s3-devkitc-1
BAUD ?= 115200

ifneq ($(strip $(PORT)),)
  UPLOAD_PORT_FLAG := --upload-port $(PORT)
  MONITOR_PORT_FLAG := --port $(PORT)
endif

.PHONY: help build upload monitor flash ports clean test

help:
	@echo AEROSENSE Node Firmware (ESP32-S3) - Target Make:
	@echo   make build                 - Compile firmware ($(ENV))
	@echo   make upload [PORT=COMx]    - Build dan flash ke ESP32-S3
	@echo   make monitor [PORT=COMx]   - Buka Serial Monitor ($(BAUD) baud)
	@echo   make flash [PORT=COMx]     - Upload lalu langsung buka Serial Monitor
	@echo   make ports                 - Lihat daftar port serial/COM yang terdeteksi
	@echo   make clean                 - Hapus hasil build (.pio/build)
	@echo   make test                  - Compile unit test host (node_packet_test.cpp)

build:
	$(PIO) run -e $(ENV)

upload:
	$(PIO) run -e $(ENV) -t upload $(UPLOAD_PORT_FLAG)

monitor:
	$(PIO) device monitor -e $(ENV) -b $(BAUD) $(MONITOR_PORT_FLAG)

flash: upload monitor

ports:
	$(PIO) device list

clean:
	$(PIO) run -e $(ENV) -t clean

ifeq ($(OS),Windows_NT)
  TEST_BIN := tools/node_packet_test.exe
  RUN_TEST := tools\node_packet_test.exe
else
  TEST_BIN := tools/node_packet_test
  RUN_TEST := ./tools/node_packet_test
endif

test:
	g++ -std=c++17 -Wall -Wextra -I include tools/node_packet_test.cpp -o $(TEST_BIN)
	$(RUN_TEST)
