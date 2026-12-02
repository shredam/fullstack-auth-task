# Build context: repository root (npm workspaces).
# docker build -f apps/web/Dockerfile -t auth-web .

FROM node:22-slim AS build
WORKDIR /app
ENV HUSKY=0 MONGOMS_DISABLE_POSTINSTALL=1
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @app/shared --workspace @app/web
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @app/shared && npm run build -w @app/web

FROM nginx:1.29-alpine AS runtime
COPY apps/web/nginx/http.conf /etc/nginx/conf.d/default.conf
# Not loaded by default: docker-compose.tls.yml mounts it over default.conf.
COPY apps/web/nginx/https.conf /etc/nginx/https.conf
COPY apps/web/nginx/app-locations.conf apps/web/nginx/security-headers.conf /etc/nginx/snippets/
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80 443
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/nginx-health >/dev/null || exit 1
