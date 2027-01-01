#!/bin/sh
# Simulated board. It registers once with a one-time code, like the firmware does, and then publishes
# one message per sensor with its GPS position in "meta". See docs/DEMO_DEVICE.md.

set -eu
umask 077

INTERVAL_SECONDS="${PUBLISH_INTERVAL_SECONDS:-15}"
MQTT_HOST="${MQTT_HOST:-vernemq}"
MQTT_PORT="${MQTT_PORT:-1883}"
MQTT_CA_FILE="${MQTT_CA_FILE:-}"
PROVISIONING_TOKEN="${PROVISIONING_TOKEN:-}"
API_URL="${API_URL:-}"
API_URL="${API_URL%/}"
DATA_DIR="${DATA_DIR:-/data}"

# mosquitto_pub reads its options from this file, so the password is not in the process list.
export XDG_CONFIG_HOME="${DATA_DIR}"
CREDENTIALS="${DATA_DIR}/mosquitto_pub"

log() { echo "[demo-device] $*"; }
fail() { log "ERROR: $*" >&2; exit 1; }

# The backend knows a board by its MAC address, so this one stays the same after a restart.
hardware_id() {
  if [ ! -s "${DATA_DIR}/hardware_id" ]; then
    od -An -N5 -tx1 /dev/urandom | awk '{ printf "02:%s:%s:%s:%s:%s\n", $1, $2, $3, $4, $5 }' > "${DATA_DIR}/hardware_id"
  fi
  cat "${DATA_DIR}/hardware_id"
}

register() {
  [ -n "${API_URL}" ] || fail "set DEMO_API_URL to the backend address"
  hardware="$(hardware_id)"

  # The API may use the same private certificate authority as the broker.
  cat /etc/ssl/certs/ca-certificates.crt ${MQTT_CA_FILE:+"${MQTT_CA_FILE}"} > /tmp/ca.pem
  status="$(TOKEN="${PROVISIONING_TOKEN}" HARDWARE="${hardware}" jq -n '{hardwareId: env.HARDWARE, provisioningToken: env.TOKEN}' |
    curl --silent --show-error --max-time 20 --cacert /tmp/ca.pem --header 'Content-Type: application/json' --data @- \
      --output /tmp/response.json --write-out '%{http_code}' "${API_URL}/api/v1/devices/register")" || fail "no connection to ${API_URL}"
  [ "${status}" = 201 ] || fail "registration refused (HTTP ${status}): $(jq -r '.error? // empty' /tmp/response.json 2>/dev/null | head -c 300)"

  jq -er '.deviceId' /tmp/response.json > "${DATA_DIR}/device_id"
  jq -er '.mqtt | "-u \(.username // error("no username"))\n-i \(.clientId // error("no client id"))\n-P \(.password // error("no password"))"' \
    /tmp/response.json > "${CREDENTIALS}.new" || fail "the registration answer has no broker credentials"
  mv "${CREDENTIALS}.new" "${CREDENTIALS}"
  rm -f /tmp/response.json
  log "registered ${hardware} as $(cat "${DATA_DIR}/device_id")"
}

if [ -s "${CREDENTIALS}" ]; then
  DEVICE_ID="$(cat "${DATA_DIR}/device_id")"
elif [ -n "${PROVISIONING_TOKEN}" ]; then
  register
  DEVICE_ID="$(cat "${DATA_DIR}/device_id")"
elif [ -n "${MQTT_CA_FILE}" ]; then
  fail "this broker needs a registered device. Create a code in the dashboard (Management, Add device) and start again with DEMO_PROVISIONING_TOKEN and DEMO_API_URL"
else
  DEVICE_ID="${DEVICE_ID:-demo-device-1}"
  log "no code given, connecting without a password"
fi

STARTED_AT="$(date +%s)"
IP_ADDRESS="$(hostname -i | awk '{ print $1 }')"

# Values follow slow waves with a little noise: one hour is a whole "day", so limits are crossed while you watch.
readings() {
  awk -v device="${DEVICE_ID}" -v now="$(date +%s)" -v started="${STARTED_AT}" -v ip="${IP_ADDRESS}" \
    -v lat="${GPS_LAT:-44.756}" -v lon="${GPS_LON:-19.214}" -v seed="$(od -An -N3 -tu4 /dev/urandom)" '
    function noise(size) { return (rand() * 2 - 1) * size }
    function send(sensor, value) {
      printf "{\"deviceId\":\"%s\",\"sensorId\":\"%s\",\"timestamp\":%d,\"version\":1,\"meta\":%s,\"sensors\":{\"%s\":%.1f}}\n", device, sensor, now, meta, sensor, value
    }
    BEGIN {
      srand(seed)
      day = sin(now % 3600 / 3600 * 6.283185)
      # A GPS module is never perfectly still: about one meter.
      meta = sprintf("{\"fw\":\"demo-2.0.0\",\"ip\":\"%s\",\"rssi\":%d,\"uptime\":%d,\"gps\":{\"lat\":%.6f,\"lon\":%.6f}}", ip, -62 + noise(5), now - started, lat + noise(0.00001), lon + noise(0.00001))
      send("dht11-temp", 25 + 6 * day + noise(0.4))
      send("dht11-humidity", 62 - 14 * day + noise(1.5))
      send("co2", 620 - 180 * day + noise(25))
      send("soil_moisture", 45 + 12 * cos(now % 7200 / 7200 * 6.283185) + noise(0.8))
      send("battery", 100 - now % 86400 / 86400 * 60)
    }'
}

log "publishing as ${DEVICE_ID} to ${MQTT_HOST}:${MQTT_PORT} every ${INTERVAL_SECONDS} s"
while true; do
  while readings; do sleep "${INTERVAL_SECONDS}"; done |
    mosquitto_pub -h "${MQTT_HOST}" -p "${MQTT_PORT}" ${MQTT_CA_FILE:+--cafile "${MQTT_CA_FILE}"} -q 1 -t "agronode/${DEVICE_ID}/telemetry" -l || true
  log "connection to the broker ended, trying again in 10 s"
  sleep 10
done
