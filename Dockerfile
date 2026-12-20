FROM node:22-bookworm-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git build-essential python3 pkg-config libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*
RUN git config --system url.https://github.com/.insteadOf ssh://git@github.com/

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --chown=node:node SandboxJavascript ./SandboxJavascript
RUN install -d -o node -g node /app/examples/AgentSmith/.matrix-client-storage

USER node
CMD ["node", "examples/AgentSmith/index.js"]

FROM runtime

COPY package.json ./
COPY src ./src
COPY cli ./cli
COPY database ./database
COPY examples/assets ./examples/assets
COPY --chown=node:node examples/AgentSmith/AgentSmith.js examples/AgentSmith/index.js examples/AgentSmith/avatar.png ./examples/AgentSmith/