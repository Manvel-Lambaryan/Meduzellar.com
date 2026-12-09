# Messenger host (MA-DEC-025): the API as a persistent Node process, with Socket.IO.
# Build from the repository root:  docker build -f deploy/messenger/Dockerfile -t meduzellar-api .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages packages
RUN pnpm install --frozen-lockfile --filter @meduzellar/api...
COPY apps/api apps/api
RUN pnpm --filter @meduzellar/api build \
 && pnpm --filter @meduzellar/api deploy --prod --legacy /out

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/ ./
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/prisma ./prisma
USER node
EXPOSE 4100
CMD ["node", "dist/main.js"]
