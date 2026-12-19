# Isolated host-equivalent runner image for Full Docker mode (linux/amd64 & linux/arm64).
# Includes Python runner, Node.js, common dev tools, and selected coding agent CLIs.
FROM python:3.12-slim

ARG RIESZ_UID=1000
ARG RIESZ_GID=1000
ARG INSTALL_CLAUDE=true
ARG INSTALL_CODEX=true
ARG INSTALL_DSH=true
ARG INSTALL_GEMINI=true
ARG INSTALL_AGY=false
ARG INSTALL_MCODE=false
ARG INSTALL_BROWSER=false

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DEBIAN_FRONTEND=noninteractive

# Base CLI tooling + Node.js 22 LTS (multi-arch: amd64 & arm64) + gosu for clean privilege drop.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates curl git gosu jq openssh-client procps ripgrep zstd \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && if [ "$INSTALL_BROWSER" = "true" ]; then \
         apt-get install -y --no-install-recommends chromium xvfb fonts-noto-cjk \
         && npm install -g chrome-devtools-mcp; \
       fi \
    && rm -rf /var/lib/apt/lists/*

# Install coding agent CLIs according to build args (all on /usr/local/bin, auto-detected by runner).
RUN set -e; \
    pkgs=""; \
    if [ "$INSTALL_CLAUDE" = "true" ]; then pkgs="$pkgs @anthropic-ai/claude-code"; fi; \
    if [ "$INSTALL_CODEX" = "true" ]; then pkgs="$pkgs @openai/codex"; fi; \
    if [ "$INSTALL_DSH" = "true" ]; then pkgs="$pkgs @deepseek-ai/dsh@latest"; fi; \
    if [ "$INSTALL_GEMINI" = "true" ]; then pkgs="$pkgs @google/gemini-cli"; fi; \
    if [ -n "$pkgs" ]; then npm install -g --no-audit --no-fund $pkgs; fi; \
    npm cache clean --force

# MiniMax Code is optional because its npm package is large (~260 MB unpacked).
# Keep this a separate layer so enabling it does not invalidate the base CLI install.
# better-sqlite3 may fall back to node-gyp when no prebuilt binary matches Node.
RUN if [ "$INSTALL_MCODE" = "true" ]; then \
      apt-get update \
      && apt-get install -y --no-install-recommends build-essential \
      && rm -rf /var/lib/apt/lists/*; \
    fi

RUN if [ "$INSTALL_MCODE" = "true" ]; then \
      npm install -g --no-audit --no-fund @minimax-ai/code@0.8.9 \
        --registry=https://registry.npmjs.org/ --foreground-scripts --ignore-scripts=false --include=optional \
      && npm cache clean --force; \
    fi

# Non-root runtime user matching default host UID/GID (overridable at runtime via RIESZ_UID/RIESZ_GID).
RUN groupadd -g "${RIESZ_GID}" riesz \
    && useradd -m -u "${RIESZ_UID}" -g "${RIESZ_GID}" -s /bin/bash riesz \
    && mkdir -p /workspace /run/riesz \
       /home/riesz/.claude /home/riesz/.codex /home/riesz/.dsh /home/riesz/.gemini /home/riesz/.minimax \
       /home/riesz/.config /home/riesz/.local/bin /home/riesz/.local/share \
       /home/riesz/.local/state/riesz-manager \
    && chown -R riesz:riesz /home/riesz /run/riesz /workspace

RUN if [ "$INSTALL_AGY" = "true" ]; then \
      gosu riesz bash -lc "curl -fsSL https://antigravity.google/cli/install.sh | bash"; \
    fi

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY riesz_runner ./riesz_runner
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

ENV HOME=/home/riesz \
    PATH="/home/riesz/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

ENTRYPOINT ["/app/entrypoint.sh"]
