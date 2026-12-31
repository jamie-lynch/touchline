FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/fixtures/package.json packages/fixtures/
COPY packages/graphics/package.json packages/graphics/
COPY packages/service/package.json packages/service/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/renderer/package.json apps/renderer/
# The certificate is only needed behind a proxy that re-signs traffic, as in a cloud session.
RUN --mount=type=secret,id=ca,required=false \
  if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

# Draws graphics in a browser and turns them into files.
FROM node:24-alpine AS renderer
# The certificate goes where apk looks for it, for this step only.
RUN --mount=type=secret,id=ca,target=/etc/ssl/cert.pem,required=false \
  apk add --no-cache chromium ffmpeg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8081 CHROMIUM=/usr/bin/chromium
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/renderer apps/renderer
USER node
EXPOSE 8081
HEALTHCHECK --interval=10s --start-period=20s --start-interval=1s \
  CMD wget -qO- http://127.0.0.1:8081/health || exit 1
CMD ["node", "apps/renderer/src/main.ts"]

FROM node:24-alpine AS app
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATABASE=/data/touchline.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/server apps/server
COPY --from=build /app/apps/web/package.json apps/web/
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir /data && chown node /data
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --start-period=20s --start-interval=1s \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "apps/server/src/main.ts"]
