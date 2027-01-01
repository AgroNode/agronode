FROM eclipse-mosquitto:2

RUN apk add --no-cache ca-certificates curl jq \
    && mkdir /data && chown mosquitto:mosquitto /data
COPY publisher.sh /demo/publisher.sh

# Keeps the credentials the backend hands out only once.
VOLUME /data
USER mosquitto
ENTRYPOINT ["sh", "/demo/publisher.sh"]
