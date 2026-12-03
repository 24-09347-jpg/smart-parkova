PARKOVA COMPLETE CODE PACKAGE
============================

FILES
-----
index.html          Website structure
style.css           Website design and responsive layout
script.js           Firebase live dashboard, parking map, reservations, reports, CSV
PARKOVA_ESP32.ino   ESP32 firmware for five HC-SR04 sensors, two IR sensors, two servos, LCD, Firebase

IMPORTANT LIMITATION
--------------------
The web files can be checked for syntax and matching HTML element IDs, but the actual sensors, servos,
Wi-Fi and Firebase connection must be tested with your physical prototype. Do not present the hardware
as fully tested until it has been powered and observed working.

ESP32 PIN ASSIGNMENTS
---------------------
HC-SR04 Motorcycle M1: TRIG GPIO16, ECHO GPIO34
HC-SR04 Car C1:        TRIG GPIO17, ECHO GPIO35
HC-SR04 Car C2:        TRIG GPIO18, ECHO GPIO36 (VP)
HC-SR04 EV E1:         TRIG GPIO19, ECHO GPIO39 (VN)
HC-SR04 PWD P1:        TRIG GPIO23, ECHO GPIO32
Entrance IR OUT:       GPIO27 (active LOW)
Exit IR OUT:           GPIO33 (active LOW)
Entry servo signal:    GPIO25
Exit servo signal:     GPIO26
LCD SDA:               GPIO21
LCD SCL:               GPIO22

POWER / SAFETY
--------------
1. Each HC-SR04 ECHO is 5V. Do NOT connect ECHO directly to ESP32.
   For EACH sensor: ECHO -> 1k resistor -> ESP32 GPIO node -> 2k resistor -> GND.
2. Power the two servos from a separate regulated 5V supply with enough current.
   Join the servo supply GND to ESP32 GND. Do not power servos from ESP32 3V3.
3. ESP32 can be powered from a good 5V phone charger through its USB port.
4. Avoid connecting two separate +5V supplies together.
5. Confirm the IR module output is 3.3V-safe before connecting to ESP32. If it outputs 5V,
   use a level shifter or divider. Set the module output logic so LOW means detection.
6. If LCD backpack is powered at 5V, verify its SDA/SCL pull-ups are not pulling ESP32 pins to 5V;
   use an I2C level shifter if necessary.

ARDUINO IDE LIBRARIES
---------------------
Install these libraries using Library Manager:
- ArduinoJson (version 6 or 7)
- ESP32Servo
- LiquidCrystal_I2C
Also install/select the ESP32 board package by Espressif Systems.

BEFORE UPLOADING
----------------
1. Open PARKOVA_ESP32.ino.
2. Replace YOUR_WIFI_NAME and YOUR_WIFI_PASSWORD with your Wi-Fi credentials.
3. Select your ESP32 Dev Module / ESP32 DevKit V1 board and the correct COM port.
4. Upload, then open Serial Monitor at 115200 baud.
5. Watch for Wi-Fi connected, Firebase anonymous sign-in successful, and Firebase updated: M1/C1/C2/E1/P1.

FIREBASE CONSOLE
----------------
Project: smartpark-iot-47150
Realtime Database URL:
https://smartpark-iot-47150-default-rtdb.asia-southeast1.firebasedatabase.app
Data path written by ESP32:
parking/slots/M1
parking/slots/C1
parking/slots/C2
parking/slots/E1
parking/slots/P1

Enable Authentication > Sign-in method > Anonymous.
The RTDB rules must allow authenticated users to read/write parking/slots and parking/reservations.
For a classroom prototype, authenticated-only rules are safer than public read/write. Do not publish
open test rules permanently.

WEBSITE SETUP
--------------
1. Keep index.html, style.css and script.js in the SAME folder.
2. Open the folder in VS Code.
3. Run index.html using the Live Server extension (do not rely on opening it as file://).
4. Open browser Developer Tools > Console if the page says Firebase authentication/connection error.
5. The dashboard will remain gray / show No sensor data until the ESP32 actually writes slot records.

HOW THE READING WORKS
---------------------
- Distance <= 10 cm: Occupied (red)
- Distance > 10 cm: Available (green)
- No echo / invalid reading: Unknown (gray)
- Website listens to parking/slots and updates dashboard, prototype-matched map, slot list,
  recent activity, reports and CSV export.
- Reservation records are saved separately at parking/reservations.

GATE BEHAVIOR
-------------
- Entrance IR (GPIO27) opens only the entry servo and only when at least one slot is reported available.
- Exit IR (GPIO33) opens only the exit servo.
- Both gates close after about 2.2 seconds independently.

NOT INCLUDED / NEEDS PHYSICAL VERIFICATION
------------------------------------------
The firmware above does not drive the four SN74LS95N LED shift-register ICs. Their exact serial
mode/pin behavior must be verified against the actual SN74LS95N datasheet and the existing wiring
before adding LED control. Do not assume SN74LS95N is interchangeable with 74HC595.

Firebase HTTPS requests currently use setInsecure() to simplify prototype connectivity. This skips
server certificate validation and is not recommended for a production deployment.

SUGGESTED TEST RTDB RULES
-------------------------
These rules require Firebase Authentication. Anonymous sign-in counts as authenticated.
Use Firebase Console > Realtime Database > Rules, then publish:

{
  "rules": {
    "parking": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}

These are broad prototype rules for the parking subtree. For a public deployment, add stricter
validation and authorization; do not leave public unauthenticated read/write enabled.
