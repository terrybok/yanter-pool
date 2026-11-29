FROM mcr.microsoft.com/dotnet/sdk:6.0-jammy AS builder
RUN apt-get update && apt-get -y install git cmake clang ninja-build build-essential libssl-dev \
    pkg-config libboost-all-dev libsodium-dev libzmq5 libzmq3-dev golang-go libgmp-dev libc++-dev zlib1g-dev
# Version figée de Miningcore (fork maintenu, licence MIT).
ARG MININGCORE_COMMIT=4b628c1c8e580d64fa4f07ff437304a2edcfdf4e
RUN git clone https://github.com/blackmennewstyle/miningcore /app \
 && cd /app && git checkout ${MININGCORE_COMMIT} \
 && cd src/Miningcore && dotnet publish -c Release --framework net6.0 -o /app/build

FROM mcr.microsoft.com/dotnet/aspnet:6.0-jammy
# Mêmes bibliothèques que le Dockerfile officiel de Miningcore.
RUN apt-get update && apt-get install -y libzmq5 libzmq3-dev libsodium-dev curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/build ./
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 3333 4000
ENTRYPOINT ["/entrypoint.sh"]
