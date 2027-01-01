# Lemonade Server + Super Roc (built from source at a pinned commit).
# Stage 1 builds superroc for gfx1151 with the ROCm toolchain.
FROM rocm/dev-ubuntu-24.04:latest AS superroc-build
ARG SUPERROC_COMMIT=64f73087d83057fb1302c566519037255b5c7643
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      build-essential cmake ninja-build pkg-config git ca-certificates curl \
      libicu-dev libcurl4-openssl-dev libssl-dev libpng-dev libjpeg-dev libwebp-dev \
 && rm -rf /var/lib/apt/lists/*
# The ROCm development libraries ship inside the rocm/dev image. Fail fast if one is missing;
# only then look for an installable package name.
RUN set -u; echo "ROCm cmake configs:"; ls /opt/rocm/lib/cmake || true; \
    missing=""; \
    for p in hipblas rocblas hipblaslt hipcub rocprim; do \
      if ls -d /opt/rocm/lib/cmake/$p >/dev/null 2>&1 || ls -d /opt/rocm/lib/cmake/${p}-* >/dev/null 2>&1; then \
        echo "found cmake config: $p"; \
      else echo "MISSING cmake config: $p"; missing="$missing $p"; fi; \
    done; \
    if [ -n "$missing" ]; then \
      echo "Missing ROCm cmake configs:$missing. Searching apt for package names:"; \
      apt-get update && for p in $missing; do apt-cache search "$p" || true; done; \
      exit 1; \
    fi
WORKDIR /src
RUN curl -fsSL "https://codeload.github.com/kingjones30/superroc/tar.gz/${SUPERROC_COMMIT}" -o /tmp/superroc.tar.gz \
 && tar -xzf /tmp/superroc.tar.gz -C /src --strip-components=1 && rm /tmp/superroc.tar.gz \
 && echo "${SUPERROC_COMMIT}" > /src/.pinned-commit
RUN cmake --preset release && cmake --build --preset release --parallel "$(nproc)" \
 && LD_LIBRARY_PATH=/opt/rocm/lib:/opt/rocm/lib64 ./build/release/superroc --version

# Stage 2: the official Lemonade Server image plus Super Roc, its Lemonade shim,
# and the ROCm 7.2 runtime libraries Super Roc links.
FROM ghcr.io/lemonade-sdk/lemonade-server:latest
USER root
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl gnupg python3 \
 && install -d /etc/apt/keyrings \
 && curl -fsSL https://repo.radeon.com/rocm/rocm.gpg.key | gpg --dearmor --output /etc/apt/keyrings/rocm.gpg \
 && echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/rocm.gpg] https://repo.radeon.com/rocm/apt/7.2.4 noble main" > /etc/apt/sources.list.d/rocm.list \
 && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      hip-runtime-amd hipblas rocblas hipblaslt libgomp1 \
 && apt-get purge -y --auto-remove gnupg \
 && rm -rf /var/lib/apt/lists/*
COPY --from=superroc-build /src/build/release/superroc /opt/superroc/bin/superroc
COPY --from=superroc-build /src/tools/lemonade/llama-server /opt/superroc/lemonade/llama-server
COPY --from=superroc-build /src/tools/lemonade/superroc-models.json /opt/superroc/lemonade/superroc-models.json
COPY lemonade/entrypoint.sh /opt/superroc/entrypoint.sh
RUN chmod 0755 /opt/superroc/bin/superroc /opt/superroc/lemonade/llama-server /opt/superroc/entrypoint.sh \
 && mkdir -p /opt/lemonade/.config/lemonade /opt/lemonade/.cache/lemonade \
 && chown -R lemonade:lemonade /opt/lemonade/.config /opt/lemonade/.cache
ENV SUPERROC_BIN=/opt/superroc/bin/superroc \
    LD_LIBRARY_PATH=/opt/rocm/lib:/opt/rocm/lib64
# Fail the build if the installed binary has unresolved shared libraries.
RUN ldd /opt/superroc/bin/superroc | tee /tmp/ldd.txt; \
    if grep -q "not found" /tmp/ldd.txt; then echo "unresolved libraries for superroc:"; grep "not found" /tmp/ldd.txt; exit 1; fi; \
    rm -f /tmp/ldd.txt; \
    /opt/superroc/bin/superroc --version
USER lemonade
EXPOSE 8080
ENTRYPOINT ["/opt/superroc/entrypoint.sh"]
