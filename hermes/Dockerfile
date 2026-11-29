# Seeded Hermes image — config baked in so `docker compose up` needs no manual setup.
# The docker-compose named volume auto-seeds from /opt/data on first boot,
# so a fresh clone runs fully local with zero interactive steps.
FROM nousresearch/hermes-agent:latest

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
        tigervnc-standalone-server \
        tigervnc-tools \
        xfce4-panel xfwm4 xfdesktop4 xfce4-settings xfce4-terminal \
        xfce4-session \
        dbus-x11 x11-xserver-utils x11-utils x11-xkb-utils xauth \
        fonts-dejavu-core && \
    rm -rf /var/lib/apt/lists/*

# ── Multiplexed gateway (dashboard + API) ─────────────────────────────
# The stock 02-reconcile-profiles once auto-started a SECOND `gateway
# --replace` that SIGTERM'd the foreground gateway (issue #42675). The
# CURRENT reconcile (container_boot.reconcile_profile_gateways) is the fixed
# multiplex model — ONE root gateway serves every profile, named slots held
# down — so we ship a known-good wrapper instead of deleting boot
# reconciliation. It registers the s6 slots bots need and lets the gateway
# run as the supervised multiplexed root slot (HERMES_GATEWAY_BOOTSTRAP_STATE).
COPY cont-init.d/02-reconcile-profiles /etc/cont-init.d/02-reconcile-profiles
RUN chmod +x /etc/cont-init.d/02-reconcile-profiles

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
# ── office-lobby — default-installed plugin ───────────────────────────
# Vendored from github.com/terrafu-dude/office-lobby. Two halves:
#  1. The plugin folder seeds /opt/data/plugins/office-lobby so the Hermes
#     Desktop app's "Office" page (desktop/plugin.js) is installed by default.
#  2. The WEB overlay lands in web_dist + a SYNCHRONOUS <script> in <head>, so
#     the :9119 web dashboard serves the 🏢 Office button + bubbles by default
#     (sync: the overlay's WebSocket wrapper must install before the app's
#     gateway socket connects).
COPY docker-local/office-lobby/ /opt/data/plugins/office-lobby/
# Web assets for the embedded office engine: Phaser BEFORE the engine, plus the
# LimeZu 48x48 tiles. A fresh image then serves the whole M0/M1 office by default.
COPY docker-local/office-lobby/web/lib/phaser.min.js /opt/hermes/hermes_cli/web_dist/office-lib/phaser.min.js
COPY docker-local/office-lobby/web/sprite-studio.html /opt/hermes/hermes_cli/web_dist/sprite-studio.html
COPY docker-local/office-lobby/web/office-get-started-sim.html /opt/hermes/hermes_cli/web_dist/office-get-started-sim.html
COPY docker-local/office-lobby/web/office-floor.js /opt/hermes/hermes_cli/web_dist/office-floor.js
COPY docker-local/office-lobby/assets/third-party/modern-office/ /opt/hermes/hermes_cli/web_dist/office-assets/modern-office/
RUN chown -R hermes:hermes /opt/data/plugins/office-lobby \
    && sed -i '0,/<head>/s#<head>#<head>\n    <script src="/office-lib/phaser.min.js"></script>\n    <script src="/office-floor.js"></script>#' /opt/hermes/hermes_cli/web_dist/index.html \
    && grep -q 'office-floor.js' /opt/hermes/hermes_cli/web_dist/index.html \
    && grep -q 'phaser.min.js' /opt/hermes/hermes_cli/web_dist/index.html
