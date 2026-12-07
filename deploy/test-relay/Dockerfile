# syntax=docker/dockerfile:1

# The test relay of Phase 0 task 6 (plan of Phase 0 task 6, "Item 6: the
# relay on Render"). It is test code, not product code. Build the image from
# the root of the repository:
#
#   docker build -f deploy/test-relay/Dockerfile .
#
# The image has only the compiled files of the relay: relay-main.ts, relay/,
# link/ and src/shared/. It has no laptop part, no tool server, no app code
# and no package. The file .dockerignore gives the files that the build can
# use.
#
# This file has no ARG. Render gives each environment variable of the service
# to the build as a build argument. Without an ARG, the build does not use
# them, and the link key does not go into the image.

FROM oven/bun:1.4.4 AS build
WORKDIR /repo
# The locked packages, with no install scripts: the build needs only swc.
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY .swcrc ./
COPY src/shared/ src/shared/
COPY src/test-relay/relay-main.ts src/test-relay/
COPY src/test-relay/relay/ src/test-relay/relay/
COPY src/test-relay/link/ src/test-relay/link/
RUN bunx swc src/shared src/test-relay -d dist --extensions .ts

FROM node:26.13.1-slim
WORKDIR /relay
# Node reads the compiled files as ES modules.
RUN echo '{ "type": "module" }' > package.json
COPY --from=build /repo/dist/ dist/
# The settings of rule 9. TEST_RELAY_LINK_KEY comes from a secret of the host.
ENV HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node", "dist/src/test-relay/relay-main.js"]
