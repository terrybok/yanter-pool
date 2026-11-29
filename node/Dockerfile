FROM debian:12-slim
# Version de DigiByte Core (binaire officiel publié sur GitHub).
ARG DGB_VERSION=9.26.7
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL -o /tmp/dgb.tar.gz \
    "https://github.com/DigiByte-Core/digibyte/releases/download/v${DGB_VERSION}/digibyte-${DGB_VERSION}-x86_64-linux-gnu.tar.gz" \
 && tar -xzf /tmp/dgb.tar.gz -C /tmp \
 && cp /tmp/digibyte-${DGB_VERSION}/bin/digibyted /tmp/digibyte-${DGB_VERSION}/bin/digibyte-cli /usr/local/bin/ \
 && rm -rf /tmp/dgb.tar.gz /tmp/digibyte-${DGB_VERSION} /var/lib/apt/lists/*
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 12024
ENTRYPOINT ["/entrypoint.sh"]
