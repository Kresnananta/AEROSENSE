FROM node:22-alpine
WORKDIR /app
COPY web/backend/package.json web/backend/package-lock.json ./web/backend/
RUN npm --prefix web/backend ci --omit=dev --ignore-scripts
COPY web/backend/src ./web/backend/src
COPY web/backend/scripts ./web/backend/scripts
COPY web/backend/data ./web/backend/data
COPY packages/robot-shared ./packages/robot-shared
RUN chmod -R a+rX /app
WORKDIR /app/web/backend
USER node
CMD ["node", "src/server.mjs"]
