#!/bin/sh
# Prepare isolated runner directories, align runtime UID/GID when started as root,
# and exec the runner so SIGHUP graceful reload (os.execv) works in-place.
set -eu

TARGET_UID="${RIESZ_UID:-1000}"
TARGET_GID="${RIESZ_GID:-1000}"
RUNNER_HOME="/home/riesz"

if [ "$(id -u)" -eq 0 ]; then
    # Align the riesz user/group IDs with RIESZ_UID/RIESZ_GID if they differ from image build defaults.
    CUR_GID="$(id -g riesz)"
    CUR_UID="$(id -u riesz)"
    if [ "$CUR_GID" != "$TARGET_GID" ]; then
        if ! getent group "$TARGET_GID" >/dev/null 2>&1; then
            groupmod -g "$TARGET_GID" riesz
        fi
    fi
    if [ "$CUR_UID" != "$TARGET_UID" ]; then
        if ! getent passwd "$TARGET_UID" >/dev/null 2>&1; then
            usermod -u "$TARGET_UID" -g "$TARGET_GID" riesz 2>/dev/null || true
        fi
    fi

    # Ensure socket dir and state/CLI dirs exist and are writable by the runner user.
    # Never chown /workspace recursively so host file ownership stays untouched.
    mkdir -p /run/riesz \
        "$RUNNER_HOME/.claude" \
        "$RUNNER_HOME/.codex" \
        "$RUNNER_HOME/.dsh" \
        "$RUNNER_HOME/.gemini" \
        "$RUNNER_HOME/.minimax" \
        "$RUNNER_HOME/.config" \
        "$RUNNER_HOME/.local/bin" \
        "$RUNNER_HOME/.local/share" \
        "$RUNNER_HOME/.local/state/riesz-manager"
    chown "$TARGET_UID:$TARGET_GID" /run/riesz
    chmod 0750 /run/riesz
    for d in "$RUNNER_HOME" \
             "$RUNNER_HOME/.claude" \
             "$RUNNER_HOME/.codex" \
             "$RUNNER_HOME/.dsh" \
             "$RUNNER_HOME/.gemini" \
             "$RUNNER_HOME/.minimax" \
             "$RUNNER_HOME/.config" \
             "$RUNNER_HOME/.local" \
             "$RUNNER_HOME/.local/bin" \
             "$RUNNER_HOME/.local/share" \
             "$RUNNER_HOME/.local/state" \
             "$RUNNER_HOME/.local/state/riesz-manager"; do
        if [ "$(stat -c '%u:%g' "$d" 2>/dev/null || true)" != "$TARGET_UID:$TARGET_GID" ]; then
            chown "$TARGET_UID:$TARGET_GID" "$d"
        fi
    done

    export HOME="$RUNNER_HOME"
    export USER="riesz"
    exec gosu "$TARGET_UID:$TARGET_GID" "$@"
fi

export HOME="$RUNNER_HOME"
exec "$@"
