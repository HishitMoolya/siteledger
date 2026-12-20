FROM rust:1.90-bookworm AS engine
WORKDIR /rust
COPY integration ./
RUN cargo build --locked --release

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng tesseract-ocr ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=engine /rust/target/release/siteledger-integration /usr/local/bin/siteledger-integration
ENV LEDGER_ENGINE=/usr/local/bin/siteledger-integration
COPY package*.json ./
COPY server ./server
COPY src/domain.ts src/seed.ts src/visibility.ts ./src/
RUN mkdir .data && chown node:node .data
ENV HOST=0.0.0.0 PORT=4310 NODE_ENV=production
EXPOSE 4310
USER node
CMD ["node","--import","tsx","server/index.ts"]
