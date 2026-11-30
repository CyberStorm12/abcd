# তাযকিরাহ — production image (Next.js server + in-process reminder scheduler)
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Downloads the Quran & hadith corpora, builds data/corpus.db and verifies the reminder library
RUN npm run data && npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 APP_DB=/app/state/app.db
COPY --from=build /app ./
# user data (profiles, push subscriptions) lives outside the image
VOLUME /app/state
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
