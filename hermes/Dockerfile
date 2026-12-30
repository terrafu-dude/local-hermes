# Seeded Hermes image — config baked in so `docker compose up` needs no manual setup.
# The docker-compose named volume auto-seeds from /opt/data on first boot,
# so a fresh clone runs fully local with zero interactive steps.
FROM nousresearch/hermes-agent:v1.1.2

# Run the agent as the host user (UID 1000) so it can read/write the
# bind-mounted ./host-workspace and its own data volume.
ENV PUID=1000 PGID=1000

# The only config this local stack needs: point at local Ollama, no keys.
COPY config.yaml /opt/data/config.yaml
COPY .env /opt/data/.env

# Web-dashboard plugin: a "Services" tab linking ComfyUI / Ollama WebUI / Piper.
COPY plugins/services /opt/data/plugins/services

# ── Fully-local video-production toolchain (for making the tutorial locally) ──
# ffmpeg ships in the base image. Add the ASCII-video render deps (numpy/scipy;
# pillow is already present) and a local neural-free TTS for narration
# (espeak-ng). Everything runs offline on this box.
RUN /opt/hermes/.venv/bin/python -m ensurepip && \
    /opt/hermes/.venv/bin/python -m pip install --no-cache-dir --quiet numpy scipy && \
    # ── Fully-local voice: faster-whisper (STT) + piper (TTS) ────────────────
    # faster-whisper needs PyAV <19 (19 dropped the metadata_errors kwarg it uses
    # to decode audio); pin it or local transcription fails with
    # "open() got an unexpected keyword argument 'metadata_errors'".
    /opt/hermes/.venv/bin/python -m pip install --no-cache-dir --quiet \
        "faster-whisper" "piper-tts" "av<19" && \
    apt-get update -qq && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends espeak-ng && \
    rm -rf /var/lib/apt/lists/*

# ── VNC + Xfce desktop (a "screen" you can VNC into) ──────────────────
# tigervnc-standalone-server provides vncserver/Xvnc; the xfce4-* deps give a
# minimal panel/window-manager/desktop/settings/terminal, + X11 tls + xauth.
# Xfce's full desktop is heavy; --no-install-recommends keeps it lean. A desktop
# is started per session with `vncserver :N` (as the hermes user), then driven
# over the exposed VNC port — cheap on the idle Strix Halo box.
RUN DEBIAN_FRONTEND=noninteractive apt-get update -qq && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
        git-lfs \
        tigervnc-standalone-server \
        tigervnc-tools \
        xfce4-panel xfwm4 xfdesktop4 xfce4-settings xfce4-terminal \
        xfce4-session \
        dbus-x11 x11-xserver-utils x11-utils x11-xkb-utils xauth \
        fonts-dejavu-core && \
    git lfs install --system && \
    rm -rf /var/lib/apt/lists/*

# ── Multiplexed gateway (dashboard + API) ─────────────────────────────
# The stock 02-reconcile-profiles once auto-started a SECOND `gateway
# --replace` that SIGTERM'd the foreground gateway (issue #42675). The
# CURRENT reconcile (container_boot.reconcile_profile_gateways) is the fixed
# multiplex model — ONE root gateway serves every profile, named slots held
# down — so we ship a known-good wrapper instead of deleting boot
# reconciliation. It registers the s6 slots bots need and lets the gateway
# run as the supervised multiplexed root slot (HERMES_GATEWAY_BOOTSTRAP_STATE).
COPY cont-init.d/02-reconcile-profiles cont-init.d/99-gpu-devices /etc/cont-init.d/
RUN chmod +x /etc/cont-init.d/02-reconcile-profiles /etc/cont-init.d/99-gpu-devices

# ── Bake the VNC desktop into the /opt/data seed ─────────────────────
# So a freshly-seeded hermes_data volume comes up with a ready screen and NO
# post-create setup. A live volume shadows image files, so this never stomps
# a user's running VNC config; it only seeds brand-new volumes. The VNC
# password is baked for this local dev image (== is not a security boundary).
RUN mkdir -p /opt/data/.config/tigervnc && \
    printf 'localhermes\n' | /usr/bin/vncpasswd -f > /opt/data/.config/tigervnc/passwd && \
    printf '#!/bin/sh\nunset SESSION_MANAGER\nunset DBUS_SESSION_BUS_ADDRESS\nexec dbus-launch --exit-with-session startxfce4\n' > /opt/data/.config/tigervnc/xstartup && \
    chmod +x /opt/data/.config/tigervnc/xstartup && \
    chown -R hermes:hermes /opt/data/.config/tigervnc

# ── Auto-start the VNC desktop as HERMES (uid 1000), not root ──────
# An s6-overlay longrun: Xvnc + a full Xfce session boot with the container so
# the desktop preview is always alive, and runs via s6-setuidgid hermes so its
# identity == the agent's == the host user. Fixed display :1 = host VNC port 5901.

# ── Seed per-profile config into /opt/data ──────────────────────────
# Each bot profile's config.yaml carries its model + plugins.disabled (qqbot/
# weixin off) + skills.disabled (per-role skill trim). Baking them means a
# freshly-seeded hermes_data volume comes up with the optimized profiles rather
# than the stock 44-skills / all-platform-plugins defaults. A live volume
# shadows image files, so this never stomps a running profile.
COPY docker-local/profiles/ /opt/data/profiles/
RUN chown -R hermes:hermes /opt/data/profiles

# ── Seed bot personas (SOUL.md) into /opt/data ─────────────────────
# Render bots/SOUL.shared.md + bots/<bot>.md into each profile's SOUL.md and
# the default profile's /opt/data/SOUL.md, so a FRESH volume comes up with the
# Chief-of-Staff default + the four specialist bots. A live volume shadows
# these files, so this only seeds brand-new volumes (existing installs must
# copy the rendered SOUL.md into /opt/data manually).
COPY bots/ /opt/bots/
RUN set -e; \
    for f in /opt/bots/*.md; do \
      n="$(basename "$f" .md)"; \
      case "$n" in SOUL.shared|README|_bot.template) continue;; esac; \
      mkdir -p "/opt/data/profiles/$n"; \
      { cat /opt/bots/SOUL.shared.md; printf '\n'; cat "$f"; } > "/opt/data/profiles/$n/SOUL.md"; \
    done; \
    { cat /opt/bots/SOUL.shared.md; printf '\n'; cat /opt/bots/default.md; } > /opt/data/SOUL.md; \
    chown -R hermes:hermes /opt/data/profiles /opt/data/SOUL.md /opt/bots

