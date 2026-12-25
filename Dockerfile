FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates fonts-dejavu-core poppler-utils tesseract-ocr tesseract-ocr-spa && rm -rf /var/lib/apt/lists/*
WORKDIR /app
FROM base AS build
COPY package*.json ./
COPY apps/api/package.json apps/api/
COPY apps/ui/package.json apps/ui/
COPY prisma prisma
RUN npm ci --no-audit --no-fund && npx prisma generate
COPY apps apps
COPY tsconfig.json .
RUN npm run build
FROM base
COPY --from=build /app /app
COPY scripts/approve.ts scripts/
ENV NODE_ENV=production
USER node
CMD ["node","--import","tsx","apps/api/main.ts"]
