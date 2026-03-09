# Setup instructions

The following services need to run on host

## Mosquitto

`sudo apt-get install mosquitto`

## zigbee2mqtt

https://www.zigbee2mqtt.io/guide/installation/01_linux.html

Configuration:
```
version: 4
mqtt:
  base_topic: zigbee2mqtt
  server: mqtt://localhost:1883
serial:
  adapter: ezsp
  port: >-
    /dev/serial/by-id/usb-Nabu_Casa_Home_Assistant_Connect_ZBT-1_1eb3de196df7ed11b2103972024206e6-if00-port0
  rtscts: true
frontend:
  enabled: true
  port: 8085
homeassistant:
  enabled: false
devices:
  '0xd87a3bfffe012546':
    friendly_name: shelf_lamp
  '0xd44867fffe02b359':
    friendly_name: standing_lamp
  '0x44e2f8fffe067a3d':
    friendly_name: window_lamp
```


## Home assistant (This service)

To build for upload run `pnpm prod`

Copy bundle to host `scp build/home_assistant.js USER@HOST:/opt/home-assistant/index.js`

To autorun copy homeassistant.service to `/etc/systemd/system/homeassistant.service`
