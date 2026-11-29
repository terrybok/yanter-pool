FROM debian:13-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake git ca-certificates libzmq3-dev
# Version figée du moteur (asicseer-pool 1.5.4), vérifiée à la compilation.
ARG ASICSEER_COMMIT=6b5c0e97b94b15a0481116aa0426cc44221b32b9
RUN git clone https://github.com/cculianu/asicseer-pool /src \
 && cd /src && git checkout ${ASICSEER_COMMIT} \
 && mkdir build && cd build \
 && cmake -DCMAKE_BUILD_TYPE=Release .. && make -j"$(nproc)"

FROM debian:13-slim
RUN apt-get update && apt-get install -y --no-install-recommends libzmq5 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=builder /src/build/src/asicseer-pool /src/build/src/asicseer-pmsg /usr/bin/
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 3333
ENTRYPOINT ["/entrypoint.sh"]
