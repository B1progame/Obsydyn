# DualSense and DualShock 4 over HID: what Obsydyn writes and reads

Written for the controller work (`app/src-tauri/src/pad.rs`, `battery.rs`, `remap.rs`). Everything below is taken from open implementations. None of it has been run against a real pad in this session: the report builders and parsers are unit-tested against the layouts below, not against hardware.

## Sources

- Linux kernel, `drivers/hid/hid-playstation.c` (struct `dualsense_output_report_common`, `dualsense_input_report`, `dualshock4_*`, the `DS_OUTPUT_VALID_FLAG*` constants, battery decoding). The main reference; its layouts are what the code follows.
- `dualsensectl` by nowrep (https://github.com/nowrep/dualsensectl): player light masks, the adaptive trigger effect bytes (`trigger_off`, `trigger_set_weapon`, `trigger_set_feedback`, `trigger_set_vibration`).
- Nielk1's DualSense trigger effect notes ("DualSense Adaptive Trigger" gist and the DualSenseX documentation): the trigger modes (0x01 rigid, 0x02 pulse, 0x05 off, 0x21 feedback, 0x25 weapon, 0x26 vibration, 0x27 bow).
- DS4Windows wiki and source (https://github.com/Ryochan7/DS4Windows): the DualShock 4 output report with the CRC32 over Bluetooth, battery nibble, touchpad.
- Sony hardware descriptors as documented by the Linux driver: vendor 0x054C, products 0x0CE6 (DualSense), 0x0DF2 (DualSense Edge), 0x05C4 and 0x09CC (DualShock 4).

## Bluetooth versus USB

| | USB | Bluetooth |
|---|---|---|
| DualSense output report | id `0x02`, 48 bytes written (the driver uses 63) | id `0x31`, 78 bytes |
| Header | the report id | `0x31`, a counter in the high nibble of byte 1, tag `0x10` in byte 2 |
| Common part starts at | byte 1 | byte 3 |
| Checksum | none | CRC32 (zlib polynomial) of `0xA2` followed by the first 74 bytes, stored little endian in bytes 74 to 77 |
| DualSense input report | id `0x01`, 64 bytes | id `0x31`, 78 bytes (Windows may pad it). The pad sends the short id `0x01` report until its feature report `0x05` is read once |
| DualShock 4 output report | id `0x05`, 32 bytes | id `0x11`, 78 bytes, byte 1 `0xC0` (HID and CRC flags), common part from byte 3, same CRC32 |

The CRC seed byte `0xA2` is the Bluetooth "output report" header that the host stack adds. The test `crc32(b"123456789") == 0x63da9f12` pins the algorithm to the standard zlib CRC32.

## DualSense output report, common part

Offsets are inside the common part; add 1 (USB) or 3 (Bluetooth) for the byte in the report.

| Offset | Field | Used for |
|---|---|---|
| 0 | `valid_flag0` | bit 0 compatible vibration, bit 1 haptics select (both set to rumble), bit 2 right trigger effect, bit 3 left trigger effect |
| 1 | `valid_flag1` | bit 0 mute LED, bit 2 light bar, bit 3 release the LEDs back to the pad, bit 4 player lights |
| 2 | motor right (weak) | rumble |
| 3 | motor left (strong) | rumble |
| 8 | mute button LED | 0 off, 1 on |
| 10 to 20 | right trigger effect, 11 bytes | mode byte, then its settings |
| 21 to 31 | left trigger effect, 11 bytes | same |
| 38 | `valid_flag2` | bit 1 light bar setup, bit 2 improved rumble emulation (firmware 2.24 and later) |
| 41 | `lightbar_setup` | 0x02 fades the default blue out so the written colour shows |
| 43 | player lights | five bits |
| 44 to 46 | light bar red, green, blue | |

Player lights for player 1 to 5: `0x04`, `0x0A`, `0x15`, `0x1B`, `0x1F` (centre light, then pairs outwards).

Each field only takes effect when its valid flag is set, so Obsydyn builds one report per change and never resends fields that did not change. Turning a light feature off sends a "release LEDs" report first, then sets the features that stay on.

## Adaptive triggers

An effect is 11 bytes: the mode and up to ten parameter bytes. Obsydyn only uses:

- off: `0x05` and zeros.
- "weapon" `0x25`: byte 1 and 2 are a 16 bit mask with the start zone and the end zone set (zones 4 and 5 here: `0x0030`), byte 3 is the strength minus one. It puts a thin wall in the travel that gives way, which feels like a soft click.

Status: the byte positions come from dualsensectl and Nielk1's notes, from memory of those sources and not checked against a pad here. This is the least certain part, which is why "Trigger click" is off by default.

## DualSense input report

Offsets for USB (add 1 for Bluetooth `0x31`):

- 1 to 4 left and right stick (0 to 255, 128 is the centre), 5 and 6 L2 and R2.
- 8: D-pad as a clock position in the low nibble (0 up, 2 right, 4 down, 6 left, 8 none), square, cross, circle, triangle in the high nibble (`0x10`, `0x20`, `0x40`, `0x80`).
- 9: L1, R1, L2, R2, create, options, L3, R3.
- 10: PS button `0x01`, touchpad press `0x02`, mute button `0x04`.
- 16 to 27 gyro and accelerometer, 33 to 40 two touch points, 53 status.

Battery: low nibble of the status byte is the charge in steps of ten percent (`n * 10 + 5`, at most 100); the high nibble is 0 discharging, 1 charging, 2 full, 0xA and above are errors (the driver treats them as unknown). DualShock 4: status byte at 30 (USB) or 32 (Bluetooth); low nibble 0 to 8 on battery (times 100 divided by 8), 0 to 10 on the cable, 11 full; bit 4 says the cable is plugged in.

## Xbox controllers

`XInputGetBatteryInformation` gives only a type (none, wired, alkaline, rechargeable, unknown) and four levels (empty, low, medium, full). Obsydyn shows 5, 15, 50 and 100 percent for them; "low" counts as the 20 percent warning and "empty" as the 10 percent one.

## Linux

`/sys/class/power_supply/*` lists controllers with `type` Battery and `scope` Device (the kernel's own `ps-controller-battery-*` for DualSense, `sony_controller_battery_*` for DualShock 4, plus xpadneo and xone). `capacity` is 0 to 100 and `status` says Charging, Discharging or Full. The PC's own battery has scope System and is skipped.

## Touchpad as a mouse

The touchpad is 1920 by 1080 units (DualShock 4: 1920 by 943). Obsydyn turns finger movement into the same messages the phone controller sends (`cursor.rs`): the move goes through the same acceleration, a short tap is a left click, a press of the pad is the left button held, two fingers scroll. On Windows the messages go through `SendInput`.

## Mute button

The pad reports the mute button as a plain bit (see above) and does not change its own light. Obsydyn toggles the default capture device's mute (Windows `IAudioEndpointVolume`, elsewhere `pactl set-source-mute`) and writes the light to match.

## What is verified

- Unit tests: output report bytes and CRC (USB and Bluetooth, DualSense and DualShock 4), player light masks, change tracking, input report parsing (buttons, sticks, touch press, mute), battery decoding for both pads, XInput steps, Linux sysfs entries, the warning logic, and the touchpad mouse.
- Not run against a real DualSense or DualShock 4, so byte positions of the trigger effect and the "release LEDs" flag are the ones to check first if something does not light up.
