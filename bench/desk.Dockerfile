# The benchmark's own desk image (built from the task's environment/Dockerfile as bob-main:<task>) plus the a9n9 command
# door (services/box/server.mjs), so a Rakazo bot can work in it through tools.a9n9.net/v1/box/exec.
ARG BASE
FROM ${BASE}
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*
COPY server.mjs /opt/box/server.mjs
ENV BOX_CWD=/app BOX_PORT=8750 HOME=/root
CMD ["node", "/opt/box/server.mjs"]
