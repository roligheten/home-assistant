# Setup instructions

The following services need to run on host

## Mosquitto

`sudo apt-get install mosquitto`

## zigbee2mqtt

https://www.zigbee2mqtt.io/guide/installation/01_linux.html

## Home assistant (This service)

To build for upload run `pnpm prod`

Copy bundle to host `scp build/home_assistant.js USER@HOST:/opt/home-assistant/index.js`

To autorun copy homeassistant.service to `/etc/systemd/system/homeassistant.service`
