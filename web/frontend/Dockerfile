FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/frontend/package.json ./web/frontend/
COPY packages/robot-shared/package.json ./packages/robot-shared/
RUN pnpm install --frozen-lockfile --filter @aerosense/web-frontend...
COPY web/frontend ./web/frontend
COPY packages/robot-shared ./packages/robot-shared
COPY aerobot/display/screen ./aerobot/display/screen
RUN pnpm --filter @aerosense/web-frontend build && chmod -R a+rX web/frontend/dist

FROM nginx:alpine
COPY infra/nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/frontend/dist /usr/share/nginx/html
