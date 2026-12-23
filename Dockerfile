# syntax=docker/dockerfile:1
# Build the web UI and bridge bundle, then ship only the runtime files.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/maps ./maps
COPY --from=build /app/assets ./assets
COPY --from=build /app/mods ./mods
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/LICENSE ./LICENSE
COPY --from=build /app/THIRD_PARTY_NOTICES.md ./THIRD_PARTY_NOTICES.md
USER node
EXPOSE 4317
CMD ["node", "dist/node/cli.js", "--no-open", "--host", "0.0.0.0", "--port", "4317"]
