# syntax=docker/dockerfile:1

# Build context: repository ROOT. The OpenAPI contract lives at the repo root and
# is required by `npm run generate:api`, so this Dockerfile cannot be built from
# the ./frontend directory alone:
#   docker build -f frontend/Dockerfile -t queup-web .
# A compose service therefore needs: context: .  /  dockerfile: frontend/Dockerfile

FROM node:lts-alpine AS build
WORKDIR /app

COPY frontend/package*.json ./
RUN npm ci

# Mirrors the repo layout: WORKDIR /app represents frontend/, so the repo-root
# contract must land at /openapi.yaml for "npm run generate:api" (../openapi.yaml)
# to resolve exactly as it does in local development.
COPY openapi.yaml /openapi.yaml
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/tsconfig.app.json frontend/tsconfig.node.json frontend/tsconfig.e2e.json frontend/playwright.config.ts ./
COPY frontend/nginx.conf ./nginx.conf
COPY frontend/public ./public
COPY frontend/src ./src
# The e2e Playwright project is a solution reference of tsconfig.json, so `tsc -b`
# type-checks it during the build; ship the specs into the image.
COPY frontend/e2e ./e2e

# Generate the typed API client from the repo-root contract, then build the PWA.
RUN npm run generate:api && npm run build

FROM nginx:alpine AS runtime

# Make nginx configuration explicitly cwd-independent.
COPY --from=build /app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://localhost/ > /dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]